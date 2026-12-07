export type Section = 'monitoring' | 'publications' | 'documents' | 'proposals';
export type Route = { section: Section; id?: string };

const sectionIds: Section[] = ['monitoring', 'publications', 'documents', 'proposals'];

export function readRoute(hash: string): Route {
  const [section, ...rest] = hash.replace(/^#\/?/, '').split('/');
  const selectedSection = sectionIds.find(item => item === section) ?? 'proposals';
  let id: string | undefined;
  try {
    id = rest.length ? decodeURIComponent(rest.join('/')) : undefined;
  } catch {
    id = rest.join('/');
  }
  return { section: selectedSection, id };
}

export function routeHash(section: Section, id?: string): string {
  return `#/${section}${id ? `/${encodeURIComponent(id)}` : ''}`;
}
