// For static hosts that only serve a fixed list of file types and refuse `.pmtiles`.
// Rewrites each archive in a COPY of a built site as JSON with base64 content, which
// the app's loader falls back to (src/features/map/archives.ts). Larger and slower
// than the plain file, so use it only where needed.
//   npm run build && cp -r dist packed && node scripts/dev/pack-archives.mjs packed
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'packed', 'map-assets');
const walk = (dir) =>
  readdirSync(dir).flatMap((name) =>
    statSync(path.join(dir, name)).isDirectory()
      ? walk(path.join(dir, name))
      : [path.join(dir, name)],
  );
for (const file of walk(root).filter((f) => f.endsWith('.pmtiles'))) {
  writeFileSync(
    `${file}.json`,
    JSON.stringify({
      encoding: 'base64',
      source: path.basename(file),
      data: readFileSync(file).toString('base64'),
    }),
  );
  unlinkSync(file);
  console.log(`packed ${path.relative(process.cwd(), file)}.json`);
}
