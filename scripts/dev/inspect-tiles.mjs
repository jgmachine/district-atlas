import { readFileSync } from 'node:fs';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader as Pbf } from 'pbf';
const buf = readFileSync('district/public/map-assets/basemap/basemap.pmtiles');
const source = {
  getKey: () => 'local',
  getBytes: async (offset, length) => ({
    data: buf.buffer.slice(buf.byteOffset + offset, buf.byteOffset + offset + length),
  }),
};
const p = new PMTiles(source);
const h = await p.getHeader();
// Looks at the tile over the middle of the archive.
const lon = (h.minLon + h.maxLon) / 2;
const lat = (h.minLat + h.maxLat) / 2;
console.log('header', {
  minZoom: h.minZoom,
  maxZoom: h.maxZoom,
  bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat],
  tileType: h.tileType,
});
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};
for (const z of [10, 12, 14, 15]) {
  const x = lon2x(lon, z),
    y = lat2y(lat, z);
  const t = await p.getZxy(z, x, y);
  if (!t) {
    console.log(z, 'no tile');
    continue;
  }
  const vt = new VectorTile(new Pbf(new Uint8Array(t.data)));
  const out = {};
  for (const [name, layer] of Object.entries(vt.layers)) {
    const kinds = {};
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const k =
        f.properties.kind + (f.properties.kind_detail ? '/' + f.properties.kind_detail : '');
      kinds[k] = (kinds[k] || 0) + 1;
    }
    out[name] = Object.entries(kinds)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([k, v]) => `${k}:${v}`)
      .join(' ');
  }
  console.log(`z${z} (${x},${y}) bytes=${t.data.byteLength}`);
  for (const [k, v] of Object.entries(out)) console.log('   ', k, '→', v);
}
