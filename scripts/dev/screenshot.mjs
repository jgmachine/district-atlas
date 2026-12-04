// Developer aid: screenshot a running instance with headless Chrome.
//   node scripts/dev/screenshot.mjs <url> <out.png> [width] [height] [waitMs]
import { chromium } from '@playwright/test';

const [url, out, width = '1440', height = '900', wait = '600'] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  channel: process.env.CHROME_PATH ? undefined : 'chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({
  viewport: { width: Number(width), height: Number(height) },
  deviceScaleFactor: Number(process.env.DPR || 1),
});
page.on('console', (m) => {
  if (m.type() === 'error' || (m.type() === 'warning' && !m.text().includes('GPU stall')))
    console.log(`[${m.type()}]`, m.text().slice(0, 400));
});
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 400)));
// Optional: PREFS='{"themeId":"executive"}' seeds saved preferences; CLICK='Zoom in' presses a control by its label.
if (process.env.PREFS)
  await page.addInitScript(
    (prefs) => window.localStorage.setItem('district-atlas:prefs:v1', prefs),
    process.env.PREFS,
  );
await page.goto(url);
try {
  await page.waitForSelector('[data-map-idle="true"]', { timeout: 25000 });
} catch {
  console.log('map did not report idle within 25 s');
}
if (process.env.CLICK) {
  await page.getByLabel(process.env.CLICK, { exact: true }).first().click();
  await page.waitForTimeout(1600);
  await page.waitForSelector('[data-map-idle="true"]', { timeout: 20000 }).catch(() => {});
}
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
await browser.close();
