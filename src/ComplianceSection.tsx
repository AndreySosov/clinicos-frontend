import type { DashboardOverview } from './api';

export function ComplianceSection({ compliance }: { compliance: DashboardOverview['compliance'] }) {
  return <section className="panel">
    <div className="section-heading"><div className="section-mark" aria-hidden="true">•</div><div><h3>Готовность к проверке</h3><p>ClinicOS отслеживает перечисленные нормативные направления, но пока не оценивает общую готовность клиники к проверке.</p></div></div>
    {compliance.available_areas.length > 0
      ? <ul className="coverage-areas">{compliance.available_areas.map(area => <li key={area.id}><span>{area.label}</span></li>)}</ul>
      : <p className="empty-inline">Список нормативных направлений пока пуст.</p>}
  </section>;
}
