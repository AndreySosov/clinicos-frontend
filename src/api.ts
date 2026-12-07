export type SourceQuote = {
  quote?: string;
  page?: number;
  publication_url?: string;
};

export type SourceFact = SourceQuote & {
  kind?: string;
  fact?: string;
  event?: string;
  date?: string;
};

export type DocumentImpact = {
  document_external_key?: string;
  document_title?: string;
  impact_status?: string;
  change_status?: string;
  impact_summary?: string;
  needs_review?: boolean;
  publication_url?: string;
  source_facts?: SourceFact[];
};

export type Publication = {
  id: string;
  external_id: string | null;
  title: string;
  source_url: string | null;
  published_on: string | null;
  effective_on: string | null;
  detected_at: string;
  processing_state: string;
  link_state: string;
  analysis_status: string | null;
  analysis: {
    summary: string | null;
    change_basis: string | null;
    change_nature: string | null;
    affected_act_external_id: string | null;
    affected_act_title: string | null;
    source_quotes: SourceQuote[];
    known_limitations: string[];
  } | null;
  document_impacts: DocumentImpact[];
  text_extraction_status: string | null;
  analysis_error_code: string | null;
  proposal_error_code: string | null;
};

export type DocumentVersion = {
  version_number: number;
  content: string;
  content_sha256: string;
  docx_sha256: string | null;
  created_at: string;
  change_reason: string | null;
  docx_url: string | null;
};

export type ClinicDocument = {
  id: string;
  title: string;
  regulatory_act_external_ids: string[];
  archived_at?: string | null;
  current_version: number | null;
  versions: DocumentVersion[] | null;
};

export type RegulatoryActOption = {
  title: string;
  external_id: string;
};

export type Proposal = {
  id: string;
  status: 'pending' | 'accepted' | 'rejected' | string;
  document: { id: string; title: string } | null;
  publication: {
    id: string;
    title: string | null;
    external_id: string | null;
    source_url: string | null;
  } | null;
  before_text: string;
  proposed_text: string;
  rationale: string;
  source_excerpt: SourceQuote[];
  analysis_summary: string | null;
  decision_note: string | null;
  decided_at: string | null;
  analysis_change_basis: string | null;
  known_limitations: string[];
  document_impact: DocumentImpact | null;
  prepared_docx_available: boolean;
  prepared_docx_url: string | null;
};

export type SourceCheckResult = {
  id: string;
  status: string;
  publication_count: number;
  error_message: string | null;
  coverage_start: string | null;
  coverage_through: string | null;
  coverage_state: string;
  coverage_message: string | null;
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const unauthorizedListeners = new Set<() => void>();
let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function subscribeToUnauthorized(listener: () => void) {
  unauthorizedListeners.add(listener);
  return () => { unauthorizedListeners.delete(listener); };
}

function handleUnauthorized(isLoginRequest: boolean) {
  accessToken = null;
  if (!isLoginRequest) unauthorizedListeners.forEach(listener => listener());
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const isLoginRequest = url.split('?')[0].endsWith('/api/auth/login');
  if (accessToken && !isLoginRequest) headers.set('Authorization', `Bearer ${accessToken}`);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${API_BASE_URL}${url}`, { ...init, headers });
  const data: unknown = await response.json().catch(() => null);
  if (response.status === 401) handleUnauthorized(isLoginRequest);
  if (!response.ok) {
    const body = data && typeof data === 'object' ? (data as { error?: unknown }) : null;
    const message = typeof body?.error === 'string'
      ? body.error
      : `Запрос не выполнен (HTTP ${response.status})`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

async function requestBlob(url: string): Promise<Blob> {
  const headers = new Headers();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const response = await fetch(`${API_BASE_URL}${url}`, { headers });
  if (response.status === 401) handleUnauthorized(false);
  if (!response.ok) throw new ApiError(`Запрос не выполнен (HTTP ${response.status})`, response.status);
  return response.blob();
}

export const api = {
  login: (email: string, password: string) => request<{
    access_token: string;
    token_type: 'bearer';
    expires_at: string | null;
    user: { email: string; organization: string };
  }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  me: () => request<{ email: string; organization: string }>('/api/auth/me'),
  logout: () => request<{ status: string }>('/api/auth/logout', { method: 'POST' }),
  listPublications: () => request<Publication[]>('/api/publications'),
  getPublication: (id: string) => request<Publication>(`/api/publications/${encodeURIComponent(id)}`),
  retryPublication: (id: string) => request<Publication>(`/api/publications/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  prepareProposals: (id: string) => request<Proposal[]>(`/api/publications/${encodeURIComponent(id)}/proposals`, { method: 'POST' }),
  sourceCheck: (fromDate: string, throughDate: string) => request<SourceCheckResult>('/api/source-checks', {
    method: 'POST',
    body: JSON.stringify({ from_date: fromDate, through_date: throughDate }),
  }),
  listDocuments: (options: { includeArchived?: boolean } = {}) => request<ClinicDocument[]>(
    `/api/documents${options.includeArchived ? '?include_archived=true' : ''}`,
  ),
  listRegulatoryActs: () => request<RegulatoryActOption[]>('/api/documents/regulatory-acts'),
  getDocument: (id: string) => request<ClinicDocument>(`/api/documents/${encodeURIComponent(id)}`),
  downloadDocumentVersion: (id: string, version: number) => requestBlob(
    `/api/documents/${encodeURIComponent(id)}/versions/${version}/docx`,
  ),
  archiveDocument: (id: string) => request<unknown>(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  restoreDocument: (id: string) => request<unknown>(`/api/documents/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
  updateDocumentRegulatoryActs: (id: string, externalIds: string[]) => request<ClinicDocument>(
    `/api/documents/${encodeURIComponent(id)}/regulatory-acts`,
    { method: 'PUT', body: JSON.stringify({ regulatory_act_external_ids: externalIds }) },
  ),
  uploadDocument: (form: FormData) => request<ClinicDocument>('/api/documents', { method: 'POST', body: form }),
  listProposals: () => request<Proposal[]>('/api/proposals'),
  getProposal: (id: string) => request<Proposal>(`/api/proposals/${encodeURIComponent(id)}`),
  downloadProposalDocx: (id: string) => requestBlob(`/api/proposals/${encodeURIComponent(id)}/docx`),
  decideProposal: (id: string, action: 'accept' | 'reject', decisionNote: string) => request<Proposal>(
    `/api/proposals/${encodeURIComponent(id)}/${action}`,
    { method: 'POST', body: JSON.stringify({ decision_note: decisionNote || null }) },
  ),
};
