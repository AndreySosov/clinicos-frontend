import React, { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  api,
  ApiError,
  setAccessToken,
  subscribeToUnauthorized,
  type ClinicDocument,
  type DocumentImpact,
  type DocumentVersion,
  type Publication,
  type Proposal,
  type RegulatoryActOption,
  type SourceCheckResult,
  type SourceFact,
  type SourceQuote,
} from './api';
import { createDocumentUploadFormData, filterRegulatoryActs, validateDocumentUpload } from './documentUpload';
import { readRoute, routeHash, type Route, type Section } from './routes';
import './style.css';

const sections: { id: Section; label: string; icon: string }[] = [
  { id: 'monitoring', label: 'Мониторинг', icon: '◷' },
  { id: 'publications', label: 'Публикации', icon: '§' },
  { id: 'documents', label: 'Документы клиники', icon: '▤' },
  { id: 'proposals', label: 'Проверить документы', icon: '✓' },
];
const MAX_ACT_RESULTS = 40;
const PROPOSAL_HISTORY_PAGE_SIZE = 20;

function navigate(section: Section, id?: string) {
  location.hash = routeHash(section, id);
}

function App() {
  const [route, setRoute] = useState(() => readRoute(location.hash));
  const [identity, setIdentity] = useState<{ email: string; organization: string } | null>(null);
  const [publicationRevision, setPublicationRevision] = useState(0);
  const [proposalRevision, setProposalRevision] = useState(0);
  const [documentRevision, setDocumentRevision] = useState(0);

  useEffect(() => {
    const updateRoute = () => setRoute(readRoute(location.hash));
    addEventListener('hashchange', updateRoute);
    return () => removeEventListener('hashchange', updateRoute);
  }, []);

  useEffect(() => subscribeToUnauthorized(() => setIdentity(null)), []);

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
    }
  }

  const title = useMemo(() => {
    if (route.id) {
      if (route.section === 'publications') return 'Карточка публикации';
      if (route.section === 'documents') return 'Карточка документа';
      if (route.section === 'proposals') return 'Проверка предложения';
    }
    return sections.find(item => item.id === route.section)?.label ?? 'Проверка предложений';
  }, [route]);

  if (!identity) return <LoginScreen onLogin={signIn} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#/monitoring" aria-label="ClinicOS — на главную">clinic<span>OS</span></a>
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

        {route.section === 'monitoring' && (
          <Monitoring onChecked={() => setPublicationRevision(value => value + 1)} />
        )}
        {route.section === 'publications' && (
          <Publications key={route.id ?? 'list'} id={route.id} revision={publicationRevision} onChanged={() => {
            setPublicationRevision(value => value + 1);
            setProposalRevision(value => value + 1);
          }} />
        )}
        {route.section === 'documents' && (
          <Documents key={route.id ?? 'list'} id={route.id} revision={documentRevision} onUploaded={() => setDocumentRevision(value => value + 1)} />
        )}
        {route.section === 'proposals' && (
          <Proposals key={route.id ?? 'list'} id={route.id} revision={proposalRevision} onDecision={() => {
            setProposalRevision(value => value + 1);
            setDocumentRevision(value => value + 1);
          }} />
        )}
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

function Monitoring({ onChecked }: { onChecked: () => void }) {
  const [fromDate, setFromDate] = useState('');
  const [throughDate, setThroughDate] = useState('');
  const [result, setResult] = useState<SourceCheckResult | null>(null);
  const [publicationCount, setPublicationCount] = useState<number | null>(null);
  const [publicationRefreshError, setPublicationRefreshError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (fromDate > throughDate) {
      setError('Дата начала периода должна быть раньше даты окончания.');
      return;
    }
    if (!window.confirm('Проверка обращается к официальному источнику и может запустить обработку публикаций через LLM. Использование LLM может тарифицироваться. Запустить проверку?')) return;
    setBusy(true);
    setError('');
    setPublicationRefreshError('');
    setPublicationCount(null);
    try {
      const checked = await api.sourceCheck(fromDate, throughDate);
      setResult(checked);
      onChecked();
      try {
        const publications = await api.listPublications();
        setPublicationCount(publications.length);
      } catch (reason) {
        setPublicationCount(null);
        setPublicationRefreshError(`Проверка завершилась, но список публикаций не обновлён: ${messageOf(reason)}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-section">
      <div className="intro-card">
        <div>
          <span className="eyebrow">НОВЫЙ ЗАПУСК ТОЛЬКО ПО КОМАНДЕ</span>
          <h2>Проверка официального источника</h2>
          <p>Проверка не запускается при открытии раздела. Укажите даты периода и запустите её вручную.</p>
        </div>
      </div>
      <div className="warning-callout" role="note">
        <strong>Перед запуском</strong>
        <p>Запрос обращается к официальному порталу. Обработка найденных публикаций может вызвать LLM, и такой вызов может тарифицироваться. Проверка использует настроенный на backend список отслеживаемых актов; API управления watchlist в этой версии нет. Результат автоматического анализа — подсказка для проверки, а не юридическое заключение.</p>
      </div>
      <form className="panel form-panel" onSubmit={submit}>
        <div className="form-grid">
          <label>Дата начала<input type="date" required value={fromDate} onChange={event => setFromDate(event.target.value)} /></label>
          <label>Дата окончания<input type="date" required value={throughDate} onChange={event => setThroughDate(event.target.value)} /></label>
        </div>
        {error && <ErrorBanner message={error} />}
        <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Выполняется проверка…' : 'Запустить проверку'}</button>
      </form>
      {result && <section className="panel result-panel" aria-live="polite">
        <div className="result-heading">
          <div><span className="eyebrow">ОТВЕТ BACKEND</span><h2>{checkStatusLabel(result.status)}</h2></div>
          <StatusBadge value={result.status} />
        </div>
        <dl className="data-grid">
          <DataItem label="Публикаций найдено" value={String(result.publication_count)} />
          <DataItem label="Охват" value={coverageLabel(result.coverage_state)} />
          <DataItem label="Период с" value={result.coverage_start || 'Не указан'} />
          <DataItem label="Охват по" value={result.coverage_through || 'Не подтверждён'} />
        </dl>
        {result.coverage_message && <div className={`inline-note ${result.coverage_state === 'incomplete' ? 'warning' : ''}`}><strong>Информация об охвате:</strong> {result.coverage_message}</div>}
        {result.error_message && <ErrorBanner message={`Ошибка проверки: ${result.error_message}`} />}
        {publicationRefreshError && <ErrorBanner message={publicationRefreshError} />}
        {publicationCount !== null && <p className="muted">Текущих публикаций в списке: {publicationCount}. <a href="#/publications">Открыть публикации</a></p>}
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

function Documents({ id, revision, onUploaded }: { id?: string; revision: number; onUploaded: () => void }) {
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
            publication.analysis_status !== null
            && publication.analysis?.affected_act_external_id
            && newlyLinkedIds.includes(publication.analysis.affected_act_external_id),
          );
          setRecheckCandidates(alreadyProcessed);
          if (alreadyProcessed.length > 0) {
            setActLinkNotice(`Связи сохранены. Найдены ранее обработанные публикации: ${alreadyProcessed.length}. Выберите, какие перепроверить.`);
          } else {
            setActLinkNotice('Связи сохранены. Ранее обработанные публикации по добавленным актам не найдены.');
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

  async function recheckPublication(publication: Publication) {
    if (!window.confirm(`Повторно обработать публикацию «${publication.title}»? Это действие может вызвать тарифицируемый LLM и после анализа подготовить предложение.`)) return;
    setRecheckingPublicationId(publication.id); setActLinkError('');
    try {
      const updated = await api.retryPublication(publication.id);
      setRecheckCandidates(current => current.map(item => item.id === updated.id ? updated : item));
      setRecheckResults(current => ({ ...current, [updated.id]: `Обработка завершена. Состояние backend: ${statusLabel(updated.processing_state)}.` }));
    } catch (reason) {
      setActLinkError(`Не удалось перепроверить публикацию «${publication.title}»: ${messageOf(reason)}`);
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
        <SectionHeading title="Ранее обработанные публикации" subtitle="Связь документа не запускает повторный анализ автоматически." />
        <p className="muted">Выберите публикации, которые нужно перепроверить с учётом новой связи. Повторный запуск может вызвать тарифицируемый LLM; backend также может подготовить предложения.</p>
        <div className="impact-list">{recheckCandidates.map(publication => <article className="impact-card recheck-card" key={publication.id}>
          <div className="fact-meta"><strong>{publication.title}</strong><StatusBadge value={publication.analysis_status || publication.processing_state} /></div>
          {recheckResults[publication.id]
            ? <p role="status">{recheckResults[publication.id]}</p>
            : <button type="button" className="secondary-button" disabled={recheckingPublicationId !== null} onClick={() => void recheckPublication(publication)}>{recheckingPublicationId === publication.id ? 'Перепроверяем…' : 'Перепроверить публикацию'}</button>}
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
    withdrawn: 'Снято с рассмотрения — документ в архиве',
    checked_no_changes: 'Проверено, без изменений', publications_found: 'Найдены публикации',
    incomplete_coverage: 'Неполный охват', failed: 'Ошибка', running: 'Выполняется',
    source_reported_complete: 'Источник сообщил о полном охвате', incomplete: 'Неполный охват',
    not_reported: 'Охват не указан', unavailable: 'Недоступно',
    linked: 'Связано', needs_review: 'Требует проверки', unlinked: 'Связь не установлена',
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
  if (value === 'pending' || value === 'needs_review' || value === 'incomplete_coverage' || value === 'incomplete' || value === 'potentially_affected') return 'caution';
  if (value === 'accepted' || value === 'completed' || value === 'checked_no_changes' || value === 'source_reported_complete' || value === 'linked' || value === 'requires_change') return 'positive';
  if (value === 'rejected' || value === 'withdrawn' || value === 'failed' || value === 'unavailable' || value === 'not_affected') return 'neutral';
  return 'neutral';
}

function checkStatusLabel(status: string) {
  const labels: Record<string, string> = {
    running: 'Проверка выполняется',
    checked_no_changes: 'Проверка завершена, изменений не найдено',
    publications_found: 'Публикации найдены',
    incomplete_coverage: 'Проверка завершена с неполным охватом',
    failed: 'Проверка завершилась ошибкой',
  };
  return labels[status] || `Результат: ${statusLabel(status)}`;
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
