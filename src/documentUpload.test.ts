import { describe, expect, it } from 'vitest';
import { createDocumentUploadFormData, filterRegulatoryActs, validateDocumentUpload } from './documentUpload';

describe('document upload form', () => {
  it('searches acts by the user-facing title', () => {
    const acts = [
      { title: 'Порядок оказания медицинской помощи', external_id: 'id-1' },
      { title: 'Санитарные правила', external_id: 'id-2' },
    ];

    expect(filterRegulatoryActs(acts, 'МЕДИЦИНСКОЙ')).toEqual([acts[0]]);
    expect(filterRegulatoryActs(acts, 'нет такого акта')).toEqual([]);
  });

  it('requires a title and a DOCX file only', () => {
    expect(validateDocumentUpload('', null)).toBe('Укажите название документа.');
    expect(validateDocumentUpload('Политика', null)).toBe('Выберите файл DOCX.');
    expect(validateDocumentUpload('Политика', new File(['pdf'], 'policy.pdf'))).toBe('Выберите файл DOCX.');
    expect(validateDocumentUpload('Политика', new File(['docx'], 'policy.docx'))).toBeNull();
  });

  it('requires only title and DOCX and omits the optional act list when empty', () => {
    const file = new File(['docx'], 'clinic-policy.docx');
    const form = createDocumentUploadFormData('  Политика клиники  ', file, []);

    expect(Array.from(form.keys()).sort()).toEqual(['document', 'title']);
    expect(form.get('title')).toBe('Политика клиники');
    expect(form.get('document')).toBe(file);
    expect(form.has('external_key')).toBe(false);
  });

  it('includes optional regulatory act ids when supplied', () => {
    const form = createDocumentUploadFormData('Политика', new File(['docx'], 'policy.docx'), ['act-736', 'act-659']);

    expect(form.get('regulatory_act_external_ids')).toBe('act-736,act-659');
    expect(form.has('external_key')).toBe(false);
  });
});
