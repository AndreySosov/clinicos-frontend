import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ComplianceSection } from './ComplianceSection';

describe('manager compliance section', () => {
  it('shows the backend label and does not render the English category code', () => {
    const markup = renderToStaticMarkup(createElement(ComplianceSection, {
      compliance: {
        status: 'not_assessed',
        message: 'technical text from the API',
        available_areas: [{ id: 'personal_data', label: 'Обработка персональных данных', act_count: 7 }],
      },
    }));

    expect(markup).toContain('Обработка персональных данных');
    expect(markup).not.toContain('7 акт.');
    expect(markup).not.toContain('personal_data');
    expect(markup).not.toContain('technical text from the API');
    expect(markup).toContain('отслеживает перечисленные нормативные направления');
    expect(markup).toContain('не оценивает общую готовность клиники к проверке');
    expect(markup).not.toContain('Состояние из backend');
    expect(markup).not.toContain('Backend не передал');
  });

  it('explains that no assessment is available when there are no listed areas', () => {
    const markup = renderToStaticMarkup(createElement(ComplianceSection, {
      compliance: { status: 'not_assessed', message: '', available_areas: [] },
    }));

    expect(markup).toContain('Список нормативных направлений пока пуст.');
    expect(markup).toContain('не оценивает общую готовность клиники к проверке');
  });
});
