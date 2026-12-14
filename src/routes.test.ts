import { describe, expect, it } from 'vitest';
import { readRoute, routeHash, type Section } from './routes';

describe('menu and detail routes', () => {
  const sections: Section[] = ['dashboard', 'monitoring', 'publications', 'documents', 'proposals', 'legal-acts'];

  it.each(sections)('opens the %s section from its menu hash', section => {
    expect(readRoute(`#/${section}`)).toEqual({ section, id: undefined });
  });

  it('opens a detail route and safely decodes an encoded identifier', () => {
    const hash = routeHash('publications', 'publication/with space');
    expect(hash).toBe('#/publications/publication%2Fwith%20space');
    expect(readRoute(hash)).toEqual({ section: 'publications', id: 'publication/with space' });
  });

  it('opens a legal act detail from a catalog record', () => {
    expect(readRoute(routeHash('legal-acts', 'act/with space'))).toEqual({ section: 'legal-acts', id: 'act/with space' });
  });

  it('opens the manager dashboard by default and for unknown hashes', () => {
    expect(readRoute('')).toEqual({ section: 'dashboard', id: undefined });
    expect(readRoute('#/unknown')).toEqual({ section: 'dashboard', id: undefined });
  });
});
