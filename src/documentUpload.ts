import type { RegulatoryActOption } from './api';

export function validateDocumentUpload(title: string, document: File | null): string | null {
  if (!title.trim()) return 'Укажите название документа.';
  if (!document) return 'Выберите файл DOCX.';
  if (!document.name.toLowerCase().endsWith('.docx')) return 'Выберите файл DOCX.';
  return null;
}

export function filterRegulatoryActs(acts: RegulatoryActOption[], query: string): RegulatoryActOption[] {
  const search = query.trim().toLocaleLowerCase('ru');
  return acts.filter(act => act.title.toLocaleLowerCase('ru').includes(search));
}

export function createDocumentUploadFormData(
  title: string,
  document: File,
  regulatoryActExternalIds: string[],
): FormData {
  const form = new FormData();
  form.set('title', title.trim());
  form.set('document', document);

  const actIds = Array.from(new Set(regulatoryActExternalIds.filter(Boolean)));
  if (actIds.length) form.set('regulatory_act_external_ids', actIds.join(','));

  return form;
}
