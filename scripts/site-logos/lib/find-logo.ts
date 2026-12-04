/**
 * Finds the logo image in a school website's home page.
 *
 * The page is untrusted input and is only ever read as text: nothing in it is executed
 * or followed except the one image address this module picks out. Pure functions, so
 * the choice can be tested without the network.
 */

export type LogoCandidate = {
  /** Absolute address of the image. */
  src: string;
  alt: string;
  score: number;
  reasons: string[];
  /** Position among the page's images, counting from 0. */
  order: number;
};

const IMAGE_TAG = /<img\b[^>]*>/gi;
/** Images that are never a logo: spacers, tracking pixels, social and app-store badges. */
const NOT_A_LOGO =
  /spacer|pixel|blank\.|facebook|twitter|instagram|youtube|linkedin|app-?store|google-?play|translate/i;

function attribute(tag: string, name: string): string {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(
    tag,
  );
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .trim();
}

/** "Lincoln Junior High School" and "Lincoln Jr. High" both become "lincoln jr high". */
export function comparable(name: string): string {
  return name
    .toLowerCase()
    .replace(/\bjunior\b/g, 'jr')
    .replace(/\b(school|elementary|logo|home|the)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Every image that could be the site's logo, best first. An image qualifies when its alt
 * text names the school, or when its markup calls it a logo; one near the top of the page
 * is preferred over a repeat in the footer.
 */
export function findLogoCandidates(
  html: string,
  pageUrl: string,
  names: string[],
): LogoCandidate[] {
  const wanted = names.map(comparable).filter((name) => name.length >= 3);
  const headerEnd = html.search(/<\/header>/i);
  const candidates: LogoCandidate[] = [];
  let order = 0;
  for (const match of html.matchAll(IMAGE_TAG)) {
    const tag = match[0];
    const position = match.index ?? 0;
    const index = order++;
    const rawSrc = attribute(tag, 'src') || attribute(tag, 'data-src');
    if (!rawSrc || rawSrc.startsWith('data:') || NOT_A_LOGO.test(rawSrc)) continue;
    let src: string;
    try {
      src = new URL(rawSrc, pageUrl).toString();
    } catch {
      continue;
    }
    const alt = attribute(tag, 'alt');
    const own = `${attribute(tag, 'class')} ${attribute(tag, 'id')} ${rawSrc}`.toLowerCase();
    // The markup still open just before the image: back to the last closing tag, no further.
    const window = html.slice(Math.max(0, position - 400), position).toLowerCase();
    const before = window.slice(window.lastIndexOf('</') + 1);
    const reasons: string[] = [];
    let score = 0;
    const altName = comparable(alt);
    if (altName && wanted.some((name) => altName === name || altName.includes(name))) {
      score += 3;
      reasons.push('alt text names the site');
    }
    if (own.includes('logo') || /\blogo\b/i.test(alt)) {
      score += 3;
      reasons.push('marked as a logo');
    } else if (before.includes('logo')) {
      score += 2;
      reasons.push('inside an element marked as a logo');
    }
    if (score === 0) continue;
    if (headerEnd >= 0 ? position < headerEnd : position < html.length * 0.3) {
      score += 1;
      reasons.push('near the top of the page');
    }
    candidates.push({ src, alt, score, reasons, order: index });
  }
  return candidates.sort((a, b) => b.score - a.score || a.order - b.order);
}

export type ImageKind = {
  extension: 'png' | 'jpg' | 'webp' | 'svg';
  width?: number;
  height?: number;
};

/** Identifies an image from its first bytes, ignoring whatever the server claims it is. */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  const at = (offset: number, ...expected: number[]) =>
    expected.every((value, index) => bytes[offset + index] === value);
  if (at(0, 0x89, 0x50, 0x4e, 0x47) && bytes.length > 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { extension: 'png', width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (at(0, 0xff, 0xd8, 0xff)) return { extension: 'jpg' };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { extension: 'webp' };
  const head = new TextDecoder().decode(bytes.slice(0, 600)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg')))
    return { extension: 'svg' };
  return null;
}
