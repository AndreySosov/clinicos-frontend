import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  ApiError,
  type LegalActDetail,
  type LegalActDocument,
  type LegalActListFilters,
  type LegalActListResponse,
  type LegalActRelation,
  type LegalActSummary,
  type LegalActsSummary,
  type LegalActVersion,
  type Publication,
} from './api';
import { routeHash } from './routes';

const PAGE_SIZE = 25;
type Currentness = NonNullable<LegalActListFilters['currentness']>;
type Tab = 'overview' | 'versions' | 'relations' | 'publications' | 'documents';

const tabs: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Общие сведения' },
  { id: 'versions', label: 'Редакции и текст' },
  { id: 'relations', label: 'Связи актов' },
  { id: 'publications', label: 'Публикации' },
  { id: 'documents', label: 'Документы клиники' },
];

export function LegalActs({ id }: { id?: string }) {
  return id ? <LegalActCard key={id} id={id} /> : <LegalActCatalog />;
}

function LegalActCatalog() {
  const [summary, setSummary] = useState<LegalActsSummary | null>(null);
  const [result, setResult] = useState<LegalActListResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingList, setLoadingList] = useState(true);
  const [summaryError, setSummaryError] = useState('');
  const [listError, setListError] = useState('');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [category, setCategory] = useState('');
  const [actType, setActType] = useState('');
  const [legalStatus, setLegalStatus] = useState('');
  const [hasFullText, setHasFullText] = useState('');
  const [currentness, setCurrentness] = useState<Currentness | ''>('');
  const [linked, setLinked] = useState('');
  const [offset, setOffset] = useState(0);
  const [listRetry, setListRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadingSummary(true);
    setSummaryError('');
    void api.getLegalActsSummary().then(value => {
      if (!cancelled) setSummary(value);
    }).catch(reason => {
      if (!cancelled) setSummaryError(legalError(reason));
    }).finally(() => {
      if (!cancelled) setLoadingSummary(false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const filters: LegalActListFilters = {
      limit: PAGE_SIZE,
      offset,
      q: appliedQuery || undefined,
      category: category || undefined,
      act_type: actType || undefined,
      legal_status: legalStatus || undefined,
      has_full_text: hasFullText === '' ? undefined : hasFullText === 'true',
      currentness: currentness || undefined,
      linked_to_clinic: linked === '' ? undefined : linked === 'true',
    };
    setLoadingList(true);
    setListError('');
    void api.listLegalActs(filters).then(value => {
      if (!cancelled) setResult(value);
    }).catch(reason => {
      if (!cancelled) setListError(legalError(reason));
    }).finally(() => {
      if (!cancelled) setLoadingList(false);
    });
    return () => { cancelled = true; };
  }, [appliedQuery, category, actType, legalStatus, hasFullText, currentness, linked, offset, listRetry]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setOffset(0);
    setAppliedQuery(query.trim());
  }

  function resetFilters() {
    setQuery(''); setAppliedQuery(''); setCategory(''); setActType(''); setLegalStatus('');
    setHasFullText(''); setCurrentness(''); setLinked(''); setOffset(0);
  }

  const totalPages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1;
  const currentPage = result ? Math.floor(result.offset / PAGE_SIZE) + 1 : 1;

  return <section className="page-section legal-acts-page">
    {summaryError && <ErrorBanner message={summaryError} onRetry={() => {
      setLoadingSummary(true); setSummaryError('');
      void api.getLegalActsSummary().then(setSummary).catch(reason => setSummaryError(legalError(reason))).finally(() => setLoadingSummary(false));
    }} />}
    <section className="panel legal-catalog-summary">
      <SectionHeading title="Сводка нормативной базы" subtitle="Сведения о каталоге, текстах актов и проверке их актуальности." />
      {loadingSummary ? <LoadingState label="Загружаем сводку…" /> : summary ? <>
        <div className="legal-summary-grid">
          <SummaryMetric label="Актов в каталоге" value={summary.total_acts} />
          <SummaryMetric label="Полный текст доступен" value={summary.acts_with_full_text} />
          <SummaryMetric label="Актуальность подтверждена" value={summary.acts_with_confirmed_currentness} />
          <SummaryMetric label="Нет полного текста или нужна проверка" value={summary.acts_missing_text_or_needing_review} />
        </div>
        <p className="legal-last-check">Последняя успешная проверка источника: {summary.last_successful_source_check_at ? formatDate(summary.last_successful_source_check_at) : 'в ответе не указана'}</p>
      </> : !summaryError && <EmptyInline text="Сводка нормативной базы пока недоступна." />}
    </section>

    <section className="panel legal-catalog-panel">
      <SectionHeading title="Каталог актов" subtitle="Ищите акт по названию, номеру, ведомству или тексту." />
      <form className="legal-filter-form" onSubmit={applyFilters}>
        <label className="legal-search">Поиск по нормативной базе<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Название, номер, орган или текст" maxLength={200} /></label>
        <label>Категория<select value={category} onChange={event => { setCategory(event.target.value); setOffset(0); }}><option value="">Все категории</option>{(summary?.categories ?? []).map(value => <option key={value} value={value}>{legalActCategoryLabel(value)}</option>)}</select></label>
        <label>Вид акта<select value={actType} onChange={event => { setActType(event.target.value); setOffset(0); }}><option value="">Все виды</option>{(summary?.act_types ?? []).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>Правовой статус<select value={legalStatus} onChange={event => { setLegalStatus(event.target.value); setOffset(0); }}><option value="">Все статусы</option>{(summary?.legal_statuses ?? []).map(value => <option key={value} value={value}>{legalActStatusLabel(value)}</option>)}</select></label>
        <label>Актуальность<select value={currentness} onChange={event => { setCurrentness(event.target.value as Currentness | ''); setOffset(0); }}><option value="">Любая</option><option value="confirmed">Подтверждена</option><option value="needs_review">Нужна проверка</option><option value="historical">Исторический</option><option value="future">Будущий</option><option value="unknown">Не установлена</option></select></label>
        <label>Текст акта<select value={hasFullText} onChange={event => { setHasFullText(event.target.value); setOffset(0); }}><option value="">Любое состояние</option><option value="true">Полный текст</option><option value="false">Нет полного текста</option></select></label>
        <label>Связь с документами клиники<select value={linked} onChange={event => { setLinked(event.target.value); setOffset(0); }}><option value="">Все акты</option><option value="true">Есть связанные документы</option><option value="false">Нет связанных документов</option></select></label>
        <div className="legal-filter-actions"><button className="primary-button" type="submit">Найти</button><button className="secondary-button" type="button" onClick={resetFilters}>Сбросить фильтры</button></div>
      </form>
      {listError && <ErrorBanner message={listError} onRetry={() => setListRetry(value => value + 1)} />}
      <div className="legal-list-heading" aria-live="polite">{loadingList ? 'Загружаем каталог…' : `${result?.total ?? 0} актов`}</div>
      {loadingList ? <LoadingState label="Загружаем нормативные акты…" /> : result?.items.length ? <>
        <div className="legal-act-list">{result.items.map(act => <LegalActRecord key={act.id} act={act} />)}</div>
        {result.total > PAGE_SIZE && <nav className="legal-pagination" aria-label="Страницы каталога"><button className="secondary-button" type="button" disabled={currentPage <= 1} onClick={() => setOffset(value => Math.max(0, value - PAGE_SIZE))}>Назад</button><span>Страница {currentPage} из {totalPages}</span><button className="secondary-button" type="button" disabled={currentPage >= totalPages} onClick={() => setOffset(value => value + PAGE_SIZE)}>Дальше</button></nav>}
      </> : !listError && <EmptyState title="Ничего не найдено" text="Измените запрос или снимите часть фильтров. Система не подставляет демонстрационные акты." />}
    </section>
  </section>;
}

function LegalActRecord({ act }: { act: LegalActSummary }) {
  return <a className="legal-act-record" href={routeHash('legal-acts', act.id)}>
    <div className="legal-act-record-main"><span className="record-tags"><StatusBadge value={act.currentness_status} /><StatusBadge value={act.text_state} /></span><strong>{act.title}</strong><span className="legal-act-meta">{[act.act_type, act.number, act.adopted_on ? formatDate(act.adopted_on) : null].filter(Boolean).join(' · ') || act.external_id}</span><span className="legal-act-meta">Связанные документы клиники: {act.related_documents_count} · редакций: {act.available_versions_count}</span></div>
    <span className="arrow" aria-hidden="true">→</span>
  </a>;
}

function LegalActCard({ id }: { id: string }) {
  const [act, setAct] = useState<LegalActDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [tabLoading, setTabLoading] = useState(false);
  const [tabError, setTabError] = useState('');
  const [versions, setVersions] = useState<LegalActVersion[] | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<LegalActVersion | null>(null);
  const [pendingVersionId, setPendingVersionId] = useState('');
  const [relations, setRelations] = useState<LegalActRelation[] | null>(null);
  const [publications, setPublications] = useState<Publication[] | null>(null);
  const [documents, setDocuments] = useState<LegalActDocument[] | null>(null);

  async function loadAct() {
    setLoading(true); setError('');
    try { setAct(await api.getLegalAct(id)); }
    catch (reason) { setError(legalError(reason)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadAct(); }, [id]);

  async function selectTab(next: Tab) {
    setTab(next); setTabError('');
    if (next === 'overview') return;
    if ((next === 'versions' && versions) || (next === 'relations' && relations) || (next === 'publications' && publications) || (next === 'documents' && documents)) return;
    setTabLoading(true);
    try {
      if (next === 'versions') setVersions(await api.listLegalActVersions(id));
      if (next === 'relations') setRelations(await api.listLegalActRelations(id));
      if (next === 'publications') setPublications(await api.listLegalActPublications(id));
      if (next === 'documents') setDocuments(await api.listLegalActDocuments(id));
    } catch (reason) { setTabError(legalError(reason)); }
    finally { setTabLoading(false); }
  }

  async function openVersion(versionId: string) {
    setPendingVersionId(versionId);
    setTabLoading(true); setTabError(''); setSelectedVersion(null);
    try { setSelectedVersion(await api.getLegalActVersion(id, versionId)); }
    catch (reason) { setTabError(legalError(reason)); }
    finally { setTabLoading(false); }
  }

  if (loading) return <section className="page-section"><LoadingState label="Загружаем карточку нормативного акта…" /></section>;
  if (!act) return <section className="page-section"><BackLink />{error ? <ErrorBanner message={error} onRetry={() => void loadAct()} /> : <EmptyState title="Акт не найден" text="Не удалось открыть карточку акта. Вернитесь к каталогу и попробуйте ещё раз." />}</section>;

  return <section className="page-section legal-act-detail">
    <BackLink />
    {error && <ErrorBanner message={error} onRetry={() => void loadAct()} />}
    <section className="panel legal-act-detail-heading">
      <div><span className="record-tags"><StatusBadge value={act.currentness_status} /><StatusBadge value={act.legal_status} /></span><h2>{act.title}</h2><p className="muted">{[act.act_type, act.number, act.adopted_on ? formatDate(act.adopted_on) : null, act.issuing_authority].filter(Boolean).join(' · ') || 'Реквизиты не предоставлены'}</p></div>
      {act.official_source_url && <a className="secondary-button legal-source-link" href={act.official_source_url} target="_blank" rel="noreferrer">Официальный источник ↗</a>}
    </section>
    <nav className="legal-tabs" role="tablist" aria-label="Разделы карточки нормативного акта">
      {tabs.map(item => <button key={item.id} id={`legal-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls="legal-tab-panel" className={`secondary-button ${tab === item.id ? 'selected-tab' : ''}`} onClick={() => void selectTab(item.id)}>{item.label}</button>)}
    </nav>
    <section className="panel legal-tab-panel" id="legal-tab-panel" role="tabpanel" aria-labelledby={`legal-tab-${tab}`}>
      {tabLoading && <LoadingState label="Загружаем раздел…" />}
      {tabError && <ErrorBanner message={tabError} onRetry={() => tab === 'versions' && pendingVersionId && !selectedVersion ? void openVersion(pendingVersionId) : void selectTab(tab)} />}
      {!tabLoading && !tabError && tab === 'overview' && <LegalActOverview act={act} />}
      {!tabLoading && !tabError && tab === 'versions' && versions && <LegalActVersions act={act} versions={versions} selectedVersion={selectedVersion} onOpen={openVersion} />}
      {!tabLoading && !tabError && tab === 'relations' && relations && <LegalActRelations items={relations} />}
      {!tabLoading && !tabError && tab === 'publications' && publications && <LegalActPublications items={publications} />}
      {!tabLoading && !tabError && tab === 'documents' && documents && <LegalActDocuments items={documents} />}
    </section>
  </section>;
}

function LegalActOverview({ act }: { act: LegalActDetail }) {
  return <>
    <SectionHeading title="Сведения об акте" subtitle="Реквизиты, статус и категории акта." />
    <dl className="legal-detail-grid">
      <DetailItem label="Идентификатор источника" value={act.external_id} />
      <DetailItem label="Вид акта" value={act.act_type} />
      <DetailItem label="Номер" value={act.number} />
      <DetailItem label="Принят" value={act.adopted_on} />
      <DetailItem label="Орган, издавший акт" value={act.issuing_authority} />
      <DetailItem label="Юрисдикция" value={act.jurisdiction} />
      <DetailItem label="Категории" value={act.categories.length ? act.categories.map(legalActCategoryLabel).join(', ') : null} />
      <DetailItem label="Статьи и пункты" value={act.article_refs.length ? act.article_refs.join(', ') : null} />
      <DetailItem label="Проверка актуальности" value={act.verification_status} status />
      <DetailItem label="Полнота текста" value={act.text_state} status />
      <DetailItem label="Последняя доступная редакция" value={act.latest_available_revision_date} />
      <DetailItem label="Редакций в каталоге" value={String(act.available_versions_count)} />
      <DetailItem label="Связанные документы клиники" value={String(act.related_documents_count)} />
      <DetailItem label="Дата последней проверки акта" value={act.last_checked_at} />
    </dl>
    <div className="legal-monitoring-note"><strong>Автоматический мониторинг</strong><p>{act.monitoring.explanation}</p><p>Публикаций, связанных с актом: {act.monitoring.related_publications_count}. Связь с документами клиники: {act.monitoring.linked_to_clinic ? 'есть' : 'не указана'}.</p></div>
  </>;
}

function LegalActVersions({ act, versions, selectedVersion, onOpen }: { act: LegalActDetail; versions: LegalActVersion[]; selectedVersion: LegalActVersion | null; onOpen: (versionId: string) => Promise<void> }) {
  if (!versions.length) return <EmptyState title="Редакций нет" text="Сохранённых редакций этого акта пока нет." />;
  return <div className="legal-version-layout">
    <div className="legal-version-list">{versions.map((version, index) => <article className="legal-version-card" key={version.id}>
      <div className="record-tags"><strong>{version.valid_from ? `Редакция с ${formatDate(version.valid_from)}` : `Редакция ${versions.length - index}`}</strong><StatusBadge value={version.completeness_status} /><StatusBadge value={version.verification_status} /></div>
      <p className="legal-act-meta">Получена: {formatDate(version.retrieved_at)}{version.valid_through ? ` · действует по ${formatDate(version.valid_through)}` : ''}</p>
      <div className="legal-version-actions"><button type="button" className="secondary-button" disabled={!version.has_text} title={!version.has_text ? 'Текст этой редакции недоступен' : undefined} onClick={() => void onOpen(version.id)}>Открыть текст</button>{version.has_original ? <LegalOriginalDownload act={act} version={version} /> : <span className="muted">Оригинал недоступен</span>}{version.source_url && <a href={version.source_url} target="_blank" rel="noreferrer">Источник редакции ↗</a>}</div>
    </article>)}</div>
    {selectedVersion && <section className="legal-text-view" aria-live="polite"><div className="legal-text-heading"><div><h3>Текст редакции</h3><p className="muted">{selectedVersion.valid_from ? `Редакция от ${formatDate(selectedVersion.valid_from)}` : `Получена ${formatDate(selectedVersion.retrieved_at)}`}</p></div><StatusBadge value={selectedVersion.completeness_status} /></div>{selectedVersion.text ? <pre className="legal-text-content">{selectedVersion.text}</pre> : <EmptyInline text="Текст этой редакции недоступен." />}</section>}
  </div>;
}

function LegalOriginalDownload({ act, version }: { act: LegalActDetail; version: LegalActVersion }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setBusy(true); setError('');
    try {
      const blob = await api.downloadLegalActOriginal(act.id, version.id);
      const extension = fileExtension(blob.type);
      const base = safeFilePart(act.title);
      const date = safeFilePart(version.valid_from || version.retrieved_at.slice(0, 10));
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = `${base}-${date}-original${extension}`;
      anchor.hidden = true;
      window.document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (reason) { setError(legalError(reason)); }
    finally { setBusy(false); }
  }
  return <div className="legal-original-download"><button type="button" className="download-link" disabled={busy} onClick={() => void download()}>{busy ? 'Скачиваем…' : 'Скачать оригинал ↓'}</button>{error && <span role="alert">{error}</span>}</div>;
}

function LegalActRelations({ items }: { items: LegalActRelation[] }) {
  if (!items.length) return <EmptyState title="Связей с другими актами нет" text="Связи с другими актами пока не указаны." />;
  return <div className="legal-related-list">{items.map(item => <article className="legal-related-card" key={item.id}><div><div className="record-tags"><StatusBadge value={item.direction} /><StatusBadge value={item.relation_type} /></div><h3><a href={routeHash('legal-acts', item.related_act.id)}>{item.related_act.title}</a></h3><p className="legal-act-meta">{[item.related_act.act_type, item.related_act.number, item.related_act.external_id].filter(Boolean).join(' · ')}</p><p className="legal-act-meta">Связь подтверждена: {formatDate(item.verified_at)}</p></div>{item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer">Основание связи ↗</a>}</article>)}</div>;
}

function LegalActPublications({ items }: { items: Publication[] }) {
  if (!items.length) return <EmptyState title="Связанных публикаций нет" text="Для этого акта пока нет связанных публикаций." />;
  return <div className="legal-related-list">{items.map(item => <article className="legal-related-card" key={item.id}><div><div className="record-tags"><StatusBadge value={item.processing_state} /><StatusBadge value={item.link_state} /></div><h3>{item.title}</h3><p className="legal-act-meta">Опубликовано: {item.published_on ? formatDate(item.published_on) : 'не указано'} · вступление в силу: {item.effective_on ? formatDate(item.effective_on) : 'не указано'}</p>{item.analysis?.summary && <p>{item.analysis.summary}</p>}{item.analysis?.source_quotes?.map((quote, index) => <blockquote className="legal-publication-quote" key={index}>{quote.quote ? `«${quote.quote}»` : 'Цитата не указана'}{quote.page ? ` · стр. ${quote.page}` : ''}</blockquote>)}</div>{item.source_url && <a href={item.source_url} target="_blank" rel="noreferrer">Первоисточник ↗</a>}</article>)}</div>;
}

function LegalActDocuments({ items }: { items: LegalActDocument[] }) {
  if (!items.length) return <EmptyState title="Связанных документов клиники нет" text="С этим актом пока не связаны документы клиники." />;
  return <div className="legal-related-list">{items.map((item, index) => <article className="legal-related-card" key={item.link.id || `${item.document.id}-${index}`}><div><div className="record-tags"><StatusBadge value={item.link.status} /><StatusBadge value={item.link.method} /></div><h3><a href={routeHash('documents', item.document.id)}>{item.document.title}</a></h3><p className="legal-act-meta">{item.document.document_kind}{item.version ? ` · версия ${item.version.number} · ${formatDate(item.version.created_at)}` : ''}</p>{item.link.article_refs.length > 0 && <p><strong>Указанные положения:</strong> {item.link.article_refs.join(', ')}</p>}{item.link.reference_text && <p><strong>Ссылка в документе:</strong> {item.link.reference_text}</p>}{item.link.document_excerpt && <blockquote className="legal-publication-quote">{item.link.document_excerpt}</blockquote>}{item.link.legal_basis && <p><strong>Основание связи:</strong> {item.link.legal_basis}</p>}{item.link.explanation && <p>{legalActExplanationLabel(item.link.explanation)}</p>}{item.link.uncertainty && <p className="legal-uncertainty">Ограничение: {item.link.uncertainty}</p>}{item.last_impact && <div className="legal-impact"><strong>Последняя оценка влияния:</strong> <StatusBadge value={item.last_impact.change_status || item.last_impact.impact_status} />{item.last_impact.impact_summary && <p>{item.last_impact.impact_summary}</p>}{item.last_impact.needs_review && <p>Оценка требует проверки человеком.</p>}</div>}</div></article>)}</div>;
}

function SummaryMetric({ label, value }: { label: string; value: number }) {
  return <div className="legal-summary-metric"><span>{label}</span><strong>{value}</strong></div>;
}

function DetailItem({ label, value, status = false }: { label: string; value: string | null | undefined; status?: boolean }) {
  return <div className="legal-detail-item"><dt>{label}</dt><dd>{value ? status ? <StatusBadge value={value} /> : value : 'Не указано'}</dd></div>;
}

function StatusBadge({ value }: { value: string | null | undefined }) {
  const label = legalActStatusLabel(value);
  const tone = ['confirmed', 'verified_current', 'currentness_confirmed', 'full', 'in_force', 'linked'].includes(value || '') ? 'positive' : ['needs_review', 'unknown', 'future', 'partial', 'potentially_affected'].includes(value || '') ? 'caution' : 'neutral';
  return <span className={`status-badge ${tone}`}>{label}</span>;
}

const categoryLabels: Record<string, string> = {
  advertising_and_consumer_protection: 'Реклама и защита прав потребителей',
  business_general: 'Общие требования к деятельности клиники',
  cosmetology: 'Косметология',
  consumer_protection: 'Защита прав потребителей',
  employment: 'Трудовые отношения',
  fire_safety: 'Пожарная безопасность',
  medical_documents: 'Медицинская документация',
  medical_equipment_and_drugs: 'Лекарства и медицинские изделия',
  medical_general: 'Медицинская деятельность',
  personal_data: 'Персональные данные',
  sanitary: 'Санитарные требования',
};

export function legalActCategoryLabel(value: string) {
  return categoryLabels[value] ?? 'Другие требования';
}

export function legalActExplanationLabel(value: string) {
  const prefix = 'Совпадают категории акта и темы документа:';
  if (!value.startsWith(prefix)) return value;
  const topics = value.slice(prefix.length).trim().replace(/\.$/, '');
  const labels = topics.split(',').map(topic => legalActCategoryLabel(topic.trim()));
  return `Общие темы акта и документа: ${labels.join('; ')}.`;
}

export function legalActStatusLabel(value: string | null | undefined) {
  if (value === null || value === undefined || value === '') return 'Не указано';
  const labels: Record<string, string> = {
    confirmed: 'Актуальность подтверждена', verified_current: 'Актуальность подтверждена', currentness_confirmed: 'Актуальность подтверждена',
    needs_review: 'Требует проверки', historical: 'Исторический акт', future: 'Ещё не вступил в силу', unknown: 'Не установлена',
    full: 'Полный текст', partial: 'Частичный текст', missing: 'Текст отсутствует', error: 'Ошибка извлечения текста',
    extraction_failed: 'Не удалось извлечь текст', unavailable: 'Недоступно', in_force: 'Действует',
    not_in_force: 'Не действует', not_yet_in_force: 'Ещё не вступил в силу', repealed: 'Утратил силу', expired: 'Срок действия истёк',
    outgoing: 'Исходящая связь', incoming: 'Входящая связь', catalog_selection: 'Связь выбрана в каталоге', rules: 'Найдено по правилу',
    linked: 'Связано', unlinked: 'Не связано', requires_change: 'Требует изменения', potentially_affected: 'Возможно затронут',
    amendment: 'Изменение', repeal: 'Отмена', replacement: 'Замена', other: 'Другая связь',
  };
  return labels[value] ?? 'Требует проверки';
}

function legalError(reason: unknown) {
  if (reason instanceof ApiError) {
    if (reason.status === 401) return 'Сессия истекла. Войдите в ClinicOS и повторите запрос.';
    if (reason.status === 404) return 'Раздел нормативной базы пока недоступен. Попробуйте позже.';
    return `Не удалось получить данные нормативной базы (HTTP ${reason.status}).`;
  }
  return 'Не удалось загрузить данные. Проверьте подключение и повторите попытку.';
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ru-RU');
}
function safeFilePart(value: string) { return value.normalize('NFKC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim().slice(0, 90) || 'legal-act'; }
function fileExtension(mime: string) {
  const known: Record<string, string> = { 'application/pdf': '.pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx', 'application/msword': '.doc', 'application/rtf': '.rtf', 'text/plain': '.txt', 'text/html': '.html' };
  return known[mime.toLowerCase().split(';')[0]] || '';
}
function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) { return <div className="section-heading"><div className="section-mark" aria-hidden="true">•</div><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div></div>; }
function BackLink() { return <a className="back-link" href={routeHash('legal-acts')}>← К каталогу нормативных актов</a>; }
function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) { return <div role="alert" className="error-banner"><span>{message}</span><button className="text-button" type="button" onClick={onRetry}>Повторить загрузку</button></div>; }
function LoadingState({ label }: { label: string }) { return <div className="state-card" role="status"><span className="spinner" aria-hidden="true" />{label}</div>; }
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="empty-state"><span className="empty-icon" aria-hidden="true">○</span><h3>{title}</h3><p>{text}</p></div>; }
function EmptyInline({ text }: { text: string }) { return <p className="empty-inline">{text}</p>; }
