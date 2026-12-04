import { describe, expect, it } from 'vitest';
import { parseLogoManifest } from './logos';

const known = (id: string) => ['lincoln-high-school', 'roosevelt-jr-high'].includes(id);

describe('logo manifest', () => {
  it('maps listed sites to files in the logo folder', () => {
    const logos = parseLogoManifest(
      {
        logos: {
          'lincoln-high-school': { file: 'lincoln-high.svg', suppliedBy: 'Communications' },
        },
      },
      known,
    );
    expect([...logos.keys()]).toEqual(['lincoln-high-school']);
    expect(logos.get('lincoln-high-school')?.full).toMatch(/site-logos\/lincoln-high\.svg$/);
    // Without a separate emblem, the whole logo stands in for it.
    expect(logos.get('lincoln-high-school')?.emblem).toBe(logos.get('lincoln-high-school')?.full);
    const cut = parseLogoManifest(
      { logos: { 'roosevelt-jr-high': { file: 'roosevelt.png', emblem: 'roosevelt.emblem.png' } } },
      known,
    );
    expect(cut.get('roosevelt-jr-high')?.emblem).toMatch(/site-logos\/roosevelt\.emblem\.png$/);
    expect(
      parseLogoManifest(
        { logos: { 'roosevelt-jr-high': { file: 'roosevelt.png', emblem: '../x.png' } } },
        known,
      ).size,
    ).toBe(0);
    for (const file of ['a.png', 'a.webp', 'a.jpg', 'a.jpeg'])
      expect(
        parseLogoManifest({ logos: { 'roosevelt-jr-high': { file } } }, known).size,
        file,
      ).toBe(1);
  });

  it('ignores sites the dataset does not know', () => {
    const logos = parseLogoManifest({ logos: { 'no-such-site': { file: 'x.png' } } }, known);
    expect(logos.size).toBe(0);
  });

  it('accepts file names only: no paths, no links to other hosts, no other file types', () => {
    for (const file of [
      '../secret.svg',
      'folder/logo.png',
      'https://example.org/logo.png',
      '//example.org/logo.png',
      'logo.html',
      'logo.svg?x=1',
      '',
    ])
      expect(
        parseLogoManifest({ logos: { 'roosevelt-jr-high': { file } } }, known).size,
        file,
      ).toBe(0);
  });

  it('treats anything malformed as "no logos"', () => {
    for (const input of [
      null,
      'text',
      42,
      {},
      { logos: [] },
      { logos: { 'roosevelt-jr-high': 'a.png' } },
    ])
      expect(parseLogoManifest(input, known).size).toBe(0);
  });
});
