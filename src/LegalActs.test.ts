import { describe, expect, it } from 'vitest';
import { legalActCategoryLabel, legalActStatusLabel } from './LegalActs';

describe('legal catalog status labels', () => {
  it('localizes categories and statuses without exposing internal codes', () => {
    expect(legalActStatusLabel('confirmed')).toBe('Актуальность подтверждена');
    expect(legalActStatusLabel('needs_review')).toBe('Требует проверки');
    expect(legalActStatusLabel('custom_backend_state')).toBe('Требует проверки');
    expect(legalActCategoryLabel('personal_data')).toBe('Персональные данные');
    expect(legalActCategoryLabel('unrecognized_category')).toBe('Другие требования');
  });
});
