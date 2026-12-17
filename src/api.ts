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
  document_id?: string;
  document_version_id?: string;
  document_external_key?: string;
  document_title?: string;
  impact_status?: string;
  change_status?: string;
  impact_summary?: string;
  needs_review?: boolean;
  publication_url?: string;
  source_facts?: SourceFact[];
  document_excerpt?: string | null;
  changed_provision?: string | null;
  uncertainty_reason?: string | null;
  verified_requirement_context?: { title?: string; text?: string; [key: string]: unknown } | null;
};

export type ImpactReviewDecision = {
  id: string;
  analysis_result_id: string;
  document_id: string;
  document_version_id: string;
  decision: 'no_issue_found' | 'document_change_required' | 'process_change_required' | 'more_information_required';
  rationale: string;
  reviewer_user_id: string;
  decided_at: string;
  evidence_description: string | null;
  evidence_links: string[];
};

export type ImpactReviewRecord = {
  analysis_result_id: string;
  publication_id: string;
  document_id: string;
  document_version_id: string;
  document_version_number: number;
  document_title: string;
  impact: DocumentImpact | null;
  current: ImpactReviewDecision | null;
  history: ImpactReviewDecision[];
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
  started_at?: string;
  finished_at?: string | null;
  requested_from: string | null;
  requested_through: string | null;
  processed_through: string | null;
  publication_count: number;
  error_code?: string | null;
  error_message: string | null;
  coverage_start: string | null;
  coverage_through: string | null;
  coverage_state: string;
  coverage_message: string | null;
};

export type SourceCheckHistory = {
  items: SourceCheckResult[];
  total: number;
  limit: number;
  offset: number;
};

export type DashboardRelatedLink = {
  id: string;
  title: string;
  href: string;
  status?: string | null;
  description?: string | null;
};

export type DashboardAttentionItem = {
  id: string;
  type: 'regulatory_event';
  title: string;
  action: string;
  status: 'pending_review' | 'needs_review';
  detected_at: string;
  priority: 'low' | 'normal' | 'high' | null;
  publication_id: string;
  document_ids?: string[];
  proposal_ids?: string[];
  links: {
    publication: DashboardRelatedLink;
    documents: DashboardRelatedLink[];
    proposals: DashboardRelatedLink[];
  };
};

export type DashboardOverview = {
  generated_at: string;
  attention: {
    items: DashboardAttentionItem[];
    total: number;
    limit: number;
    offset: number;
  };
  compliance: {
    status: 'not_assessed';
    message: string;
    available_areas: { id: string; label: string; act_count: number }[];
  };
  activity_30d: {
    period: {
      start: string;
      end: string;
      timezone: 'UTC';
      rule: 'rolling_30_days_start_inclusive_end_exclusive';
    };
    source_checks_completed: number;
    publications_processed: number;
    potentially_applicable_changes: number;
    proposals_prepared: number;
    proposals_approved: number;
    document_versions_created: number;
  };
};

export type LegalActsSummary = {
  total_acts: number;
  acts_with_full_text: number;
  acts_with_confirmed_currentness: number;
  acts_missing_text_or_needing_review: number;
  last_successful_source_check_at: string | null;
  categories: string[];
  act_types: string[];
  legal_statuses: string[];
};

export type LegalActSummary = {
  id: string;
  external_id: string;
  title: string;
  act_type: string | null;
  number: string | null;
  adopted_on: string | null;
  issuing_authority: string | null;
  jurisdiction: string | null;
  categories: string[];
  article_refs: string[];
  legal_status: string | null;
  verification_status: string | null;
  currentness_status: string;
  text_state: string;
  has_full_text: boolean;
  latest_available_revision_date: string | null;
  latest_version_retrieved_at: string | null;
  last_checked_at: string | null;
  official_source_url: string | null;
  related_documents_count: number;
  available_versions_count: number;
};

export type LegalActListResponse = { items: LegalActSummary[]; total: number; limit: number; offset: number };
export type LegalActDetail = LegalActSummary & {
  monitoring: {
    in_catalog: boolean;
    linked_to_clinic: boolean;
    related_publications_count: number;
    currentness_status: string;
    explanation: string;
  };
};
export type LegalActVersion = {
  id: string;
  valid_from: string | null;
  valid_through: string | null;
  source_url: string | null;
  verification_status: string | null;
  completeness_status: string;
  version_kind: string;
  retrieved_at: string;
  has_text: boolean;
  has_original: boolean;
  is_currentness_confirmed: boolean;
  text?: string | null;
};
export type LegalActRelation = {
  id: string;
  relation_type: string;
  direction: string;
  verified_at: string;
  source_url: string | null;
  related_act: Pick<LegalActSummary, 'id' | 'external_id' | 'title' | 'number' | 'act_type' | 'legal_status'>;
};
export type LegalActDocument = {
  document: { id: string; title: string; document_kind: string };
  version: { id: string; number: number; created_at: string } | null;
  link: {
    id: string | null;
    status: string | null;
    method: string | null;
    reference_text: string | null;
    article_refs: string[];
    document_excerpt: string | null;
    legal_basis: string | null;
    explanation: string | null;
    uncertainty: string | null;
    created_at: string | null;
  };
  last_impact: {
    publication_id: string;
    change_status: string | null;
    impact_status: string | null;
    impact_summary: string | null;
    needs_review: boolean | null;
  } | null;
};

export type LegalActListFilters = {
  limit?: number;
  offset?: number;
  q?: string;
  category?: string;
  act_type?: string;
  legal_status?: string;
  has_full_text?: boolean;
  currentness?: 'confirmed' | 'needs_review' | 'historical' | 'future' | 'unknown';
  linked_to_clinic?: boolean;
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const unauthorizedListeners = new Set<() => void>();
const ACCESS_TOKEN_STORAGE_KEY = 'clinicos.accessToken';

function readStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try { return window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY); }
  catch { return null; }
}

let accessToken: string | null = readStoredAccessToken();

export function hasAccessToken() {
  return accessToken !== null;
}

export function setAccessToken(token: string | null) {
  accessToken = token;
  if (typeof window === 'undefined') return;
  try {
    if (token) window.sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
    else window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    // Keep the in-memory session if browser storage is unavailable.
  }
}

export function subscribeToUnauthorized(listener: () => void) {
  unauthorizedListeners.add(listener);
  return () => { unauthorizedListeners.delete(listener); };
}

function handleUnauthorized(isLoginRequest: boolean) {
  setAccessToken(null);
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
  listImpactReviews: (publicationId: string) => request<ImpactReviewRecord[]>(
    `/api/impact-reviews/publications/${encodeURIComponent(publicationId)}`,
  ),
  saveImpactReview: (publicationId: string, resultId: string, payload: {
    decision: ImpactReviewDecision['decision'];
    rationale: string;
    evidence_description?: string;
    evidence_links: string[];
  }) => request(`/api/impact-reviews/publications/${encodeURIComponent(publicationId)}/${encodeURIComponent(resultId)}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  retryPublication: (id: string) => request<Publication>(`/api/publications/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  prepareProposals: (id: string) => request<Proposal[]>(`/api/publications/${encodeURIComponent(id)}/proposals`, { method: 'POST' }),
  sourceCheck: (fromDate: string, throughDate: string) => request<SourceCheckResult>('/api/source-checks', {
    method: 'POST',
    body: JSON.stringify({ from_date: fromDate, through_date: throughDate }),
  }),
  getSourceCheck: (id: string) => request<SourceCheckResult>(`/api/source-checks/${encodeURIComponent(id)}`),
  listSourceChecks: (limit = 20, offset = 0) => request<SourceCheckHistory>(
    `/api/source-checks?limit=${limit}&offset=${offset}`,
  ),
  getCurrentSourceCheck: async (): Promise<SourceCheckResult | null> => {
    try { return await request<SourceCheckResult>('/api/source-checks/current'); }
    catch (reason) {
      if (reason instanceof ApiError && reason.status === 404) return null;
      throw reason;
    }
  },
  getDashboardOverview: (limit = 50, offset = 0) => request<DashboardOverview>(
    `/api/dashboard/overview?limit=${limit}&offset=${offset}`,
  ),
  getLegalActsSummary: () => request<LegalActsSummary>('/api/legal-acts/summary'),
  listLegalActs: (filters: LegalActListFilters = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ limit: 25, offset: 0, ...filters })) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    return request<LegalActListResponse>(`/api/legal-acts?${params.toString()}`);
  },
  getLegalAct: (id: string) => request<LegalActDetail>(`/api/legal-acts/${encodeURIComponent(id)}`),
  listLegalActVersions: (id: string) => request<LegalActVersion[]>(`/api/legal-acts/${encodeURIComponent(id)}/versions`),
  getLegalActVersion: (id: string, versionId: string) => request<LegalActVersion>(
    `/api/legal-acts/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,
  ),
  downloadLegalActOriginal: (id: string, versionId: string) => requestBlob(
    `/api/legal-acts/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/original`,
  ),
  listLegalActRelations: (id: string) => request<LegalActRelation[]>(`/api/legal-acts/${encodeURIComponent(id)}/relations`),
  listLegalActPublications: (id: string) => request<Publication[]>(`/api/legal-acts/${encodeURIComponent(id)}/publications`),
  listLegalActDocuments: (id: string) => request<LegalActDocument[]>(`/api/legal-acts/${encodeURIComponent(id)}/documents`),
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
