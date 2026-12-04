import { describe, expect, it } from 'vitest';
import { formatHash, parseHash } from './router';

describe('hash router', () => {
  it('parses views, site ids and parameters', () => {
    expect(parseHash('')).toMatchObject({ view: 'explore', siteId: null });
    expect(parseHash('#/explore/lincoln-high-school')).toMatchObject({
      view: 'explore',
      siteId: 'lincoln-high-school',
    });
    expect(parseHash('#/print')).toMatchObject({ view: 'print', siteId: null });
    expect(parseHash('#/display?theme=blueprint&view=district').params.get('theme')).toBe(
      'blueprint',
    );
  });

  it('falls back safely on anything unexpected', () => {
    expect(parseHash('#/nonsense/whatever').view).toBe('explore');
    expect(parseHash('#/explore/<script>').siteId).toBeNull();
    expect(parseHash('#/print/lincoln-high-school').siteId).toBeNull();
  });

  it('formats links that parse back to the same route', () => {
    const hash = formatHash('explore', 'roosevelt-jr-high');
    expect(hash).toBe('#/explore/roosevelt-jr-high');
    expect(parseHash(hash).siteId).toBe('roosevelt-jr-high');
    expect(formatHash('display', null, new URLSearchParams({ view: 'district' }))).toBe(
      '#/display?view=district',
    );
  });
});
