/**
 * Renders a poster without opening the app: the same renderer as the Print Studio,
 * fed from the files in this repository. Writes an SVG, then (when a Chrome or
 * Chromium is available to Playwright) a vector PDF at the exact page size and a
 * PNG preview.
 *
 *   npm run poster:export -- --size 36x48 --theme midnight --extent sites --out exports
 *   options: --size WxH (inches) · --orientation portrait|landscape · --theme midnight|executive|blueprint
 *            --extent sites|district · --no-buildings · --no-index · --no-inset · --charters · --svg-only
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PMTiles, type RangeResponse, type Source } from 'pmtiles';
import { SitesDatasetSchema } from '../../src/domain/site';
import { defaultPosterSpec, posterFileName } from '../../src/features/print/posterSpec';
import { renderPoster, type PosterData } from '../../src/features/print/renderPoster';
import type { TileSource } from '../../src/features/print/tileData';
import { FONT_KEYS, type FontBuffers, type FontKey } from '../../src/features/print/typesetter';
import { THEMES } from '../../src/features/themes/themes';
import type { ThemeId } from '../../src/features/themes/types';
import { PATHS, REPO_ROOT } from '../data-import/config';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string, fallback: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1]! : fallback;
};

const FONT_FILES: Record<FontKey, string> = {
  'cond-regular':
    '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-normal.woff',
  'cond-medium':
    '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-500-normal.woff',
  'cond-semibold':
    '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-600-normal.woff',
  'cond-italic':
    '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-italic.woff',
  'sans-regular': '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff',
  'sans-medium': '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff',
  mono: '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff',
};

const toArrayBuffer = (buffer: Buffer): ArrayBuffer =>
  buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;

class FileSource implements Source {
  private readonly data: ArrayBuffer;
  constructor(private readonly file: string) {
    this.data = toArrayBuffer(readFileSync(file));
  }
  getKey(): string {
    return this.file;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: this.data.slice(offset, offset + length) };
  }
}

const [shortRaw, longRaw] = option('size', '36x48').split('x').map(Number);
const themeId = option('theme', 'midnight') as ThemeId;
if (!shortRaw || !longRaw || !(themeId in THEMES)) {
  console.error(
    `Usage: npm run poster:export -- --size 36x48 --theme ${Object.keys(THEMES).join('|')} [--orientation landscape] [--extent district]`,
  );
  process.exit(1);
}

const spec = defaultPosterSpec(themeId);
spec.shortIn = Math.min(shortRaw, longRaw);
spec.longIn = Math.max(shortRaw, longRaw);
spec.orientation = option('orientation', 'portrait') === 'landscape' ? 'landscape' : 'portrait';
spec.extent = option('extent', 'sites') === 'district' ? 'district' : 'sites';
if (flag('no-buildings')) spec.show.buildings = false;
if (flag('no-index')) spec.show.siteIndex = false;
if (flag('no-inset')) spec.show.inset = false;
if (flag('charters')) spec.categories.charter = true;

const dataset = SitesDatasetSchema.parse(
  JSON.parse(readFileSync(path.join(PATHS.processed, 'sites.json'), 'utf-8')),
);
const boundary = JSON.parse(
  readFileSync(path.join(PATHS.processed, 'district-boundary.geojson'), 'utf-8'),
);
const manifest = JSON.parse(readFileSync(path.join(PATHS.processed, 'manifest.json'), 'utf-8'));
const data: PosterData = {
  sites: dataset.sites,
  programs: dataset.programs,
  boundary,
  snapshotDate: manifest.snapshotDate,
  osmDataDate: manifest.basemap?.osmDataTime?.slice(0, 10) ?? null,
};

const archive = new PMTiles(
  new FileSource(path.join(PATHS.mapAssets, 'basemap', 'basemap.pmtiles')),
);
const tiles: TileSource = { getTile: async (z, x, y) => (await archive.getZxy(z, x, y))?.data };
const fonts = Object.fromEntries(
  FONT_KEYS.map((key) => [
    key,
    toArrayBuffer(readFileSync(path.join(REPO_ROOT, 'node_modules', FONT_FILES[key]))),
  ]),
) as FontBuffers;

const started = Date.now();
const result = await renderPoster(spec, data, { tiles, fonts });
const outDir = path.resolve(option('out', path.join(REPO_ROOT, 'exports')));
mkdirSync(outDir, { recursive: true });
const svgFile = path.join(outDir, posterFileName(spec, 'svg'));
writeFileSync(svgFile, result.svg);
console.log(
  `SVG  ${path.relative(process.cwd(), svgFile)}  ${(Buffer.byteLength(result.svg) / 1_048_576).toFixed(1)} MB  (${Date.now() - started} ms)`,
);
console.log(
  `     ${result.info.widthIn} × ${result.info.heightIn} in · scale 1:${result.info.scaleDenominator.toLocaleString('en-US')} · tile zoom ${result.info.tileZoom} · ${result.info.tilesRead} tiles`,
);
console.log(
  `     ${result.info.sitesDrawn} sites (${result.info.sitesWithLeader} with leader lines) · ${result.info.streetLabels} street and creek names`,
);
for (const warning of result.info.warnings) console.log(`     note: ${warning}`);

if (!flag('svg-only')) {
  try {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || undefined,
      channel: process.env.CHROME_PATH ? undefined : 'chrome',
    });
    const page = await browser.newPage();
    const { widthIn, heightIn } = result.info;
    await page.setContent(
      `<!doctype html><html><head><style>@page{size:${widthIn}in ${heightIn}in;margin:0}html,body{margin:0;background:#fff}svg{display:block;width:${widthIn}in;height:${heightIn}in}</style></head><body>${result.svg}</body></html>`,
      { waitUntil: 'load' },
    );
    const pdfFile = path.join(outDir, posterFileName(spec, 'pdf'));
    await page.pdf({
      path: pdfFile,
      width: `${widthIn}in`,
      height: `${heightIn}in`,
      printBackground: true,
      pageRanges: '1',
    });
    console.log(`PDF  ${path.relative(process.cwd(), pdfFile)}`);
    // A screen-sized preview for quick review; the PDF is the print file.
    const previewWidth = Math.round(
      (Number(process.env.PREVIEW_PX || 1800) * widthIn) / Math.max(widthIn, heightIn),
    );
    const previewHeight = Math.round((previewWidth * heightIn) / widthIn);
    await page.setViewportSize({ width: previewWidth, height: previewHeight });
    await page.setContent(
      `<!doctype html><html><body style="margin:0">${result.svg.replace(/<svg ([^>]*?)width="[^"]*" height="[^"]*"/, `<svg $1width="${previewWidth}" height="${previewHeight}"`)}</body></html>`,
      { waitUntil: 'load' },
    );
    const pngFile = path.join(outDir, posterFileName(spec, 'preview.png'));
    await page.screenshot({ path: pngFile });
    console.log(`PNG  ${path.relative(process.cwd(), pngFile)}`);
    await browser.close();
  } catch (error) {
    console.log(
      `PDF and PNG skipped: ${error instanceof Error ? error.message.split('\n')[0] : error}`,
    );
    console.log(
      '     Install a browser for Playwright (npx playwright install chromium) or set CHROME_PATH.',
    );
  }
}
