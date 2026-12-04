// Developer aid: screenshot a region of a poster SVG at print scale to check fine detail.
//   node scripts/dev/poster-crop.mjs <poster.svg> <out.png> <x> <y> <w> <h> [scale]
// x, y, w, h are in points (1/72 in); scale 1 = 72 dpi, 2 = 144 dpi.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [file, out, x, y, w, h, scale = '1'] = process.argv.slice(2);
const svg = readFileSync(file, 'utf-8');
const view = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
const [W, H] = [Number(view[1]), Number(view[2])];
const s = Number(scale);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  channel: process.env.CHROME_PATH ? undefined : 'chrome',
});
const page = await browser.newPage({
  viewport: { width: Math.ceil(Number(w) * s), height: Math.ceil(Number(h) * s) },
});
const sized = svg.replace(
  /<svg ([^>]*?)width="[^"]*" height="[^"]*"/,
  `<svg $1width="${W * s}" height="${H * s}"`,
);
await page.setContent(
  `<!doctype html><html><body style="margin:0;overflow:hidden"><div style="position:absolute;left:${-Number(x) * s}px;top:${-Number(y) * s}px">${sized}</div></body></html>`,
  { waitUntil: 'load' },
);
await page.screenshot({ path: out });
await browser.close();
