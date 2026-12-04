import { describe, expect, it } from 'vitest';
import { comparable, findLogoCandidates, sniffImage } from './find-logo';

const PAGE = 'https://lincoln.example-district.org/';
const html = `
<html><body>
<header>
  <a class="site-logo" href="/"><img src="/uploads/pictures/abc123.png" alt="Maple Elementary School"></a>
  <img src="https://cdn.example.org/facebook.png" alt="Facebook">
  <img src="data:image/gif;base64,R0lGOD" alt="Maple Elementary School">
</header>
<main><img src="https://files.example.org/kids-reading.jpg" alt="Students reading"></main>
<footer>
  <img data-src="https://files.example.org/pictures/district.png" alt="Example Unified School District" class="footer-logo">
  <img src='https://files.example.org/pictures/abc123.png' alt='Maple Elementary School'>
</footer>
</body></html>`;

describe('findLogoCandidates', () => {
  const found = findLogoCandidates(html, PAGE, ['Maple Elementary School', 'Maple']);

  it('prefers the header image whose alt text names the school', () => {
    expect(found[0]).toMatchObject({
      src: 'https://lincoln.example-district.org/uploads/pictures/abc123.png',
      alt: 'Maple Elementary School',
    });
    expect(found[0]!.reasons).toContain('near the top of the page');
  });

  it('keeps other logo-like images as lower-ranked candidates and drops the rest', () => {
    const sources = found.map((candidate) => candidate.src);
    expect(sources).toContain('https://files.example.org/pictures/district.png');
    expect(sources).not.toContain('https://files.example.org/kids-reading.jpg');
    expect(sources.some((src) => src.includes('facebook'))).toBe(false);
    expect(sources.some((src) => src.startsWith('data:'))).toBe(false);
    expect(found[0]!.score).toBeGreaterThan(found.at(-1)!.score);
  });

  it('finds nothing on a page with no logo', () => {
    expect(
      findLogoCandidates('<p>Hello</p><img src="a.png" alt="A photo">', PAGE, ['Maple']),
    ).toEqual([]);
  });

  it('matches names whatever the wording of "junior" and "school"', () => {
    expect(comparable('Lincoln Junior High School')).toBe(comparable('Lincoln Jr. High'));
    const page = '<img src="/l.png" alt="Lincoln Junior High School">';
    expect(findLogoCandidates(page, PAGE, ['Lincoln Jr. High'])).toHaveLength(1);
  });
});

describe('sniffImage', () => {
  it('recognises image types from their first bytes, and reads PNG dimensions', () => {
    const png = new Uint8Array(32);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    new DataView(png.buffer).setUint32(16, 300);
    new DataView(png.buffer).setUint32(20, 120);
    expect(sniffImage(png)).toEqual({ extension: 'png', width: 300, height: 120 });
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.extension).toBe('jpg');
    expect(
      sniffImage(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="x">'))?.extension,
    ).toBe('svg');
  });

  it('rejects anything else, such as an HTML error page saved with an image name', () => {
    expect(
      sniffImage(new TextEncoder().encode('<!doctype html><html>Not found</html>')),
    ).toBeNull();
    expect(sniffImage(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull();
  });
});
