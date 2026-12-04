/**
 * Poster export. Three formats from the same SVG:
 *   SVG  the renderer's own output; opens in Illustrator, Inkscape, Affinity.
 *   PDF  vector, at the exact page size, written with jsPDF + svg2pdf.js.
 *   PNG  raster at a chosen resolution, rendered in strips so a 36 x 48 in sheet
 *        at 300 dpi (10,800 x 14,400 px) never needs one giant canvas.
 */
import { Zlib } from 'fflate';
import { posterFileName, type PosterSpec } from './posterSpec';
import { download } from '@/lib/download';
import type { PosterResult } from './renderPoster';
import { district } from '@/integrations/district';

export type ExportProgress = (fraction: number, stage: string) => void;

export async function exportSvg(result: PosterResult, spec: PosterSpec): Promise<void> {
  await download(new Blob([result.svg], { type: 'image/svg+xml' }), posterFileName(spec, 'svg'));
}

export async function buildPdf(
  result: PosterResult,
  spec: PosterSpec,
  onProgress?: ExportProgress,
): Promise<Blob> {
  onProgress?.(0.05, 'Loading the PDF writer');
  const [{ jsPDF }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const { widthPt, heightPt } = result;
  const doc = new jsPDF({
    unit: 'pt',
    format: [widthPt, heightPt],
    orientation: widthPt > heightPt ? 'landscape' : 'portrait',
    compress: true,
    putOnlyUsedFonts: true,
  });
  const element = new DOMParser().parseFromString(result.svg, 'image/svg+xml').documentElement;
  onProgress?.(0.2, 'Converting vector artwork');
  await doc.svg(element, { x: 0, y: 0, width: widthPt, height: heightPt });
  doc.setProperties({
    title: `${spec.titleLines.join(' ')}: ${spec.subtitle}`,
    subject: `District Atlas poster, ${result.info.widthIn} x ${result.info.heightIn} in, scale 1:${result.info.scaleDenominator}`,
    creator: 'District Atlas',
    keywords: `${district.name}, map, OpenStreetMap, California Department of Education`,
  });
  onProgress?.(0.9, 'Writing the file');
  return doc.output('blob');
}

export async function exportPdf(
  result: PosterResult,
  spec: PosterSpec,
  onProgress?: ExportProgress,
): Promise<void> {
  const pdf = await buildPdf(result, spec, onProgress);
  onProgress?.(1, 'Saving the PDF');
  await download(pdf, posterFileName(spec, 'pdf'));
}

/* ------------------------------ PNG ------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(...parts: Uint8Array[]): number {
  let crc = 0xffffffff;
  for (const part of parts)
    for (let i = 0; i < part.length; i += 1)
      crc = CRC_TABLE[(crc ^ part[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array[] {
  const header = new Uint8Array(8);
  const view = new DataView(header.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) header[4 + i] = type.charCodeAt(i);
  const trailer = new Uint8Array(4);
  new DataView(trailer.buffer).setUint32(0, crc32(header.subarray(4), data));
  return [header, data, trailer];
}

/** Largest PNG this exporter will attempt, in pixels. */
export const MAX_PNG_PIXELS = 170_000_000;

export function pngDimensions(
  result: PosterResult,
  dpi: number,
): { width: number; height: number } {
  return {
    width: Math.round(result.info.widthIn * dpi),
    height: Math.round(result.info.heightIn * dpi),
  };
}

export async function buildPng(
  result: PosterResult,
  dpi: number,
  onProgress?: ExportProgress,
): Promise<Blob> {
  const { width, height } = pngDimensions(result, dpi);
  if (width * height > MAX_PNG_PIXELS)
    throw new Error(
      `A ${width} × ${height} px image is too large to build in the browser. Use a lower resolution or the PDF.`,
    );
  onProgress?.(0.02, 'Preparing artwork');
  const url = URL.createObjectURL(new Blob([result.svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The poster artwork could not be rasterised.'));
      image.src = url;
    });

    const stripHeight = Math.max(64, Math.min(height, Math.floor(16_000_000 / width)));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = stripHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context)
      throw new Error('This browser could not create a drawing surface for the export.');

    const compressed: Uint8Array[] = [];
    const deflate = new Zlib({ level: 6 });
    deflate.ondata = (chunk) => compressed.push(chunk);

    for (let top = 0; top < height; top += stripHeight) {
      const rows = Math.min(stripHeight, height - top);
      context.clearRect(0, 0, width, stripHeight);
      context.drawImage(image, 0, -top, width, height);
      const pixels = context.getImageData(0, 0, width, rows).data;
      // PNG scanlines: one filter byte (0 = none) followed by RGB.
      const scanlines = new Uint8Array(rows * (width * 3 + 1));
      let out = 0;
      for (let y = 0; y < rows; y += 1) {
        scanlines[out++] = 0;
        let src = y * width * 4;
        for (let x = 0; x < width; x += 1) {
          scanlines[out++] = pixels[src]!;
          scanlines[out++] = pixels[src + 1]!;
          scanlines[out++] = pixels[src + 2]!;
          src += 4;
        }
      }
      deflate.push(scanlines, top + rows >= height);
      onProgress?.(0.05 + 0.9 * ((top + rows) / height), 'Rendering');
      // Yield so the progress indicator can repaint between strips.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }

    const ihdr = new Uint8Array(13);
    const view = new DataView(ihdr.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // colour type: RGB
    const physical = new Uint8Array(9);
    const pixelsPerMeter = Math.round(dpi / 0.0254);
    new DataView(physical.buffer).setUint32(0, pixelsPerMeter);
    new DataView(physical.buffer).setUint32(4, pixelsPerMeter);
    physical[8] = 1; // unit: metre, so print software reads the intended size
    const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const parts: Uint8Array[] = [
      signature,
      ...pngChunk('IHDR', ihdr),
      ...pngChunk('pHYs', physical),
    ];
    for (const chunk of compressed) parts.push(...pngChunk('IDAT', chunk));
    parts.push(...pngChunk('IEND', new Uint8Array(0)));
    onProgress?.(1, 'Done');
    return new Blob(parts as BlobPart[], { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPng(
  result: PosterResult,
  spec: PosterSpec,
  dpi: number,
  onProgress?: ExportProgress,
): Promise<void> {
  const png = await buildPng(result, dpi, onProgress);
  onProgress?.(1, 'Saving the PNG');
  await download(png, posterFileName(spec, `${dpi}dpi.png`));
}
