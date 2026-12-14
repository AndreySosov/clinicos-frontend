import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setAccessToken, subscribeToUnauthorized } from './api';
import { createDocumentUploadFormData } from './documentUpload';

afterEach(() => {
  setAccessToken(null);
  vi.unstubAllGlobals();
});

function stubJson(...payloads: { status?: number; body: unknown }[]) {
  const fetchMock = vi.fn();
  for (const payload of payloads) {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(payload.body), { status: payload.status ?? 200 }));
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ClinicOS API client', () => {
  it('logs in with email and password, fetches the current user, and sends bearer token on logout', async () => {
    const fetchMock = stubJson(
      { body: { access_token: 'opaque-token', token_type: 'bearer', expires_at: null, user: { email: 'staff@example.org', organization: 'Clinic' } } },
      { body: { email: 'staff@example.org', organization: 'Clinic' } },
      { body: { status: 'logged_out' } },
    );
    const login = await api.login('staff@example.org', 'private-password');
    setAccessToken(login.access_token);
    await expect(api.me()).resolves.toEqual({ email: 'staff@example.org', organization: 'Clinic' });
    await api.logout();

    expect(fetchMock.mock.calls[0]).toMatchObject([
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email: 'staff@example.org', password: 'private-password' }) },
    ]);
    expect(new Headers(fetchMock.mock.calls[0][1].headers).has('Authorization')).toBe(false);
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get('Authorization')).toBe('Bearer opaque-token');
    expect(fetchMock.mock.calls[2]).toMatchObject(['/api/auth/logout', { method: 'POST' }]);
    expect(new Headers(fetchMock.mock.calls[2][1].headers).get('Authorization')).toBe('Bearer opaque-token');
  });

  it('clears the in-memory token and notifies the app after a protected request returns 401', async () => {
    const fetchMock = stubJson({ status: 401, body: { detail: 'unauthorized' } }, { body: [] });
    const onUnauthorized = vi.fn();
    const unsubscribe = subscribeToUnauthorized(onUnauthorized);
    setAccessToken('expired-token');

    await expect(api.listProposals()).rejects.toThrow();
    await api.listProposals();
    unsubscribe();

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer expired-token');
    expect(new Headers(fetchMock.mock.calls[1][1].headers).has('Authorization')).toBe(false);
  });

  it('does not send an existing bearer token or trigger global logout for invalid login credentials', async () => {
    const fetchMock = stubJson({ status: 401, body: { detail: 'invalid login' } });
    const onUnauthorized = vi.fn();
    const unsubscribe = subscribeToUnauthorized(onUnauthorized);
    setAccessToken('stale-token');

    await expect(api.login('staff@example.org', 'wrong-password')).rejects.toThrow();
    unsubscribe();

    expect(new Headers(fetchMock.mock.calls[0][1].headers).has('Authorization')).toBe(false);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('loads publications and encodes a publication id in the detail path', async () => {
    const fetchMock = stubJson({ body: [] }, { body: { id: 'pub/1' } });
    await expect(api.listPublications()).resolves.toEqual([]);
    await expect(api.getPublication('pub/1')).resolves.toEqual({ id: 'pub/1' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/publications');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/publications/pub%2F1');
  });

  it('loads the manager dashboard with pagination and bearer authorization', async () => {
    const dashboard = {
      generated_at: '2026-12-11T09:00:00Z',
      attention: { items: [], total: 0, limit: 20, offset: 40 },
      compliance: { status: 'not_assessed', message: 'Оценка не проводилась.', available_areas: [{ id: 'personal_data', label: 'Персональные данные', act_count: 7 }] },
      activity_30d: {
        period: { start: '2026-11-11T09:00:00Z', end: '2026-12-11T09:00:00Z', timezone: 'UTC', rule: 'rolling_30_days_start_inclusive_end_exclusive' },
        source_checks_completed: 2,
        publications_processed: 3,
        potentially_applicable_changes: 1,
        proposals_prepared: 2,
        proposals_approved: 1,
        document_versions_created: 1,
      },
    };
    const fetchMock = stubJson({ body: dashboard });
    setAccessToken('manager-token');

    await expect(api.getDashboardOverview(20, 40)).resolves.toEqual(dashboard);

    expect(fetchMock.mock.calls[0][0]).toBe('/api/dashboard/overview?limit=20&offset=40');
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer manager-token');
  });

  it('uses the legal catalog query contract and preserves false-valued filters', async () => {
    const fetchMock = stubJson(
      { body: { total_acts: 1, acts_with_full_text: 1, acts_with_confirmed_currentness: 0, acts_missing_text_or_needing_review: 1, last_successful_source_check_at: null, categories: [], act_types: [], legal_statuses: [] } },
      { body: { items: [], total: 0, limit: 25, offset: 0 } },
    );
    setAccessToken('catalog-token');

    await api.getLegalActsSummary();
    await api.listLegalActs({ limit: 25, offset: 0, q: 'Порядок № 7', has_full_text: false, linked_to_clinic: false, currentness: 'needs_review' });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/legal-acts/summary');
    const url = new URL(String(fetchMock.mock.calls[1][0]), 'http://localhost');
    expect(url.pathname).toBe('/api/legal-acts');
    expect(url.searchParams.get('q')).toBe('Порядок № 7');
    expect(url.searchParams.get('has_full_text')).toBe('false');
    expect(url.searchParams.get('linked_to_clinic')).toBe('false');
    expect(url.searchParams.get('currentness')).toBe('needs_review');
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get('Authorization')).toBe('Bearer catalog-token');
  });

  it('loads legal act tabs by id and downloads originals with the bearer token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'act/1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'version/1', text: 'Article text' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response('original-pdf', { status: 200, headers: { 'Content-Type': 'application/pdf' } }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('legal-token');

    await api.getLegalAct('act/1');
    await api.listLegalActVersions('act/1');
    await api.getLegalActVersion('act/1', 'version/1');
    await api.listLegalActRelations('act/1');
    await api.listLegalActPublications('act/1');
    await api.listLegalActDocuments('act/1');
    await expect(api.downloadLegalActOriginal('act/1', 'version/1')).resolves.toMatchObject({ type: 'application/pdf' });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/legal-acts/act%2F1',
      '/api/legal-acts/act%2F1/versions',
      '/api/legal-acts/act%2F1/versions/version%2F1',
      '/api/legal-acts/act%2F1/relations',
      '/api/legal-acts/act%2F1/publications',
      '/api/legal-acts/act%2F1/documents',
      '/api/legal-acts/act%2F1/versions/version%2F1/original',
    ]);
    expect(new Headers(fetchMock.mock.calls[6][1].headers).get('Authorization')).toBe('Bearer legal-token');
  });

  it('sends monitoring dates using the source-check request contract', async () => {
    const fetchMock = stubJson({ status: 202, body: { id: 'check-1', status: 'running', publication_count: 0 } });
    await expect(api.sourceCheck('2026-01-01', '2026-01-31')).resolves.toMatchObject({ status: 'running', id: 'check-1' });
    expect(fetchMock.mock.calls[0]).toMatchObject([
      '/api/source-checks',
      { method: 'POST', body: JSON.stringify({ from_date: '2026-01-01', through_date: '2026-01-31' }) },
    ]);
  });

  it('starts a background source check, fetches it by id, and treats current-check 404 as no active task', async () => {
    const running = { id: 'check-1', status: 'running', requested_from: '2026-01-01', requested_through: '2026-01-31', processed_through: null, publication_count: 0 };
    const finished = { ...running, status: 'publications_found', processed_through: '2026-01-14', publication_count: 2 };
    const fetchMock = stubJson(
      { status: 202, body: running },
      { body: finished },
      { body: running },
      { status: 404, body: { detail: 'No active source check' } },
    );

    await expect(api.sourceCheck('2026-01-01', '2026-01-31')).resolves.toMatchObject({ id: 'check-1', status: 'running' });
    await expect(api.getSourceCheck('check-1')).resolves.toMatchObject({ status: 'publications_found', processed_through: '2026-01-14' });
    await expect(api.getCurrentSourceCheck()).resolves.toMatchObject({ id: 'check-1', status: 'running' });
    await expect(api.getCurrentSourceCheck()).resolves.toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/source-checks',
      '/api/source-checks/check-1',
      '/api/source-checks/current',
      '/api/source-checks/current',
    ]);
  });

  it('runs publication retry and proposal preparation only through explicit API methods', async () => {
    const fetchMock = stubJson({ body: { id: 'p1', processing_state: 'completed' } }, { status: 201, body: [] });
    await api.retryPublication('p1');
    await api.prepareProposals('p1');
    expect(fetchMock.mock.calls[0]).toMatchObject(['/api/publications/p1/retry', { method: 'POST' }]);
    expect(fetchMock.mock.calls[1]).toMatchObject(['/api/publications/p1/proposals', { method: 'POST' }]);
  });

  it('loads document list and details and uploads multipart fields without setting Content-Type manually', async () => {
    const fetchMock = stubJson({ body: [] }, { body: [{ title: 'Порядок клиники', external_id: 'act-1' }] }, { body: { id: 'd1' } }, { status: 201, body: { id: 'd2' } });
    await api.listDocuments();
    await expect(api.listRegulatoryActs()).resolves.toEqual([{ title: 'Порядок клиники', external_id: 'act-1' }]);
    await api.getDocument('d1');
    const file = new File(['docx test'], 'policy.docx');
    const form = createDocumentUploadFormData('Политика клиники', file, []);
    await api.uploadDocument(form);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/documents');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/documents/regulatory-acts');
    expect(fetchMock.mock.calls[2][0]).toBe('/api/documents/d1');
    const [url, init] = fetchMock.mock.calls[3];
    expect(url).toBe('/api/documents');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(Array.from((init.body as FormData).keys()).sort()).toEqual(['document', 'title']);
    expect(new Headers(init.headers).has('Content-Type')).toBe(false);
  });

  it('updates and clears document act links with the JSON contract', async () => {
    const fetchMock = stubJson({ body: { id: 'doc-1', regulatory_act_external_ids: ['act-1'] } }, { body: { id: 'doc-1', regulatory_act_external_ids: [] } });
    await api.updateDocumentRegulatoryActs('doc-1', ['act-1']);
    await api.updateDocumentRegulatoryActs('doc-1', []);
    expect(fetchMock.mock.calls[0]).toMatchObject([
      '/api/documents/doc-1/regulatory-acts',
      { method: 'PUT', body: JSON.stringify({ regulatory_act_external_ids: ['act-1'] }) },
    ]);
    expect(fetchMock.mock.calls[1]).toMatchObject([
      '/api/documents/doc-1/regulatory-acts',
      { method: 'PUT', body: JSON.stringify({ regulatory_act_external_ids: [] }) },
    ]);
  });

  it('loads proposal queues and sends an explicitly confirmed decision payload', async () => {
    const fetchMock = stubJson({ body: [] }, { body: { id: 'pr1' } }, { body: { id: 'pr1', status: 'accepted' } });
    await api.listProposals();
    await api.getProposal('pr1');
    await expect(api.decideProposal('pr1', 'accept', 'Проверено')).resolves.toEqual({ id: 'pr1', status: 'accepted' });
    expect(fetchMock.mock.calls[2]).toMatchObject([
      '/api/proposals/pr1/accept',
      { method: 'POST', body: JSON.stringify({ decision_note: 'Проверено' }) },
    ]);
  });

  it('does not expose raw server response bodies when an endpoint fails', async () => {
    const fetchMock = stubJson({ status: 409, body: { error: 'Предложение уже решено', traceback: 'internal details' } });
    let message = '';
    try { await api.decideProposal('pr1', 'reject', ''); }
    catch (reason) { message = reason instanceof Error ? reason.message : String(reason); }
    expect(message).toBe('Предложение уже решено');
    expect(message).not.toContain('internal details');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
