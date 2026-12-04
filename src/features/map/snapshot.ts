/**
 * "Save a picture": the current map view as a PNG with a title strip, for slides and
 * newsletters. The strip carries the attribution OpenStreetMap requires, so the picture
 * can be shared on its own.
 */
import type { Theme } from '@/features/themes/types';
import { ATTRIBUTION, manifest } from '@/integrations/publicData';
import { download } from '@/lib/download';
import { mapController } from './mapController';
import { district } from '@/integrations/district';

const TITLE = district.name;
const PRODUCT = 'District Atlas';

export function composeSnapshot(
  mapCanvas: HTMLCanvasElement,
  cssWidth: number,
  theme: Theme,
): HTMLCanvasElement | null {
  const ratio = mapCanvas.width / Math.max(1, cssWidth);
  const px = (value: number) => Math.round(value * ratio);
  const credit = `Site data ${manifest.snapshotDate}. Map ${ATTRIBUTION.basemap}, tiles by ${ATTRIBUTION.tiles}. Schools and boundary: ${ATTRIBUTION.district}.`;
  const titleFont = `600 ${px(17)}px "IBM Plex Sans Condensed", sans-serif`;
  const productFont = `400 ${px(13)}px "IBM Plex Sans", sans-serif`;
  const creditFont = `400 ${px(10.5)}px "IBM Plex Sans", sans-serif`;

  const out = document.createElement('canvas');
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.font = titleFont;
  const titleWidth = ctx.measureText(TITLE).width;
  ctx.font = productFont;
  const productWidth = ctx.measureText(PRODUCT).width;
  ctx.font = creditFont;
  const creditWidth = ctx.measureText(credit).width;
  // On a narrow picture the credit goes on its own line under the title.
  const oneLine = px(16) * 3 + titleWidth + px(12) + productWidth + creditWidth <= mapCanvas.width;
  const bar = px(oneLine ? 44 : 62);

  out.width = mapCanvas.width;
  out.height = mapCanvas.height + bar;
  ctx.drawImage(mapCanvas, 0, 0);
  ctx.fillStyle = theme.ui.surface;
  ctx.fillRect(0, mapCanvas.height, out.width, bar);
  ctx.fillStyle = theme.ui.lineStrong;
  ctx.fillRect(0, mapCanvas.height, out.width, Math.max(1, px(1)));

  ctx.textBaseline = 'middle';
  const titleY = mapCanvas.height + (oneLine ? bar / 2 : px(22));
  ctx.font = titleFont;
  ctx.fillStyle = theme.ui.text;
  ctx.fillText(TITLE, px(16), titleY);
  ctx.font = productFont;
  ctx.fillStyle = theme.ui.accent;
  ctx.fillText(PRODUCT, px(16) + titleWidth + px(12), titleY);
  ctx.font = creditFont;
  ctx.fillStyle = theme.ui.textMuted;
  if (oneLine) {
    ctx.textAlign = 'right';
    ctx.fillText(credit, out.width - px(16), titleY);
  } else {
    ctx.fillText(credit, px(16), mapCanvas.height + px(46), out.width - px(32));
  }
  return out;
}

/**
 * Captures the map and saves it. Resolves with a message to show when the picture could
 * not be made or saved, and with null when it was saved or the person chose not to.
 */
export async function saveSnapshot(theme: Theme): Promise<string | null> {
  const failed = 'The picture could not be made.';
  const captured = await mapController.capture();
  if (!captured) return failed;
  await document.fonts?.ready;
  const picture = composeSnapshot(captured.canvas, captured.cssWidth, theme);
  if (!picture) return failed;
  const blob = await new Promise<Blob | null>((resolve) => picture.toBlob(resolve, 'image/png'));
  if (!blob) return failed;
  const today = new Date();
  const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  try {
    await download(blob, `District Atlas - map view - ${theme.id} - ${day}.png`);
    return null;
  } catch (cause) {
    return cause instanceof Error ? cause.message : failed;
  }
}
