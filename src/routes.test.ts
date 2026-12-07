import { describe, expect, it } from 'vitest';
import { readRoute, routeHash, type Section } from './routes';

describe('menu and detail routes', () => {
  const sections: Section[] = ['monitoring', 'publications', 'documents', 'proposals'];

  it.each(sections)('opens the %s section from its menu hash', section => {
    expect(readRoute(`#/${section}`)).toEqual({ section, id: undefined });
  });

  it('opens a detail route and safely decodes an encoded identifier', () => {
    const hash = routeHash('publications', 'publication/with space');
    expect(hash).toBe('#/publications/publication%2Fwith%20space');
    expect(readRoute(hash)).toEqual({ section: 'publications', id: 'publication/with space' });
  });

  it('keeps the review queue as the fallback for an empty or unknown hash', () => {
    expect(readRoute('')).toEqual({ section: 'proposals', id: undefined });
    expect(readRoute('#/unknown')).toEqual({ section: 'proposals', id: undefined });
  });
});
