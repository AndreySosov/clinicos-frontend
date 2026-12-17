import React, { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  api,
  ApiError,
  hasAccessToken,
  setAccessToken,
  subscribeToUnauthorized,
  type ClinicDocument,
  type DashboardAttentionItem,
  type DashboardOverview,
  type DocumentImpact,
  type ImpactReviewDecision,
  type ImpactReviewRecord,
  type DocumentVersion,
  type Publication,
  type Proposal,
  type RegulatoryActOption,
  type SourceCheckHistory,
  type SourceCheckResult,
  type SourceFact,
  type SourceQuote,
} from './api';
import { createDocumentUploadFormData, filterRegulatoryActs, validateDocumentUpload } from './documentUpload';
import { LegalActs } from './LegalActs';
import { readRoute, routeHash, type Route, type Section } from './routes';
import { isSourceCheckTerminal, MAX_SOURCE_CHECK_DAYS, sourceCheckCompletionNotice, sourceCheckStatusPresentation, startOrJoinSourceCheck, startSourceCheckPolling } from './sourceCheckFlow';
import './style.css';

const sections: { id: Section; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Главная', icon: '⌂' },
  { id: 'monitoring', label: 'Мониторинг', icon: '◷' },
  { id: 'publications', label: 'Публикации', icon: '§' },
  { id: 'documents', label: 'Документы клиники', icon: '▤' },
  { id: 'proposals', label: 'Проверить документы', icon: '✓' },
  { id: 'legal-acts', label: 'Нормативная база', icon: '§' },
];
const MAX_ACT_RESULTS = 40;
const PROPOSAL_HISTORY_PAGE_SIZE = 20;

function navigate(section: Section, id?: string) {
  location.hash = routeHash(section, id);
}

function App() {
  const [route, setRoute] = useState(() => readRoute(location.hash));
  const [identity, setIdentity] = useState<{ email: string; organization: string } | null>(null);
  const [restoringSession, setRestoringSession] = useState(() => hasAccessToken());
  const [publicationRevision, setPublicationRevision] = useState(0);
  const [proposalRevision, setProposalRevision] = useState(0);
  const [documentRevision, setDocumentRevision] = useState(0);
  const [dashboardRevision, setDashboardRevision] = useState(0);
  const [sourceCheckId, setSourceCheckId] = useState<string | null>(null);
  const [sourceCheckResult, setSourceCheckResult] = useState<SourceCheckResult | null>(null);
  const [sourceCheckStarting, setSourceCheckStarting] = useState(false);
  const [sourceCheckRestoring, setSourceCheckRestoring] = useState(false);
  const [sourceCheckError, setSourceCheckError] = useState('');
  const [sourceCheckNotice, setSourceCheckNotice] = useState('');
  const [sourceCheckPollingError, setSourceCheckPollingError] = useState('');

  useEffect(() => {
    const updateRoute = () => setRoute(readRoute(location.hash));
    addEventListener('hashchange', updateRoute);
    return () => removeEventListener('hashchange', updateRoute);
  }, []);

  useEffect(() => subscribeToUnauthorized(() => {
    setIdentity(null);
    setSourceCheckId(null);
    setSourceCheckResult(null);
    setSourceCheckPollingError('');
  }), []);

  useEffect(() => {
    if (!hasAccessToken()) return;
    let cancelled = false;
    void api.me().then(currentUser => {
      if (!cancelled) {
        setIdentity({ email: currentUser.email, organization: currentUser.organization });
      }
    }).catch(() => {
      // A 401 clears the token in the API client; transient API errors keep it for retry.
    }).finally(() => {
      if (!cancelled) setRestoringSession(false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!identity) return;
    let cancelled = false;
    setSourceCheckRestoring(true);
    setSourceCheckError('');
    setSourceCheckId(null);
    setSourceCheckResult(null);
    setSourceCheckPollingError('');
    void api.getCurrentSourceCheck().then(check => {
      if (cancelled) return;
      setSourceCheckResult(check);
      setSourceCheckId(check && !isSourceCheckTerminal(check.status) ? check.id : null);
      if (check && isSourceCheckTerminal(check.status)) {
        setPublicationRevision(value => value + 1);
        setDashboardRevision(value => value + 1);
      }
      setSourceCheckNotice(check && !isSourceCheckTerminal(check.status)
        ? 'Найдена активная проверка. Восстановили её состояние и продолжаем опрос.'
        : '');
    }).catch(() => {
      if (!cancelled) setSourceCheckError('Не удалось восстановить состояние проверки. Обновите страницу и попробуйте ещё раз.');
    }).finally(() => {
      if (!cancelled) setSourceCheckRestoring(false);
    });
    return () => { cancelled = true; };
  }, [identity?.email]);

  useEffect(() => {
    if (!identity || !sourceCheckId) return;
    return startSourceCheckPolling({
      id: sourceCheckId,
      getSourceCheck: api.getSourceCheck,
      onResult: check => {
        setSourceCheckResult(check);
        setSourceCheckPollingError('');
      },
      onError: () => setSourceCheckPollingError('Не удалось обновить состояние проверки. Повторим запрос автоматически.'),
      onFinished: check => {
        setSourceCheckId(currentId => currentId === check.id ? null : currentId);
        setSourceCheckResult(check);
        setSourceCheckPollingError('');
        setSourceCheckNotice(sourceCheckCompletionNotice(check.status));
        setPublicationRevision(value => value + 1);
        setDashboardRevision(value => value + 1);
      },
    });
  }, [identity?.email, sourceCheckId]);

  async function startSourceCheck(fromDate: string, throughDate: string) {
    setSourceCheckStarting(true);
    setSourceCheckError('');
    setSourceCheckNotice('');
    try {
      const { check, joined } = await startOrJoinSourceCheck(
        () => api.sourceCheck(fromDate, throughDate),
        api.getCurrentSourceCheck,
      );
      if (!check) {
        setSourceCheckError('Проверка уже выполняется, но backend пока не вернул текущую задачу. Новый запуск не отправлялся.');
        return;
      }
      setSourceCheckResult(check);
      setSourceCheckPollingError('');
      if (joined) setSourceCheckNotice('Проверка уже выполняется. Подключились к текущей задаче; новый запуск не отправлялся.');
      if (isSourceCheckTerminal(check.status)) {
        setSourceCheckId(null);
        setPublicationRevision(value => value + 1);
        setDashboardRevision(value => value + 1);
        setSourceCheckNotice(sourceCheckCompletionNotice(check.status));
      } else {
        setSourceCheckId(check.id);
      }
    } catch {
      setSourceCheckError('Не удалось запустить проверку. Проверьте соединение и попробуйте позже.');
    } finally {
      setSourceCheckStarting(false);
    }
  }

  async function signIn(email: string, password: string) {
    const result = await api.login(email, password);
    setAccessToken(result.access_token);
    try {
      const currentUser = await api.me();
      setIdentity({
        email: currentUser.email || result.user.email,
        organization: currentUser.organization || result.user.organization,
      });
    } catch {
      setAccessToken(null);
      throw new Error('Не удалось подтвердить сессию. Проверьте данные для входа и повторите попытку.');
    }
  }

  async function signOut() {
    try { await api.logout(); } finally {
      setAccessToken(null);
      setIdentity(null);
      setSourceCheckId(null);
      setSourceCheckResult(null);
    }
  }

  const title = useMemo(() => {
    if (route.section === 'dashboard') return route.id ? 'Нормативное событие' : 'Главная';
    if (route.id) {
      if (route.section === 'legal-acts') return 'Карточка нормативного акта';
      if (route.section === 'publications') return 'Карточка публикации';
      if (route.section === 'documents') return 'Карточка документа';
      if (route.section === 'proposals') return 'Проверка предложения';
    }
    return sections.find(item => item.id === route.section)?.label ?? 'Проверка предложений';
  }, [route]);

  if (restoringSession) {
    return <main className="auth-screen"><section className="auth-card" role="status">Проверяем сохранённую сессию…</section></main>;
  }
  if (!identity) return <LoginScreen onLogin={signIn} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#/dashboard" aria-label="ClinicOS — на главную">clinic<span>OS</span></a>
        <p className="side-label">РАБОЧЕЕ ПРОСТРАНСТВО</p>
        <nav className="nav-list" aria-label="Разделы ClinicOS">
          {sections.map(item => (
            <a
              key={item.id}
              className={`nav-link ${route.section === item.id ? 'active' : ''}`}
              href={`#/${item.id}`}
              aria-current={route.section === item.id ? 'page' : undefined}
            >
              <span aria-hidden="true">{item.icon}</span>{item.label}
            </a>
          ))}
        </nav>
        <div className="side-foot">Предложения системы требуют проверки сотрудником.</div>
      </aside>

      <main className="main-content">
        <header className="page-header">
          <div>
            <span className="eyebrow">CLINICOS / РАБОЧЕЕ ПРОСТРАНСТВО</span>
            <h1>{title}</h1>
          </div>
          <div className="header-actions">
            <div className="api-indicator"><span aria-hidden="true" /> {identity.organization} · {identity.email}</div>
            <button type="button" className="secondary-button logout-button" onClick={() => void signOut()}>Выйти</button>
          </div>
        </header>

        {route.section === 'dashboard' && (
          <Dashboard key={route.id ?? 'overview'} id={route.id} revision={dashboardRevision} />
        )}
        {route.section === 'monitoring' && (
          <Monitoring
            result={sourceCheckResult}
            active={sourceCheckId !== null}
            starting={sourceCheckStarting}
            restoring={sourceCheckRestoring}
            error={sourceCheckError}
            notice={sourceCheckNotice}
            pollingError={sourceCheckPollingError}
            onStart={startSourceCheck}
          />
        )}
        {route.section === 'publications' && (
          <Publications key={route.id ?? 'list'} id={route.id} revision={publicationRevision} onChanged={() => {
            setPublicationRevision(value => value + 1);
            setProposalRevision(value => value + 1);
            setDashboardRevision(value => value + 1);
          }} />
        )}
        {route.section === 'documents' && (
          <Documents key={route.id ?? 'list'} id={route.id} revision={documentRevision} onUploaded={() => { setDocumentRevision(value => value + 1); setDashboardRevision(value => value + 1); }} onChanged={() => { setProposalRevision(value => value + 1); setPublicationRevision(value => value + 1); setDashboardRevision(value => value + 1); }} />
        )}
        {route.section === 'proposals' && (
          <Proposals key={route.id ?? 'list'} id={route.id} revision={proposalRevision} onDecision={() => {
            setProposalRevision(value => value + 1);
            setDocumentRevision(value => value + 1);
            setDashboardRevision(value => value + 1);
          }} />
        )}
        {route.section === 'legal-acts' && <LegalActs key={route.id ?? 'catalog'} id={route.id} />}
      </main>
    </div>
  );
}

function LoginScreen({ onLogin }: { onLogin: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await onLogin(email, password); }
    catch (reason) {
      setError(reason instanceof ApiError && reason.status === 401
        ? 'Неверный email или пароль.'
        : messageOf(reason));
    }
    finally { setBusy(false); }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <a className="brand auth-brand" href="#">clinic<span>OS</span></a>
        <span className="eyebrow">ЗАЩИЩЁННОЕ РАБОЧЕЕ ПРОСТРАНСТВО</span>
        <h1>Вход в ClinicOS</h1>
        <p>Войдите под учетной записью вашей клиники.</p>
        <form className="form-panel auth-form" onSubmit={event => void submit(event)}>
          <label>Email<input type="email" autoComplete="username" required maxLength={320} value={email} onChange={event => setEmail(event.target.value)} /></label>
          <label>Пароль<input type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={event => setPassword(event.target.value)} /></label>
          {error && <ErrorBanner message={error} />}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
        </form>
        <small>Учетную запись выдает администратор системы.</small>
      </section>
    </main>
  );
}

const DASHBOARD_PAGE_SIZE = 20;

function Dashboard({ id, revision }: { id?: string; revision: number }) {
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [items, setItems] = useState<DashboardAttentionItem[]>([]);
  const [event, setEvent] = useState<DashboardAttentionItem | null>(null);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [impactReviews, setImpactReviews] = useState<ImpactReviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  async function loadOverview() {
    setLoading(true);
    setError('');
    try {
      const data = await api.getDashboardOverview(DASHBOARD_PAGE_SIZE, 0);
      setOverview(data);
      setItems(data.attention.items);
    } catch (reason) {
      setError(dashboardError(reason));
    } finally { setLoading(false); }
  }

  async function loadMore() {
    setLoadingMore(true);
    setError('');
    try {
      const page = await api.getDashboardOverview(DASHBOARD_PAGE_SIZE, items.length);
      setItems(current => [...current, ...page.attention.items]);
    } catch (reason) {
      setError(dashboardError(reason));
    } finally { setLoadingMore(false); }
  }

  async function loadEvent(publicationId: string) {
    setLoading(true);
    setError('');
    setEvent(null);
    setPublication(null);
    setImpactReviews([]);
    try {
      let offset = 0;
      let found: DashboardAttentionItem | undefined;
      let dashboard: DashboardOverview | null = null;
      while (!found) {
        const page = await api.getDashboardOverview(100, offset);
        dashboard ??= page;
        found = page.attention.items.find(item => item.publication_id === publicationId);
        if (found || offset + page.attention.items.length >= page.attention.total || page.attention.items.length === 0) break;
        offset += page.attention.items.length;
      }
      if (!found || !dashboard) {
        setError('Событие больше не находится в списке внимания. Обновите главную страницу.');
        return;
      }
      setEvent(found);
      setOverview(dashboard);
      const [publicationResult, reviewResults] = await Promise.all([
        api.getPublication(found.publication_id),
        api.listImpactReviews(found.publication_id),
      ]);
      setPublication(publicationResult);
      setImpactReviews(reviewResults);
    } catch (reason) {
      setError(dashboardError(reason));
    } finally { setLoading(false); }
  }

  useEffect(() => {
    if (id) void loadEvent(id);
    else {
      setEvent(null);
      setPublication(null);
      void loadOverview();
    }
  }, [id, revision]);

  if (loading) return <section className="page-section"><LoadingState label={id ? 'Загружаем нормативное событие…' : 'Загружаем сводку руководителя…'} /></section>;
  if (error && !overview && !event) return <section className="page-section"><ErrorBanner message={error} onRetry={() => id ? void loadEvent(id) : void loadOverview()} /></section>;

  if (id) {
    if (!event || !publication) return <section className="page-section"><BackLink section="dashboard" />{error ? <ErrorBanner message={error} onRetry={() => void loadEvent(id)} /> : <EmptyState title="Событие недоступно" text="Backend не вернул данные для этого события." />}</section>;
    const proposals = event.links.proposals;
    const documents = event.links.documents;
    return <section className="page-section">
      <BackLink section="dashboard" />
      <section className="panel event-summary">
        <div className="event-title-row"><div><StatusBadge value={event.status} /><h2>{event.title}</h2><p className="muted">Обнаружено: {formatDate(event.detected_at)}</p></div><span className="event-count">{documents.length}<small>документов</small></span></div>
        <p className="event-action">{event.action}</p>
        <p className="muted">Событие требует проверки человеком. Потенциальное влияние само по себе не подтверждает нарушение или обязательность изменения.</p>
      </section>
      <section className="panel">
        <SectionHeading title="Нормативный источник" subtitle="Реквизиты и описание из данных публикации backend." />
        <h3>{publication.title}</h3>
        <div className="data-grid">
          <DataItem label="Реквизиты акта" value={publication.analysis?.affected_act_external_id || publication.external_id || 'Не указаны'} />
          <DataItem label="Затронутый акт" value={publication.analysis?.affected_act_title || publication.title} />
          <DataItem label="Дата публикации" value={publication.published_on ? formatDate(publication.published_on) : 'Не указана'} />
          <DataItem label="Вступление в силу" value={publication.effective_on ? formatDate(publication.effective_on) : 'Не указано'} />
          <DataItem label="Состояние анализа" value={statusLabel(publication.analysis_status)} />
        </div>
        {publication.analysis?.summary && <p className="event-description">{publication.analysis.summary}</p>}
        {publication.analysis?.change_basis && <p><strong>Основание по данным анализа:</strong> {publication.analysis.change_basis}</p>}
        {publication.source_url && <p className="source-link"><a href={publication.source_url} target="_blank" rel="noreferrer">Открыть официальный первоисточник ↗</a></p>}
        {publication.analysis?.source_quotes?.length ? <><SectionHeading title="Цитаты из источника" subtitle="Цитаты переданы backend и требуют сверки с первоисточником." /><QuoteList quotes={publication.analysis.source_quotes} fallbackUrl={publication.source_url} /></> : <EmptyInline text="Цитаты источника не предоставлены." />}
      </section>
      <section className="panel">
        <SectionHeading title="Результат экспертной проверки" subtitle="Решения относятся к результату анализа конкретной версии документа и сохраняются отдельно от автоматической оценки." />
        {documents.length ? <div className="event-related-list">{documents.map(document => <a className="event-related-card" key={document.id} href={routeHash('documents', document.id)}><span><strong>{document.title}</strong><span>{document.description || 'Связанный документ клиники'}</span></span><StatusBadge value={document.status || 'needs_review'} /></a>)}</div> : <EmptyInline text="Связанные документы не перечислены в ответе dashboard API." />}
        {publication.document_impacts.length > 0 && <div className="impact-list">{publication.document_impacts.map((impact, index) => {
          const review = impactReviews.find(item => item.document_id === impact.document_id && item.document_version_id === impact.document_version_id);
          return <ImpactReviewCard key={`${impact.document_id || impact.document_title || 'doc'}-${index}`} publicationId={publication.id} impact={impact} review={review} onSaved={async () => {
            setImpactReviews(await api.listImpactReviews(publication.id));
            await loadOverview();
          }} />;
        })}</div>}
        {impactReviews.filter(review => !publication.document_impacts.some(impact => impact.document_id === review.document_id && impact.document_version_id === review.document_version_id)).map(review => <article className="impact-card" key={review.analysis_result_id}><div className="fact-meta"><strong>Предыдущий результат · {review.document_title} · версия {review.document_version_number}</strong>{review.current && <StatusBadge value={review.current.decision} />}</div>{review.current && <><p>{review.current.rationale}</p><small>Проверяющий {review.current.reviewer_user_id} · {formatDate(review.current.decided_at)}</small></>}{review.history.length > 1 && <details><summary>История решений ({review.history.length})</summary>{review.history.slice(0, -1).map(item => <p key={item.id}>{statusLabel(item.decision)} · {item.rationale} · {formatDate(item.decided_at)}</p>)}</details>}</article>)}
      </section>
      <section className="panel">
        <SectionHeading title="Предложения по изменениям" subtitle="Предложения открываются отдельно для ручной проверки и решения." />
        {proposals.length ? <div className="event-related-list">{proposals.map(proposal => <a className="event-related-card" key={proposal.id} href={routeHash('proposals', proposal.id)}><span><strong>{proposal.title}</strong><span>Ожидает решения сотрудника</span></span><span className="arrow" aria-hidden="true">→</span></a>)}</div> : <EmptyInline text="Для этого события нет предложений, ожидающих решения." />}
      </section>
      {error && <ErrorBanner message={error} />}
    </section>;
  }

  if (!overview) return <section className="page-section"><EmptyState title="Сводка недоступна" text="Backend не вернул данные сводки руководителя." /></section>;
  const activity = overview.activity_30d;
  return <section className="page-section dashboard-page">
    {error && <ErrorBanner message={error} onRetry={() => void loadOverview()} />}
    <section className="panel dashboard-attention">
      <div className="dashboard-section-heading"><div><span className="eyebrow">РАБОЧИЙ ПРИОРИТЕТ</span><h2>Требуют вашего внимания</h2><p>События и предложения, для которых нужно решение или проверка сотрудника.</p></div><span className="dashboard-total">{overview.attention.total}<small>событий</small></span></div>
      {items.length ? <div className="record-list">{items.map(item => <a className="record-card dashboard-event-card" key={item.id} href={routeHash('dashboard', item.publication_id)}><span className="record-icon" aria-hidden="true">§</span><span className="record-body"><span className="record-tags"><StatusBadge value={item.status} />{(item.links.proposals?.length ?? 0) > 0 && <StatusBadge value="pending" />}</span><span className="record-title">{item.title}</span><span className="record-summary">{item.action}</span><span className="record-meta">{formatDate(item.detected_at)} · {item.document_ids?.length ?? 0} документов · {item.proposal_ids?.length ?? 0} предложений</span></span><span className="arrow" aria-hidden="true">→</span></a>)}</div> : <EmptyState title="Сейчас нет задач для внимания" text="Backend не вернул событий, требующих решения или проверки. Новые задачи появятся здесь после автоматической обработки." />}
      {items.length < overview.attention.total && <button className="secondary-button dashboard-more" type="button" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Загружаем…' : 'Показать ещё'}</button>}
    </section>

    <section className="panel">
      <SectionHeading title="Что ClinicOS сделал за последние 30 дней" subtitle={`Период: ${formatDate(activity.period.start)} — ${formatDate(activity.period.end)} (UTC). Счётчики получены из backend.`} />
      <div className="dashboard-metrics">
        <DashboardMetric label="Завершённые попытки проверки источника" value={activity.source_checks_completed} href={routeHash('monitoring')} />
        <DashboardMetric label="Публикаций обработано" value={activity.publications_processed} href={routeHash('publications')} />
        <DashboardMetric label="Возможных изменений выявлено" value={activity.potentially_applicable_changes} href={routeHash('publications')} />
        <DashboardMetric label="Предложений подготовлено" value={activity.proposals_prepared} href={routeHash('proposals')} />
        <DashboardMetric label="Предложений утверждено" value={activity.proposals_approved} href={routeHash('proposals')} />
        <DashboardMetric label="Версий документов создано" value={activity.document_versions_created} href={routeHash('documents')} />
      </div>
    </section>
    <p className="dashboard-updated">Сводка сформирована: {formatDate(overview.generated_at)}</p>
  </section>;
}

function DashboardMetric({ label, value, href }: { label: string; value: number; href: string }) {
  return <a className="dashboard-metric" href={href}><span>{label}</span><strong>{value}</strong><span className="dashboard-metric-link">Открыть раздел →</span></a>;
}

function dashboardError(reason: unknown) {
  if (reason instanceof ApiError) {
    if (reason.status === 404) return 'Dashboard API недоступен на подключённом backend. Обновите backend до версии с GET /api/dashboard/overview.';
    return `Не удалось загрузить данные руководителя (HTTP ${reason.status}). Повторите запрос позже.`;
  }
  return 'Не удалось связаться с backend. Проверьте подключение и повторите запрос.';
}

function Monitoring({
  result,
  active,
  starting,
  restoring,
  error,
  notice,
  pollingError,
  onStart,
}: {
  result: SourceCheckResult | null;
  active: boolean;
  starting: boolean;
  restoring: boolean;
  error: string;
  notice: string;
  pollingError: string;
  onStart: (fromDate: string, throughDate: string) => Promise<void>;
}) {
  const [fromDate, setFromDate] = useState('');
  const [throughDate, setThroughDate] = useState('');
  const [validationError, setValidationError] = useState('');
  const [history, setHistory] = useState<SourceCheckHistory | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const busy = starting || restoring || active;

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const result = await api.listSourceChecks(20, 0);
        if (!cancelled) {
          setHistory(result);
          setHistoryError('');
        }
      } catch {
        if (!cancelled) setHistoryError('Не удалось загрузить историю. Попробуйте обновить страницу.');
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [result?.id, result?.status]);

  async function loadMoreHistory() {
    if (!history || historyLoadingMore) return;
    setHistoryLoadingMore(true);
    setHistoryError('');
    try {
      const next = await api.listSourceChecks(20, history.items.length);
      setHistory(current => current
        ? { ...next, items: [...current.items, ...next.items] }
        : next);
    } catch {
      setHistoryError('Не удалось загрузить историю. Попробуйте ещё раз.');
    } finally {
      setHistoryLoadingMore(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (fromDate > throughDate) {
      setValidationError('Дата начала периода должна быть раньше даты окончания.');
      return;
    }
    const requestedDays = Math.floor((Date.parse(throughDate) - Date.parse(fromDate)) / 86_400_000) + 1;
    if (requestedDays > MAX_SOURCE_CHECK_DAYS) {
      setValidationError(`Одна проверка охватывает не более ${MAX_SOURCE_CHECK_DAYS} календарных дней. Разбейте период на несколько запусков.`);
      return;
    }
    if (!window.confirm('Проверка запросит официальный источник и сохранит найденные подходящие публикации. Сам source check не вызывает LLM. Запустить внеплановую проверку?')) return;
    setValidationError('');
    await onStart(fromDate, throughDate);
  }

  const statusView = result ? sourceCheckStatusPresentation(result.status) : null;

  return (
    <section className="page-section">
      <div className="intro-card">
        <div>
          <span className="eyebrow">АВТОМАТИЧЕСКИ РАЗ В НЕДЕЛЮ</span>
          <h2>Мониторинг официального источника</h2>
          <p>Backend проверяет новые публикации по расписанию. Здесь отображаются последние запуски и их результаты; внеплановую проверку можно запустить вручную.</p>
        </div>
      </div>
      <div className="warning-callout" role="note">
        <strong>Что проверяется</strong>
        <p>Одна проверка охватывает не более {MAX_SOURCE_CHECK_DAYS} календарных дней. В публикации попадают точные ссылки на акты из списка отслеживания и узкие федеральные акты по медицинскому предмету; похожие слова или общее ведомство сами по себе не создают событие. Проверка источника не запускает платный LLM-анализ.</p>
      </div>
      <section className="panel source-check-history" aria-labelledby="source-check-history-title">
        <div className="section-heading"><div><h2 id="source-check-history-title">История запусков</h2><p className="muted">Последние проверки официального архива.</p></div></div>
        {historyLoading && <p className="muted" role="status">Загружаем историю…</p>}
        {historyError && <ErrorBanner message={`Не удалось загрузить историю проверок: ${historyError}`} />}
        {!historyLoading && !historyError && history?.items.length === 0 && <p className="empty-inline">Запусков ещё нет. Первый автоматический запуск появится после старта backend.</p>}
        {history?.items.length ? <div className="source-check-history-list">
          {history.items.map(check => {
            return <article className="source-check-history-item" key={check.id}>
              <div className="source-check-history-heading"><strong>{check.started_at ? formatDate(check.started_at) : 'Время не указано'}</strong><StatusBadge value={check.status} /></div>
              {check.status === 'cancelled'
                ? <p className="source-check-history-meta">Запуск остановлен; его результаты не учитываются.</p>
                : <>
                  <p className="source-check-history-meta">Период: {check.requested_from || 'не указан'} — {check.requested_through || 'не указан'} · найдено публикаций: {check.publication_count}</p>
                  {check.finished_at && <p className="source-check-history-meta">Завершена: {formatDate(check.finished_at)}</p>}
                  {check.processed_through && <p className="source-check-history-meta">Обработано по: {check.processed_through} · охват: {coverageLabel(check.coverage_state)}</p>}
                </>}
              {check.coverage_message && <p className="source-check-history-meta">{check.coverage_message}</p>}
              {check.error_message && <div className="inline-note error" role="alert">{check.error_message}</div>}
            </article>;
          })}
        </div> : null}
        {history && history.total > history.items.length && <button className="secondary-button" type="button" onClick={() => void loadMoreHistory()} disabled={historyLoadingMore}>{historyLoadingMore ? 'Загружаем…' : `Показать ещё (${history.total - history.items.length})`}</button>}
      </section>
      <details className="panel source-check-manual">
        <summary>Запустить внеплановую проверку</summary>
        <p className="muted">Используйте для повторной проверки выбранного периода. Максимум {MAX_SOURCE_CHECK_DAYS} календарных дней за один запуск.</p>
      <form className="panel form-panel" onSubmit={submit}>
        <div className="form-grid">
          <label>Дата начала<input type="date" required value={fromDate} onChange={event => setFromDate(event.target.value)} /></label>
          <label>Дата окончания<input type="date" required value={throughDate} onChange={event => setThroughDate(event.target.value)} /></label>
        </div>
        {validationError && <ErrorBanner message={validationError} />}
        {error && <ErrorBanner message={error} />}
        <button className="primary-button" type="submit" disabled={busy}>{restoring ? 'Восстанавливаем состояние…' : starting ? 'Запускаем проверку…' : active ? 'Проверка выполняется…' : 'Запустить проверку'}</button>
      </form>
      </details>
      {notice && <div className={active ? 'inline-note' : 'success-banner'} role="status">{notice}</div>}
      {pollingError && <div className="inline-note warning" role="status">Не удалось обновить состояние проверки. Опрос продолжится автоматически: {pollingError}</div>}
      {result && <section className="panel result-panel" aria-live="polite">
        <div className="result-heading">
          <div><span className="eyebrow">СОСТОЯНИЕ ПРОВЕРКИ</span><h2>Проверка источника</h2><p className={`source-check-outcome ${statusView?.tone}`} role="status">{statusView?.label}</p><p className="muted">{result.status === 'running' ? 'Задача выполняется в фоне. Состояние обновляется автоматически.' : 'Получен конечный статус от backend.'}</p></div>
          <StatusBadge value={result.status} />
        </div>
        <dl className="data-grid">
          <DataItem label={result.status === 'cancelled' ? 'Результаты запуска' : 'Публикаций найдено'} value={result.status === 'cancelled' ? 'Не учитываются' : String(result.publication_count ?? 0)} />
          <DataItem label="Запрошено с" value={result.requested_from || 'Не указано'} />
          <DataItem label="Запрошено по" value={result.requested_through || 'Не указано'} />
          <DataItem label="Обработано по" value={result.processed_through || (result.status === 'running' ? 'Обработка ещё не началась' : 'Не указано')} />
          <DataItem label="Охват" value={coverageLabel(result.coverage_state)} />
        </dl>
        {result.status === 'running' && <div className="inline-note" role="status">Проверка продолжается. Повторный запуск недоступен, пока задача не завершится.</div>}
        {result.status === 'cancelled' && <div className="inline-note warning" role="status">Этот запуск остановлен. Его найденные записи не учитываются.</div>}
        {result.coverage_message && <div className={`inline-note ${result.status === 'incomplete_coverage' || result.coverage_state === 'incomplete' ? 'warning' : ''}`}><strong>Информация об охвате:</strong> {result.coverage_message}</div>}
        {result.error_message && <ErrorBanner message={`Ошибка проверки: ${result.error_message}`} />}
        {!isSourceCheckTerminal(result.status) && <p className="muted">Проверка ещё не завершена — итоговое состояние и охват могут измениться.</p>}
        {['checked_no_changes', 'publications_found', 'incomplete_coverage'].includes(result.status) && <p className="muted">Список публикаций обновлён. <a href="#/publications">Открыть публикации</a></p>}
      </section>}
    </section>
  );
}

function Publications({ id, revision, onChanged }: { id?: string; revision: number; onChanged: () => void }) {
  const [items, setItems] = useState<Publication[]>([]);
  const [publication, setPublication] = useState<Publication | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createdProposals, setCreatedProposals] = useState<Proposal[] | null>(null);

  async function loadList() {
    setLoading(true);
    setError('');
    try { setItems(await api.listPublications()); }
    catch (reason) { setError(messageOf(reason)); }
    finally { setLoading(false); }
  }

  async function loadDetail() {
    if (!id) return;
    setLoading(true);
    setError('');
    try { setPublication(await api.getPublication(id)); }
    catch (reason) { setError(messageOf(reason)); }
    finally { setLoading(false); }
  }

  useEffect(() => { if (id) void loadDetail(); else void loadList(); }, [id, revision]);

  async function retryAnalysis() {
    if (!publication || !window.confirm('Повтор анализа может вызвать LLM и тарифицироваться. Backend также может подготовить предложения после успешного анализа. Продолжить?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await api.retryPublication(publication.id);
      setPublication(updated);
      await loadList();
      setNotice('Backend завершил повторную обработку. Показано состояние из ответа сервера.');
      onChanged();
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function prepareProposals() {
    if (!publication || !window.confirm('Подготовка предложений использует результаты анализа и может вызвать LLM, что может тарифицироваться. Продолжить?')) return;
    setBusy(true); setError(''); setNotice(''); setCreatedProposals(null);
    try {
      const created = await api.prepareProposals(publication.id);
      setCreatedProposals(created);
      setNotice(`Backend вернул предложений: ${created.length}.`);
      await loadDetail();
      onChanged();
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  if (id) {
    if (loading && !publication) return <LoadingState label="Загружаем публикацию…" />;
    if (!publication) return <><BackLink section="publications" />{error ? <ErrorBanner message={error} onRetry={() => void loadDetail()} /> : <EmptyState title="Публикация не найдена" text="Backend не вернул карточку с этим идентификатором." />}</>;
    const facts = publication.document_impacts.flatMap(impact => (impact.source_facts ?? []).map(fact => ({ impact, fact })));
    return <section className="page-section">
      <BackLink section="publications" />
      {error && <ErrorBanner message={error} onRetry={() => void loadDetail()} />}
      {notice && <SuccessBanner message={notice} />}
      <div className="detail-title-row">
        <div><StatusBadge value={publication.processing_state} /><h2>{publication.title}</h2><p className="muted">ID источника: {publication.external_id || 'не указан'}</p></div>
        <div className="action-stack">
          <button className="secondary-button" disabled={busy} onClick={() => void retryAnalysis()}>{busy ? 'Обрабатывается…' : 'Повторить анализ'}</button>
          <button className="primary-button" disabled={busy} onClick={() => void prepareProposals()}>Проверить документы</button>
        </div>
      </div>
      <section className="panel">
        <SectionHeading title="Источник и обработка" subtitle="Состояния и ошибки backend показаны без автоматического повтора." />
        <div className="data-grid">
          <DataItem label="Дата публикации" value={publication.published_on ? formatDate(publication.published_on) : 'Не указана'} />
          <DataItem label="Вступление в силу" value={publication.effective_on ? formatDate(publication.effective_on) : 'Не указано'} />
          <DataItem label="Связь с актом" value={statusLabel(publication.link_state)} />
          <DataItem label="Извлечение текста" value={statusLabel(publication.text_extraction_status)} />
          <DataItem label="Статус анализа" value={statusLabel(publication.analysis_status)} />
        </div>
        {publication.source_url && <p className="source-link"><a href={publication.source_url} target="_blank" rel="noreferrer">Открыть официальный первоисточник ↗</a></p>}
        {publication.analysis_error_code && <div className="inline-note error"><strong>Ошибка анализа (код backend):</strong> {publication.analysis_error_code}</div>}
        {publication.proposal_error_code && <div className="inline-note error"><strong>Ошибка подготовки предложения (код backend):</strong> {publication.proposal_error_code}</div>}
      </section>
      {publication.analysis ? <>
        <section className="panel inference-panel">
          <SectionHeading title="Предварительный вывод системы" subtitle="Сгенерированный вывод не является юридическим заключением." />
          <p>{publication.analysis.summary || 'Резюме не предоставлено.'}</p>
          {publication.analysis.change_basis && <p><strong>Основание в анализе:</strong> {publication.analysis.change_basis}</p>}
          {publication.analysis.change_nature && <DataItem label="Характер изменения" value={statusLabel(publication.analysis.change_nature)} />}
          {publication.analysis.affected_act_title && <DataItem label="Связанный акт" value={publication.analysis.affected_act_title} />}
          <Disclaimer>Автоматический анализ — предварительная подсказка. Проверьте первоисточник и факты самостоятельно.</Disclaimer>
        </section>
        <section className="panel">
          <SectionHeading title="Цитаты из источника" subtitle="Цитаты показаны в том виде, в котором их вернул backend." />
          <QuoteList quotes={publication.analysis.source_quotes} fallbackUrl={publication.source_url} />
        </section>
        <section className="panel">
          <SectionHeading title="Найденные факты" subtitle="API передаёт source_facts внутри результатов влияния на документы." />
          {facts.length ? <div className="fact-list">{facts.map(({ impact, fact }, index) => <FactCard key={`${impact.document_title || 'document'}-${index}`} fact={fact} context={impact.document_title || 'Документ клиники'} fallbackUrl={publication.source_url} />)}</div> : <EmptyInline text="Факты в ответе backend отсутствуют." />}
        </section>
        <section className="panel">
          <SectionHeading title="Влияние на документы" subtitle="Предварительная оценка системы; требует проверки человеком." />
          {publication.document_impacts.length ? <div className="impact-list">{publication.document_impacts.map((impact, index) => <ImpactCard key={`${impact.document_external_key}-${index}`} impact={impact} />)}</div> : <EmptyInline text="Backend не вернул оценку влияния на документы." />}
        </section>
        <section className="panel">
          <SectionHeading title="Ограничения обработки" />
          {publication.analysis.known_limitations.length ? <ul className="limitation-list">{publication.analysis.known_limitations.map((item, index) => <li key={index}>{item}</li>)}</ul> : <EmptyInline text="Ограничения не указаны в ответе." />}
          {publication.text_extraction_status && publication.text_extraction_status !== 'text_layer' && publication.text_extraction_status !== 'ocr_completed' && <div className="inline-note warning">Извлечение текста: {statusLabel(publication.text_extraction_status)}. Ошибки и ограничения обработки не следует считать отсутствием изменений.</div>}
        </section>
      </> : <div className="panel"><EmptyInline text="Анализ для этой публикации не предоставлен. Откройте действие повтора вручную, если готовы к возможному LLM-вызову." /></div>}
      {createdProposals && <section className="panel">
        <SectionHeading title="Ответ подготовки предложений" />
        {createdProposals.length ? <ul className="created-list">{createdProposals.map(proposal => <li key={proposal.id}><a href={`#/proposals/${encodeURIComponent(proposal.id)}`}>{proposal.document?.title || 'Предложение'} · {statusLabel(proposal.status)}</a></li>)}</ul> : <EmptyInline text="Backend не создал предложений для этой публикации." />}
      </section>}
    </section>;
  }

  return <section className="page-section">
    <div className="intro-card"><div><span className="eyebrow">ПОЛУЧЕНО ИЗ BACKEND</span><h2>Нормативные публикации</h2><p>Открытие карточки ничего не запускает. Повторный анализ и подготовка предложений доступны только вручную.</p></div><button className="secondary-button" onClick={() => void loadList()} disabled={loading}>{loading ? 'Загружаем…' : 'Обновить список'}</button></div>
    {error && <ErrorBanner message={error} onRetry={() => void loadList()} />}
    {loading ? <LoadingState label="Загружаем публикации…" /> : items.length === 0 ? <EmptyState title="Публикаций пока нет" text="После запуска мониторинга результаты появятся здесь. Публикации для заполнения списка не подставляются." /> : <div className="record-list">{items.map(item => <a className="record-card" key={item.id} href={`#/publications/${encodeURIComponent(item.id)}`}>
      <span className="record-icon" aria-hidden="true">§</span><span className="record-body"><span className="record-title">{item.title}</span><span className="record-meta">{item.external_id || item.id} · опубликовано: {item.published_on ? formatDate(item.published_on) : 'дата не указана'}</span><span className="record-tags"><StatusBadge value={item.processing_state} /><StatusBadge value={item.analysis_status || 'analysis_not_run'} /></span>{item.analysis?.summary && <span className="record-summary">{item.analysis.summary}</span>}{(item.analysis_error_code || item.proposal_error_code) && <span className="record-error">Есть ошибка обработки — откройте карточку</span>}</span><span className="arrow" aria-hidden="true">→</span>
    </a>)}</div>}
  </section>;
}

function Documents({ id, revision, onUploaded, onChanged }: { id?: string; revision: number; onUploaded: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<ClinicDocument[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [regulatoryActs, setRegulatoryActs] = useState<RegulatoryActOption[]>([]);
  const [selectedActIds, setSelectedActIds] = useState<string[]>([]);
  const [actSearch, setActSearch] = useState('');
  const [actPickerOpen, setActPickerOpen] = useState(false);
  const actPickerRef = useRef<HTMLDivElement>(null);
  const [actsLoading, setActsLoading] = useState(false);
  const [actsError, setActsError] = useState('');
  const [document, setDocument] = useState<ClinicDocument | null>(null);
  const [isArchived, setIsArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploading, setUploading] = useState(false);
  const [savingActLinks, setSavingActLinks] = useState(false);
  const [actLinkNotice, setActLinkNotice] = useState('');
  const [actLinkError, setActLinkError] = useState('');
  const [recheckCandidates, setRecheckCandidates] = useState<Publication[]>([]);
  const [recheckResults, setRecheckResults] = useState<Record<string, string>>({});
  const [recheckingPublicationId, setRecheckingPublicationId] = useState<string | null>(null);
  const [documentActionBusy, setDocumentActionBusy] = useState(false);
  const [documentActionNotice, setDocumentActionNotice] = useState('');
  const [documentActionError, setDocumentActionError] = useState('');
  const [restoringDocumentId, setRestoringDocumentId] = useState<string | null>(null);
  const [listActionNotice, setListActionNotice] = useState('');
  const [listActionError, setListActionError] = useState('');
  const selectedActs = regulatoryActs.filter(act => selectedActIds.includes(act.external_id));
  const matchingActs = useMemo(() => filterRegulatoryActs(regulatoryActs, actSearch), [regulatoryActs, actSearch]);
  const visibleActs = matchingActs.slice(0, MAX_ACT_RESULTS);
  const actLinksChanged = document !== null && (
    selectedActIds.length !== document.regulatory_act_external_ids.length
    || selectedActIds.some(externalId => !document.regulatory_act_external_ids.includes(externalId))
  );

  async function loadList() {
    setLoading(true); setError('');
    try {
      const documents = await api.listDocuments({ includeArchived: showArchived });
      setItems(documents.filter(item => showArchived ? Boolean(item.archived_at) : !item.archived_at));
    }
    catch (reason) { setError(messageOf(reason)); }
    finally { setLoading(false); }
  }
  async function loadDetail() {
    if (!id) return;
    setLoading(true); setError('');
    try {
      const loaded = await api.getDocument(id);
      setDocument(loaded);
      setIsArchived(Boolean(loaded.archived_at));
      setSelectedActIds([...loaded.regulatory_act_external_ids]);
    }
    catch (reason) { setError(messageOf(reason)); }
    finally { setLoading(false); }
  }
  async function loadRegulatoryActs() {
    setActsLoading(true); setActsError('');
    try { setRegulatoryActs(await api.listRegulatoryActs()); }
    catch (reason) {
      setRegulatoryActs([]);
      setActsError(reason instanceof ApiError && reason.status === 404
        ? 'Список актов пока недоступен в backend. Можно продолжить оформление без привязки к акту.'
        : messageOf(reason));
    }
    finally { setActsLoading(false); }
  }
  useEffect(() => {
    if (id) void loadDetail();
    else void loadList();
  }, [id, revision, showArchived]);
  useEffect(() => {
    void loadRegulatoryActs();
  }, [id, revision]);
  useEffect(() => {
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !actPickerRef.current?.contains(event.target)) setActPickerOpen(false);
    };
    window.document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => window.document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, []);

  function renderActPicker(prefix: string) {
    const searchId = `act-search-${prefix}`;
    const optionsId = `act-options-${prefix}`;
    return <fieldset className="act-picker">
      <legend>Связанные нормативные акты <span className="muted">(необязательно)</span></legend>
      <label htmlFor={searchId}>Найти акт по названию</label>
      <div className="act-search-wrap" ref={actPickerRef} onBlur={event => { if (!(event.relatedTarget instanceof Node) || !actPickerRef.current?.contains(event.relatedTarget)) setActPickerOpen(false); }}>
        <input id={searchId} type="search" value={actSearch} aria-expanded={actPickerOpen} aria-controls={optionsId} onFocus={() => setActPickerOpen(true)} onKeyDown={event => { if (event.key === 'Escape') setActPickerOpen(false); }} onChange={event => { setActSearch(event.target.value); setActPickerOpen(true); }} placeholder="Начните вводить название" />
        {actsLoading && <p className="picker-message" role="status">Загружаем список отслеживаемых актов…</p>}
        {actsError && <div className="picker-error"><p>Не удалось загрузить список актов: {actsError}</p><button className="text-button" type="button" onClick={() => void loadRegulatoryActs()}>Повторить</button></div>}
        {!actsLoading && !actsError && regulatoryActs.length === 0 && <p className="picker-message">Пока нет отслеживаемых актов. После их добавления список появится здесь.</p>}
        <div id={optionsId} className="act-options" role="group" aria-label="Отслеживаемые нормативные акты" hidden={!actPickerOpen || actsLoading || Boolean(actsError) || regulatoryActs.length === 0}>
          {visibleActs.map(act => <label className="act-option" key={act.external_id}>
            <input type="checkbox" checked={selectedActIds.includes(act.external_id)} onChange={event => setSelectedActIds(current => event.target.checked ? [...current, act.external_id] : current.filter(idValue => idValue !== act.external_id))} />
            <span>{act.title}</span>
          </label>)}
          {matchingActs.length === 0 && <p className="picker-message">По этому запросу акты не найдены.</p>}
          {matchingActs.length > MAX_ACT_RESULTS && <p className="picker-message">Найдено актов: {matchingActs.length}. Показаны первые {MAX_ACT_RESULTS}; уточните запрос.</p>}
        </div>
      </div>
      {selectedActs.length > 0 && <div className="selected-act-list" aria-label="Выбранные нормативные акты">{selectedActs.map(act => <span className="selected-act" key={act.external_id}>{act.title}<button type="button" aria-label={`Убрать ${act.title}`} onClick={() => setSelectedActIds(current => current.filter(idValue => idValue !== act.external_id))}>×</button></span>)}</div>}
      {selectedActIds.length > 0 && <p className="picker-message" aria-live="polite">Выбрано актов: {selectedActIds.length}</p>}
    </fieldset>;
  }

  async function saveActLinks(event: FormEvent) {
    event.preventDefault();
    if (!document) return;
    const previousIds = document.regulatory_act_external_ids;
    const newlyLinkedIds = selectedActIds.filter(externalId => !previousIds.includes(externalId));
    setSavingActLinks(true); setActLinkError(''); setActLinkNotice(''); setRecheckCandidates([]); setRecheckResults({});
    try {
      const updated = await api.updateDocumentRegulatoryActs(document.id, selectedActIds);
      setDocument(updated);
      setSelectedActIds([...updated.regulatory_act_external_ids]);
      setActLinkNotice('Связи с нормативными актами сохранены.');
      if (newlyLinkedIds.length > 0) {
        try {
          const publications = await api.listPublications();
          const alreadyProcessed = publications.filter(publication =>
            publication.analysis_status === 'completed'
            && publication.analysis?.affected_act_external_id
            && newlyLinkedIds.includes(publication.analysis.affected_act_external_id),
          );
          setRecheckCandidates(alreadyProcessed);
          if (alreadyProcessed.length > 0) {
            const shouldPrepare = window.confirm(
              `Связи сохранены. Найдены ранее проанализированные публикации: ${alreadyProcessed.length}. Подготовить предложения для связанных документов? Будет использован сохранённый анализ актов, без повторного скачивания и анализа публикаций. Для оценки внутренних документов backend может вызвать LLM, это может тарифицироваться. Результаты останутся на проверке сотрудника. Продолжить?`,
            );
            if (shouldPrepare) {
              for (const publication of alreadyProcessed) {
                setRecheckingPublicationId(publication.id);
                try {
                  const created = await api.prepareProposals(publication.id);
                  setRecheckResults(current => ({
                    ...current,
                    [publication.id]: created.length > 0
                      ? `Подготовка завершена: создано предложений — ${created.length}. Они доступны в разделе «Проверить документы».`
                      : 'Предложений не создано. Это само по себе не подтверждает, что документ не затронут: проверьте результат публикации и ограничения анализа.',
                  }));
                } catch (reason) {
                  setRecheckResults(current => ({ ...current, [publication.id]: `Не удалось подготовить предложения: ${messageOf(reason)}` }));
                }
              }
              setActLinkNotice('Связи сохранены. Проверка публикаций по сохранённому анализу завершена; откройте «Проверить документы» для просмотра результатов.');
              onChanged();
            } else {
              setActLinkNotice(`Связи сохранены. Найдены ${alreadyProcessed.length} ранее проанализированные публикации. Подготовку предложений можно запустить ниже; проверка пока не выполнена.`);
            }
          } else {
            setActLinkNotice('Связи сохранены. Ранее проанализированные публикации по добавленным актам не найдены; новые публикации будут проверяться при мониторинге.');
          }
        } catch (reason) {
          setActLinkError(`Связи сохранены, но не удалось проверить обработанные публикации: ${messageOf(reason)}`);
        }
      }
    } catch (reason) {
      setActLinkError(messageOf(reason));
    } finally {
      setSavingActLinks(false);
    }
  }

  async function archiveCurrentDocument() {
    if (!document || isArchived || !window.confirm('Убрать документ из активного списка? Он переместится в архив, а версии и предложения сохранятся.')) return;
    setDocumentActionBusy(true); setDocumentActionError(''); setDocumentActionNotice('');
    try {
      await api.archiveDocument(document.id);
      setIsArchived(true);
      setDocumentActionNotice('Документ убран из активного списка. Версии и предложения сохранены.');
    } catch (reason) {
      setDocumentActionError(messageOf(reason));
    } finally {
      setDocumentActionBusy(false);
    }
  }

  async function restoreCurrentDocument() {
    if (!document || !isArchived) return;
    setDocumentActionBusy(true); setDocumentActionError(''); setDocumentActionNotice('');
    try {
      await api.restoreDocument(document.id);
      setIsArchived(false);
      setDocumentActionNotice('Документ восстановлен и снова доступен в активном списке.');
    } catch (reason) {
      setDocumentActionError(messageOf(reason));
    } finally {
      setDocumentActionBusy(false);
    }
  }

  async function restoreFromArchive(item: ClinicDocument) {
    setRestoringDocumentId(item.id); setListActionError(''); setListActionNotice('');
    try {
      await api.restoreDocument(item.id);
      setListActionNotice('Документ восстановлен и перемещён в активный список. Версии и предложения сохранены.');
      await loadList();
    } catch (reason) {
      setListActionError(messageOf(reason));
    } finally {
      setRestoringDocumentId(null);
    }
  }

  async function prepareSavedAnalysis(publication: Publication) {
    if (!window.confirm(`Подготовить предложения по публикации «${publication.title}» из сохранённого анализа? Повторного получения и анализа нормативного акта не будет. Оценка внутренних документов может вызвать тарифицируемый LLM. Результаты останутся на проверке сотрудника.`)) return;
    setRecheckingPublicationId(publication.id); setActLinkError('');
    try {
      const created = await api.prepareProposals(publication.id);
      setRecheckResults(current => ({
        ...current,
        [publication.id]: created.length > 0
          ? `Подготовка завершена: создано предложений — ${created.length}. Они доступны в разделе «Проверить документы».`
          : 'Предложений не создано. Это само по себе не подтверждает, что документ не затронут: проверьте результат публикации и ограничения анализа.',
      }));
      onChanged();
    } catch (reason) {
      setRecheckResults(current => ({ ...current, [publication.id]: `Не удалось подготовить предложения: ${messageOf(reason)}` }));
    } finally {
      setRecheckingPublicationId(null);
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = new FormData(formElement);
    const formFile = values.get('document');
    const file = formFile instanceof File ? formFile : null;
    const validationError = validateDocumentUpload(String(values.get('title') || ''), file);
    if (validationError || !file) {
      setError(validationError || 'Выберите файл DOCX.');
      return;
    }
    setUploading(true); setError(''); setNotice('');
    try {
      const uploadForm = createDocumentUploadFormData(
        String(values.get('title') || ''),
        file,
        selectedActIds,
      );
      const uploaded = await api.uploadDocument(uploadForm);
      setNotice('Документ загружен. Состояние и версия получены от backend.');
      await loadList();
      onUploaded();
      navigate('documents', uploaded.id);
    } catch (reason) { setError(messageOf(reason)); }
    finally { setUploading(false); }
  }

  if (id) {
    if (loading && !document) return <LoadingState label="Загружаем документ…" />;
    if (!document) return <><BackLink section="documents" />{error ? <ErrorBanner message={error} onRetry={() => void loadDetail()} /> : <EmptyState title="Документ не найден" text="Backend не вернул карточку с этим идентификатором." />}</>;
    return <section className="page-section">
      <BackLink section="documents" />
      {error && <ErrorBanner message={error} onRetry={() => void loadDetail()} />}
      {documentActionNotice && <SuccessBanner message={documentActionNotice} />}
      {documentActionError && <ErrorBanner message={documentActionError} />}
      <div className="detail-title-row"><div>{isArchived && <StatusBadge value="Архив" />}<h2>{document.title}</h2><p className="muted">Текущая версия: {document.current_version ?? 'не указана'}</p></div><div className="action-stack">{isArchived
        ? <button className="primary-button" disabled={documentActionBusy} onClick={() => void restoreCurrentDocument()}>{documentActionBusy ? 'Восстанавливаем…' : 'Восстановить'}</button>
        : <button className="secondary-button danger-outline" disabled={documentActionBusy} onClick={() => void archiveCurrentDocument()}>{documentActionBusy ? 'Перемещаем…' : 'Убрать из активных'}</button>}</div></div>
      <section className="panel act-links-panel">
        <SectionHeading title="Связанные нормативные акты" subtitle="Связи определяют, какие автоматические проверки смогут учитывать этот документ." />
        {document.regulatory_act_external_ids.length === 0 && <div className="warning-callout" role="note">Документ не участвует в автоматической проверке изменений.</div>}
        <form className="document-acts-form" onSubmit={saveActLinks}>
          {renderActPicker('document')}
          <div className="act-link-actions">
            <button type="submit" className="primary-button" disabled={!actLinksChanged || savingActLinks}>{savingActLinks ? 'Сохраняем…' : 'Сохранить связи'}</button>
            {actLinksChanged && <button type="button" className="secondary-button" disabled={savingActLinks} onClick={() => setSelectedActIds([...document.regulatory_act_external_ids])}>Отменить изменения</button>}
            {document.regulatory_act_external_ids.length > 0 && <button type="button" className="text-button clear-act-links" disabled={savingActLinks || selectedActIds.length === 0} onClick={() => setSelectedActIds([])}>Очистить все связи</button>}
          </div>
        </form>
        {actLinkNotice && <SuccessBanner message={actLinkNotice} />}
        {actLinkError && <ErrorBanner message={actLinkError} />}
      </section>
      {recheckCandidates.length > 0 && <section className="panel">
        <SectionHeading title="Публикации по новым связям" subtitle="Используется сохранённый анализ нормативных публикаций." />
        <p className="muted">Проверка внутренних документов может вызвать тарифицируемый LLM. Предложения требуют решения сотрудника.</p>
        <div className="impact-list">{recheckCandidates.map(publication => <article className="impact-card recheck-card" key={publication.id}>
          <div className="fact-meta"><strong>{publication.title}</strong><StatusBadge value={publication.analysis_status || publication.processing_state} /></div>
          {recheckResults[publication.id]
            ? <p role="status">{recheckResults[publication.id]}</p>
            : <button type="button" className="secondary-button" disabled={recheckingPublicationId !== null} onClick={() => void prepareSavedAnalysis(publication)}>{recheckingPublicationId === publication.id ? 'Готовим предложения…' : 'Подготовить предложения'}</button>}
        </article>)}</div>
      </section>}
      <section className="panel"><SectionHeading title="Версии документа" subtitle="Скачивание доступно только для версий с DOCX-ссылкой от backend." />{document.versions?.length ? <div className="version-list">{document.versions.map(version => <VersionCard key={version.version_number} documentId={document.id} documentTitle={document.title} version={version} current={version.version_number === document.current_version} />)}</div> : <EmptyInline text="Backend не вернул версии документа." />}</section>
    </section>;
  }

  return <section className="page-section">
    <div className="intro-card"><div><span className="eyebrow">ВНУТРЕННИЕ ДОКУМЕНТЫ</span><h2>Документы клиники</h2><p>Список и версии загружаются из backend. Добавление нормативного акта в watchlist через API недоступно.</p></div><button className="secondary-button" onClick={() => void loadList()} disabled={loading}>{loading ? 'Загружаем…' : 'Обновить список'}</button></div>
    {error && <ErrorBanner message={error} onRetry={() => void loadList()} />}
    <div className="document-list-tabs" role="group" aria-label="Список документов">
      <button type="button" className={`secondary-button ${!showArchived ? 'selected-tab' : ''}`} aria-pressed={!showArchived} onClick={() => setShowArchived(false)}>Активные</button>
      <button type="button" className={`secondary-button ${showArchived ? 'selected-tab' : ''}`} aria-pressed={showArchived} onClick={() => setShowArchived(true)}>Архив</button>
    </div>
    {listActionNotice && <SuccessBanner message={listActionNotice} />}
    {listActionError && <ErrorBanner message={listActionError} />}
    <section className="panel upload-panel"><SectionHeading title="Загрузить исходный DOCX" subtitle="Backend принимает DOCX до 20 МБ." />
      <form onSubmit={upload} className="upload-form" encType="multipart/form-data">
        <label>Название документа<input name="title" required maxLength={1000} /></label>
        {renderActPicker('upload')}
        <label>Файл DOCX<input name="document" type="file" required accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" /></label>
        <button className="primary-button" type="submit" disabled={uploading}>{uploading ? 'Загружаем…' : 'Загрузить документ'}</button>
      </form>
      {notice && <SuccessBanner message={notice} />}
    </section>
    {loading ? <LoadingState label={showArchived ? 'Загружаем архив…' : 'Загружаем документы…'} /> : items.length === 0 ? <EmptyState title={showArchived ? 'Архив пуст' : 'Документы не найдены'} text={showArchived ? 'Документы, убранные из активного списка, появятся здесь.' : 'Загрузите DOCX или проверьте, что backend содержит документы.'} /> : <div className="record-list">{items.map(item => <article className="document-record-row" key={item.id}>
      <a className="record-card" href={`#/documents/${encodeURIComponent(item.id)}`}>
        <span className="record-icon document" aria-hidden="true">▤</span><span className="record-body"><span className="record-title">{item.title}</span><span className="record-meta">{showArchived ? 'В архиве' : 'Текущая версия'}{!showArchived && ` ${item.current_version ?? 'не указана'}`}</span><span className="record-summary">{item.regulatory_act_external_ids.length ? `Привязано нормативных актов: ${item.regulatory_act_external_ids.length}` : 'Нет привязанных нормативных актов'}</span></span><span className="arrow" aria-hidden="true">→</span>
      </a>
      {showArchived && <button type="button" className="secondary-button" disabled={restoringDocumentId !== null} onClick={() => void restoreFromArchive(item)}>{restoringDocumentId === item.id ? 'Восстанавливаем…' : 'Восстановить'}</button>}
    </article>)}</div>}
  </section>;
}

function Proposals({ id, revision, onDecision }: { id?: string; revision: number; onDecision: () => void }) {
  const [items, setItems] = useState<Proposal[]>([]);
  const [queueView, setQueueView] = useState<'pending' | 'history'>('pending');
  const [historyPage, setHistoryPage] = useState(0);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [note, setNote] = useState('');
  const [documentVersion, setDocumentVersion] = useState<number | null>(null);

  async function loadList() {
    setLoading(true); setError('');
    try { setItems(await api.listProposals()); }
    catch (reason) { setError(messageOf(reason)); }
    finally { setLoading(false); }
  }
  async function loadDetail() {
    if (!id) return;
    setLoading(true); setError('');
    try { setProposal(await api.getProposal(id)); }
    catch (reason) { setError(messageOf(reason)); }
    finally { setLoading(false); }
  }
  useEffect(() => { if (id) void loadDetail(); else void loadList(); }, [id, revision]);

  async function decide(action: 'accept' | 'reject') {
    if (!proposal || proposal.status !== 'pending') return;
    const expected = action === 'accept'
      ? 'Backend создаст новую версию документа. Предыдущая версия останется в истории.'
      : 'Предложение будет отклонено, документ не изменится.';
    if (!window.confirm(`${expected}\n\nПодтвердите решение сотрудника.`)) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const updated = await api.decideProposal(proposal.id, action, note);
      setProposal(updated);
      setNote('');
      setNotice(`Сохранено состояние backend: ${statusLabel(updated.status)}.`);
      onDecision();
      if (updated.document) {
        try {
          const updatedDocument = await api.getDocument(updated.document.id);
          setDocumentVersion(updatedDocument.current_version);
        } catch {
          setDocumentVersion(null);
        }
      }
      await loadList();
    } catch (reason) { setError(messageOf(reason)); }
    finally { setSaving(false); }
  }

  if (id) {
    if (loading && !proposal) return <LoadingState label="Загружаем предложение…" />;
    if (!proposal) return <><BackLink section="proposals" />{error ? <ErrorBanner message={error} onRetry={() => void loadDetail()} /> : <EmptyState title="Предложение не найдено" text="Backend не вернул карточку с этим идентификатором." />}</>;
    return <section className="page-section">
      <BackLink section="proposals" />
      {error && <ErrorBanner message={error} onRetry={() => void loadDetail()} />}
      {notice && <SuccessBanner message={notice} />}
      <div className="detail-title-row"><div><StatusBadge value={proposal.status} /><h2>{proposal.document?.title || 'Документ клиники'}</h2><p className="muted">{proposal.publication?.title || proposal.publication?.external_id || 'Источник не указан'}</p></div>{proposal.prepared_docx_available && <ProtectedDownloadButton label="Скачать подготовленный DOCX ↓" filename={safeDownloadName(proposal.document?.title || 'document', 'proposal')} onDownload={() => api.downloadProposalDocx(proposal.id)} />}</div>
      <section className="panel source-panel"><SectionHeading title="Исходная норма" subtitle="Цитата из нормативной публикации" /><QuoteList quotes={proposal.source_excerpt} fallbackUrl={proposal.publication?.source_url} /></section>
      <section className="panel inference-panel"><SectionHeading title="Предварительный вывод системы" subtitle="Это вспомогательная оценка для сотрудника, не юридическое заключение." /><p>{proposal.analysis_summary || 'Резюме анализа не предоставлено.'}</p>{proposal.analysis_change_basis && <p><strong>Основание в анализе:</strong> {proposal.analysis_change_basis}</p>}{proposal.known_limitations.length > 0 && <ul className="limitation-list">{proposal.known_limitations.map((item, index) => <li key={index}>{item}</li>)}</ul>}{proposal.document_impact && <ImpactCard impact={proposal.document_impact} />}</section>
      <div className="comparison-grid"><section className="panel"><SectionHeading title="Было" subtitle="Текущая редакция" /><pre className="comparison-text">{proposal.before_text || 'Backend не вернул исходный текст.'}</pre></section><section className="panel proposed-panel"><SectionHeading title="Предлагается" subtitle="Подготовленный вариант" /><pre className="comparison-text">{proposal.proposed_text || 'Backend не вернул предлагаемый текст.'}</pre></section></div>
      <section className="panel rationale-panel"><SectionHeading title="Основание предложения" /><p>{proposal.rationale || 'Backend не вернул основание.'}</p></section>
      {proposal.status === 'pending' ? <section className="decision-panel"><div><h2>Решение сотрудника</h2><p>Утверждение сохраняет новую версию. Отклонение сохраняет решение без изменения документа.</p><label htmlFor="decision-note">Примечание к решению <span className="muted">(необязательно)</span></label><textarea id="decision-note" value={note} onChange={event => setNote(event.target.value)} placeholder="Укажите причину или замечание" /></div><div className="decision-actions"><button className="secondary-button danger-outline" disabled={saving} onClick={() => void decide('reject')}>{saving ? 'Сохраняем…' : 'Вернуть / отклонить'}</button><button className="primary-button" disabled={saving || !proposal.prepared_docx_available} title={!proposal.prepared_docx_available ? 'В ответе backend нет подготовленного DOCX' : undefined} onClick={() => void decide('accept')}>{saving ? 'Сохраняем…' : 'Утвердить изменение'}</button>{!proposal.prepared_docx_available && <small>Утверждение недоступно: подготовленный DOCX отсутствует в ответе backend.</small>}</div></section> : <section role="status" className={`decision-state ${proposal.status}`}><strong>{proposal.status === 'accepted' ? 'Изменение принято' : proposal.status === 'withdrawn' ? statusLabel(proposal.status) : proposal.status === 'rejected' ? 'Предложение отклонено' : `Состояние предложения: ${statusLabel(proposal.status)}`}</strong><p>{proposal.status === 'accepted' ? 'Backend подтвердил создание новой версии документа.' : proposal.status === 'withdrawn' ? 'Документ помещён в архив. Запись предложения сохранена в истории решений; принять или отклонить его больше нельзя.' : proposal.status === 'rejected' ? 'Backend подтвердил отклонение; документ не должен был измениться.' : 'Это предложение больше не ожидает решения сотрудника.'}</p>{proposal.decision_note && <p>Примечание: {proposal.decision_note}</p>}{proposal.decided_at && <small>Решение сохранено: {formatDate(proposal.decided_at)}</small>}{documentVersion !== null && <p>Текущая версия документа после решения: {documentVersion}</p>}</section>}
    </section>;
  }

  const pending = items.filter(item => item.status === 'pending');
  const history = items.filter(item => item.status !== 'pending');
  const historyPageCount = Math.ceil(history.length / PROPOSAL_HISTORY_PAGE_SIZE);
  const visibleHistory = history.slice(historyPage * PROPOSAL_HISTORY_PAGE_SIZE, (historyPage + 1) * PROPOSAL_HISTORY_PAGE_SIZE);
  return <section className="page-section">
    <div className="intro-card"><div><span className="eyebrow">ТРЕБУЮТ РЕШЕНИЯ СОТРУДНИКА</span><h2>Подготовленные предложения</h2><p>Просмотрите источник, изменения документа и основание перед ручным решением.</p></div><div className="stat"><strong>{pending.length}</strong><span>ожидают проверки</span></div></div>
    <div className="proposal-queue-tabs" role="group" aria-label="Раздел предложений">
      <button type="button" className={`secondary-button ${queueView === 'pending' ? 'selected-tab' : ''}`} aria-pressed={queueView === 'pending'} onClick={() => setQueueView('pending')}>На рассмотрении <span>{pending.length}</span></button>
      <button type="button" className={`secondary-button ${queueView === 'history' ? 'selected-tab' : ''}`} aria-pressed={queueView === 'history'} onClick={() => { setQueueView('history'); setHistoryPage(0); }}>История решений <span>{history.length}</span></button>
    </div>
    {error && <ErrorBanner message={error} onRetry={() => void loadList()} />}
    {loading ? <LoadingState label="Загружаем предложения…" /> : items.length === 0 ? <EmptyState title="Предложений пока нет" text="Публикации и предложения не подставляются фиктивно. Запустите мониторинг или вручную подготовьте предложения из карточки публикации." /> : queueView === 'pending'
      ? pending.length > 0
        ? <><SectionHeading title="Ожидают проверки" /><div className="record-list">{pending.map((item, index) => <ProposalRecord key={item.id} proposal={item} index={index} />)}</div></>
        : <EmptyState title="Нет задач на проверку" text={`В истории решений ${history.length} ${history.length === 1 ? 'запись' : 'записей'}. Откройте вкладку «История решений», чтобы посмотреть их.`} />
      : history.length > 0
        ? <><SectionHeading title="История решений" subtitle="Принятые, отклонённые и снятые с рассмотрения предложения." /><div className="record-list">{visibleHistory.map((item, index) => <ProposalRecord key={item.id} proposal={item} index={historyPage * PROPOSAL_HISTORY_PAGE_SIZE + index} />)}</div>{historyPageCount > 1 && <nav className="history-pagination" aria-label="Страницы истории решений"><button type="button" className="secondary-button" disabled={historyPage === 0} onClick={() => setHistoryPage(page => page - 1)}>Назад</button><span>Страница {historyPage + 1} из {historyPageCount}</span><button type="button" className="secondary-button" disabled={historyPage + 1 >= historyPageCount} onClick={() => setHistoryPage(page => page + 1)}>Дальше</button></nav>}</>
        : <EmptyState title="История пока пуста" text="Решённые и снятые с рассмотрения предложения появятся здесь." />}
  </section>;
}

function ProposalRecord({ proposal, index }: { proposal: Proposal; index: number }) {
  return <a className="record-card" href={`#/proposals/${encodeURIComponent(proposal.id)}`}>
    <span className="record-number">{String(index + 1).padStart(2, '0')}</span><span className="record-body"><span className="record-tags"><StatusBadge value={proposal.status} /></span><span className="record-title">{proposal.document?.title || 'Документ клиники'}</span><span className="record-meta">{proposal.publication?.title || proposal.publication?.external_id || 'Источник не указан'}</span><span className="record-summary">{proposal.rationale || 'Основание отсутствует в ответе backend.'}</span></span><span className="arrow" aria-hidden="true">→</span>
  </a>;
}

function VersionCard({ documentId, documentTitle, version, current }: { documentId: string; documentTitle: string; version: DocumentVersion; current: boolean }) {
  return <article className="version-card">
    <div className="version-heading"><div><strong>Версия {version.version_number}</strong>{current && <span className="current-chip">ТЕКУЩАЯ</span>}<p className="muted">{formatDate(version.created_at)}{version.change_reason ? ` · ${version.change_reason}` : ''}</p></div>{version.docx_url ? <ProtectedDownloadButton label="Скачать DOCX ↓" filename={safeDownloadName(documentTitle, `version-${version.version_number}`)} onDownload={() => api.downloadDocumentVersion(documentId, version.version_number)} /> : <span className="muted">DOCX недоступен</span>}</div>
    {version.content && <details><summary>Посмотреть текст версии</summary><pre className="version-content">{version.content}</pre></details>}
  </article>;
}

function ProtectedDownloadButton({ label, filename, onDownload }: { label: string; filename: string; onDownload: () => Promise<Blob> }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    setDownloading(true); setError('');
    try {
      const file = await onDownload();
      const url = URL.createObjectURL(file);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.hidden = true;
      window.document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Не удалось скачать файл. Проверьте соединение и повторите.');
    } finally {
      setDownloading(false);
    }
  }

  return <div className="protected-download"><button type="button" className="download-link" disabled={downloading} onClick={() => void download()}>{downloading ? 'Скачиваем…' : label}</button>{error && <span className="download-error" role="alert">{error}</span>}</div>;
}

function safeDownloadName(title: string, suffix: string) {
  const safeTitle = title.normalize('NFKC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim().slice(0, 100) || 'document';
  return `${safeTitle}-${suffix}.docx`;
}

function QuoteList({ quotes, fallbackUrl }: { quotes: SourceQuote[]; fallbackUrl?: string | null }) {
  if (!quotes.length) return <EmptyInline text="Цитаты не предоставлены backend." />;
  return <div className="quote-list">{quotes.map((quote, index) => <blockquote key={index} className="quote-card">
    <p>«{quote.quote || 'Текст цитаты отсутствует'}»</p>
    <footer>{quote.page ? `Страница ${quote.page} · ` : ''}{(quote.publication_url || fallbackUrl) && <a href={quote.publication_url || fallbackUrl || undefined} target="_blank" rel="noreferrer">Открыть первоисточник ↗</a>}</footer>
  </blockquote>)}</div>;
}

function FactCard({ fact, context, fallbackUrl }: { fact: SourceFact; context: string; fallbackUrl?: string | null }) {
  return <article className="fact-card"><div className="fact-meta"><StatusBadge value={fact.kind || 'source_fact'} /><span>{context}</span></div><strong>{fact.fact || 'Формулировка факта не указана'}</strong>{fact.date && <span className="record-meta">Дата: {fact.date}</span>}{fact.quote && <blockquote>«{fact.quote}»</blockquote>}<small>{fact.page ? `Страница ${fact.page} · ` : ''}{(fact.publication_url || fallbackUrl) && <a href={fact.publication_url || fallbackUrl || undefined} target="_blank" rel="noreferrer">Источник ↗</a>}</small></article>;
}

function ImpactCard({ impact }: { impact: DocumentImpact }) {
  return <article className="impact-card"><div className="fact-meta"><strong>{impact.document_title || 'Документ клиники'}</strong>{impact.change_status && <StatusBadge value={impact.change_status} />}</div>{impact.impact_summary && <p>{impact.impact_summary}</p>}<div className="impact-status">Оценка: {statusLabel(impact.change_status || impact.impact_status)}{impact.needs_review ? ' · требует проверки человеком' : ''}</div></article>;
}

function ImpactReviewCard({ publicationId, impact, review, onSaved }: {
  publicationId: string;
  impact: DocumentImpact;
  review?: ImpactReviewRecord;
  onSaved: () => Promise<void>;
}) {
  const [decision, setDecision] = useState<ImpactReviewDecision['decision']>('no_issue_found');
  const [rationale, setRationale] = useState('');
  const [evidenceDescription, setEvidenceDescription] = useState('');
  const [evidenceLinks, setEvidenceLinks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requiresReview = impact.impact_status === 'needs_review' || impact.change_status === 'potentially_affected';
  const requirement = impact.verified_requirement_context;
  const requirementTitle = requirement && typeof requirement.title === 'string' ? requirement.title : '';
  const current = review?.current;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!review || !rationale.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api.saveImpactReview(publicationId, review.analysis_result_id, {
        decision,
        rationale: rationale.trim(),
        evidence_description: evidenceDescription.trim() || undefined,
        evidence_links: evidenceLinks.split('\n').map(link => link.trim()).filter(Boolean),
      });
      setRationale('');
      setEvidenceDescription('');
      setEvidenceLinks('');
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить решение.');
    } finally { setBusy(false); }
  }

  return <article className="impact-card">
    <div className="fact-meta"><strong>{impact.document_title || 'Документ клиники'}</strong><StatusBadge value={current?.decision || impact.change_status || impact.impact_status || 'needs_review'} /></div>
    {requirementTitle && <p><strong>Проверяемое требование:</strong> {requirementTitle}</p>}
    {impact.impact_summary && <p><strong>Почему система отметила документ:</strong> {impact.impact_summary}</p>}
    {impact.document_excerpt && <blockquote>Фрагмент документа: «{impact.document_excerpt}»</blockquote>}
    {impact.uncertainty_reason && <p className="legal-uncertainty"><strong>Нужно уточнить:</strong> {impact.uncertainty_reason}</p>}
    {impact.publication_url && <p><a href={impact.publication_url} target="_blank" rel="noreferrer">Нормативный источник ↗</a></p>}
    {impact.source_facts?.length ? <div>{impact.source_facts.slice(0, 3).map((fact, index) => <p key={index}><strong>Основание:</strong> {fact.fact || fact.quote || 'Факт источника'}{fact.page ? ` · стр. ${fact.page}` : ''}</p>)}</div> : null}
    {current && <div className="impact-review-history">
      <strong>Текущий вывод: {statusLabel(current.decision)}</strong>
      <p>{current.rationale}</p>
      <small>Проверяющий {current.reviewer_user_id} · {formatDate(current.decided_at)}</small>
      {current.evidence_description && <p>Проверенные материалы: {current.evidence_description}</p>}
      {current.evidence_links.map(link => <p key={link}><a href={link} target="_blank" rel="noreferrer">Материал ↗</a></p>)}
      {review && review.history.length > 1 && <details><summary>История решений ({review.history.length})</summary>{review.history.slice(0, -1).map(item => <p key={item.id}>{statusLabel(item.decision)} · {item.rationale} · {formatDate(item.decided_at)}</p>)}</details>}
    </div>}
    {!review && requiresReview && <p className="legal-uncertainty">Результат анализа версии не содержит идентификатора документа и версии; сохранить экспертное решение нельзя.</p>}
    {requiresReview && review && <form className="form-panel impact-review-form" onSubmit={event => void submit(event)}>
      <label>Результат проверки<select value={decision} onChange={event => setDecision(event.target.value as ImpactReviewDecision['decision'])}>
        <option value="no_issue_found">Несоответствие не подтверждено</option>
        <option value="document_change_required">Требуется изменение документа</option>
        <option value="process_change_required">Требуется изменение процесса</option>
        <option value="more_information_required">Нужно больше сведений</option>
      </select></label>
      <label>Обоснование<textarea required minLength={1} maxLength={10000} value={rationale} onChange={event => setRationale(event.target.value)} /></label>
      <label>Проверенные материалы<textarea maxLength={5000} value={evidenceDescription} onChange={event => setEvidenceDescription(event.target.value)} placeholder="Описание доказательств, если есть" /></label>
      <label>Ссылки на материалы<textarea value={evidenceLinks} onChange={event => setEvidenceLinks(event.target.value)} placeholder="По одной ссылке на строку" /></label>
      {decision === 'document_change_required' && <p className="legal-uncertainty">Это фиксирует необходимость правки. DOCX-кандидат не создаётся и не утверждается автоматически; используйте отдельное существующее согласование предложения.</p>}
      {decision === 'process_change_required' && <p className="legal-uncertainty">Это решение фиксирует необходимость изменения процесса и не отмечает вопрос как устранённый.</p>}
      {decision === 'more_information_required' && <p className="legal-uncertainty">Оставьте в обосновании перечень сведений, которые ещё нужно получить. Проверка останется в активной очереди.</p>}
      {error && <ErrorBanner message={error} />}
      <button className="primary-button" type="submit" disabled={busy || !rationale.trim()}>{busy ? 'Сохраняем…' : current ? 'Сохранить новое решение' : 'Сохранить решение'}</button>
    </form>}
  </article>;
}

function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return <div className="section-heading"><div className="section-mark" aria-hidden="true">•</div><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div></div>;
}

function StatusBadge({ value }: { value: string | null | undefined }) {
  return <span className={`status-badge ${statusTone(value)}`}>{statusLabel(value)}</span>;
}

function DataItem({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><span>{label}</span><strong>{value}</strong></div>;
}

function Disclaimer({ children }: { children: React.ReactNode }) {
  return <div className="disclaimer">{children}</div>;
}

function BackLink({ section }: { section: Section }) {
  return <a className="back-link" href={`#/${section}`}>← К списку</a>;
}

function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div role="alert" className="error-banner"><span>{message}</span>{onRetry && <button className="text-button" onClick={onRetry}>Повторить загрузку</button>}</div>;
}

function SuccessBanner({ message }: { message: string }) {
  return <div role="status" className="success-banner">✓ {message}</div>;
}

function LoadingState({ label }: { label: string }) {
  return <div className="state-card" role="status"><span className="spinner" aria-hidden="true" />{label}</div>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><span className="empty-icon" aria-hidden="true">○</span><h3>{title}</h3><p>{text}</p></div>;
}

function EmptyInline({ text }: { text: string }) {
  return <p className="empty-inline">{text}</p>;
}

function statusLabel(value: string | null | undefined): string {
  if (!value) return 'Не указано';
  const labels: Record<string, string> = {
    pending: 'Ожидает проверки', accepted: 'Принято', rejected: 'Отклонено',
    pending_review: 'Требует решения',
    no_issue_found: 'Несоответствие не подтверждено',
    document_change_required: 'Требуется изменение документа',
    process_change_required: 'Требуется изменение процесса',
    more_information_required: 'Нужно больше сведений',
    withdrawn: 'Снято с рассмотрения — документ в архиве',
    checked_no_changes: 'Проверено, без изменений', publications_found: 'Найдены публикации',
    incomplete_coverage: 'Неполный охват', failed: 'Ошибка', running: 'Выполняется', cancelled: 'Запуск отменён',
    source_reported_complete: 'Источник сообщил о полном охвате', incomplete: 'Неполный охват',
    not_reported: 'Охват не указан', unavailable: 'Недоступно',
    linked: 'Связано', needs_review: 'Требует проверки', unlinked: 'Связь не установлена',
    proposal_pending: 'Есть предложение на согласование', linked_to_changed_act: 'Связан с изменённым актом',
    text_layer: 'Текстовый слой PDF', ocr_completed: 'Распознано через OCR',
    analysis_not_run: 'Анализ не запускался', not_run: 'Не запускался', completed: 'Завершён', not_configured: 'Не настроен',
    requires_change: 'Требует изменения', potentially_affected: 'Возможно затронут', not_affected: 'Не затронут',
    affected: 'Затронут', unclear: 'Неясно', amendment: 'Изменение', repeal: 'Отмена',
    replacement: 'Замена', other: 'Другое', approved_regulation: 'Утверждённое положение',
    effective_date: 'Дата вступления в силу', repealed_provision: 'Отменённое положение',
    entry_into_force: 'Вступление в силу', valid_until: 'Срок действия', source_fact: 'Факт источника',
    failed_to_extract: 'Ошибка извлечения текста', extraction_failed: 'Ошибка извлечения текста',
    ocr_unavailable: 'OCR недоступен',
  };
  return labels[value] || value;
}

function statusTone(value: string | null | undefined): string {
  if (value === 'pending' || value === 'pending_review' || value === 'needs_review' || value === 'proposal_pending' || value === 'incomplete_coverage' || value === 'incomplete' || value === 'potentially_affected' || value === 'cancelled') return 'caution';
  if (value === 'accepted' || value === 'completed' || value === 'checked_no_changes' || value === 'source_reported_complete' || value === 'linked' || value === 'requires_change') return 'positive';
  if (value === 'rejected' || value === 'withdrawn' || value === 'failed' || value === 'unavailable' || value === 'not_affected') return 'neutral';
  return 'neutral';
}

function coverageLabel(state: string) {
  return statusLabel(state);
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ru-RU');
}

function messageOf(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Не удалось выполнить запрос к backend.';
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
