/**
 * Makes a square emblem from each fetched header logo, for map badges and small tiles.
 *
 * Reads district/public/site-logos/<site-id>.png, cuts out the emblem (see lib/emblem.ts) and
 * writes district/public/site-logos/<site-id>.emblem.png. A logo with no clear emblem is left
 * alone and reported, and the app then shows the whole logo instead. The crop for a
 * site can be set by hand in district/data/overrides/emblem-overrides.json, either as the
 * emblem's first and last pixel column ({ "columns": [18, 104] }) or as "whole".
 *
 * Usage: npm run logos:emblems
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { REPO_ROOT } from '../data-import/config';
import { boxForColumns, findEmblem, squareCrop } from './lib/emblem';

const LOGO_DIR = path.join(REPO_ROOT, 'district/public/site-logos');
const OVERRIDES = path.join(REPO_ROOT, 'district/data/overrides/emblem-overrides.json');

const overrides = (
  existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : {}
) as Record<string, { columns: [number, number] } | 'whole'>;

for (const file of readdirSync(LOGO_DIR).sort()) {
  if (!file.endsWith('.png') || file.endsWith('.emblem.png')) continue;
  const siteId = file.replace(/\.png$/, '');
  const png = PNG.sync.read(readFileSync(path.join(LOGO_DIR, file)));
  const image = { width: png.width, height: png.height, data: new Uint8Array(png.data) };
  const override = overrides[siteId];
  // A hand-set crop names the emblem's first and last pixel column, for logos whose
  // lettering starts too close to the emblem to tell the two apart automatically.
  const box =
    override === 'whole'
      ? null
      : override
        ? boxForColumns(image, override.columns[0], override.columns[1])
        : findEmblem(image);
  if (!box) {
    console.log(`whole  ${siteId}: no separate emblem; the whole logo will be used`);
    continue;
  }
  const emblem = squareCrop(image, box);
  const out = new PNG({ width: emblem.width, height: emblem.height });
  out.data = Buffer.from(emblem.data);
  writeFileSync(path.join(LOGO_DIR, `${siteId}.emblem.png`), PNG.sync.write(out));
  console.log(
    `emblem ${siteId}: ${box.width}x${box.height} at ${box.x},${box.y}${override ? ' (set by hand)' : ''}`,
  );
}
