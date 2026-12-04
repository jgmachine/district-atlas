/**
 * Reads vector tiles for an area straight from a PMTiles archive and returns their
 * geometry in Web Mercator "world" coordinates (0..1). The print renderer draws
 * from this, so the poster uses exactly the same data as the interactive map.
 */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

export type TileSource = {
  getTile(z: number, x: number, y: number): Promise<ArrayBuffer | undefined>;
};

/** x0, y0, x1, y1 in world units; y grows southward. */
export type WorldBox = [number, number, number, number];

export type TileFeature = {
  kind: string;
  detail: string;
  name?: string;
  ref?: string;
  isLink: boolean;
  /** 1 point, 2 line, 3 polygon. */
  type: 1 | 2 | 3;
  /** Each part is a flat [x0, y0, x1, y1, ...] array in world units. */
  parts: Float64Array[];
};

export type TileFeatures = Map<string, TileFeature[]>;

export async function loadTileFeatures(
  source: TileSource,
  box: WorldBox,
  zoom: number,
  layers: string[],
): Promise<{ features: TileFeatures; tiles: number }> {
  const n = 2 ** zoom;
  const x0 = Math.max(0, Math.floor(box[0] * n));
  const x1 = Math.min(n - 1, Math.floor(box[2] * n));
  const y0 = Math.max(0, Math.floor(box[1] * n));
  const y1 = Math.min(n - 1, Math.floor(box[3] * n));
  const features: TileFeatures = new Map(layers.map((layer) => [layer, []]));
  let tiles = 0;

  for (let x = x0; x <= x1; x += 1) {
    for (let y = y0; y <= y1; y += 1) {
      const buffer = await source.getTile(zoom, x, y);
      if (!buffer) continue;
      tiles += 1;
      const tile = new VectorTile(new PbfReader(new Uint8Array(buffer)));
      for (const layerName of layers) {
        const layer = tile.layers[layerName];
        if (!layer) continue;
        const out = features.get(layerName)!;
        const scale = 1 / (layer.extent * n);
        for (let i = 0; i < layer.length; i += 1) {
          const feature = layer.feature(i);
          const properties = feature.properties as Record<string, unknown>;
          const parts = feature.loadGeometry().map((ring) => {
            const flat = new Float64Array(ring.length * 2);
            for (let p = 0; p < ring.length; p += 1) {
              flat[p * 2] = (x + ring[p]!.x * scale * n) / n;
              flat[p * 2 + 1] = (y + ring[p]!.y * scale * n) / n;
            }
            return flat;
          });
          out.push({
            kind: String(properties.kind ?? ''),
            detail: String(properties.kind_detail ?? ''),
            name: typeof properties.name === 'string' ? properties.name : undefined,
            ref:
              typeof properties.shield_text === 'string'
                ? properties.shield_text
                : typeof properties.ref === 'string'
                  ? properties.ref
                  : undefined,
            isLink: properties.is_link === true,
            type: feature.type as 1 | 2 | 3,
            parts,
          });
        }
      }
    }
  }
  return { features, tiles };
}
