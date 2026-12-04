/**
 * PMTiles archives (basemap, terrain) and the MapLibre protocol that serves them.
 *
 * Archives are downloaded once into memory instead of being read with HTTP range
 * requests. For a district-sized extract (a few MB) that is one request instead of
 * dozens, and it works on any static host, including ones that ignore Range headers.
 * Switch to `new PMTiles(url)` if an extract ever grows past a few tens of MB.
 */
import { addProtocol } from 'maplibre-gl';
import { PMTiles, Protocol, type RangeResponse, type Source } from 'pmtiles';

import { type ArchiveId } from './archiveIds';

export { archiveUrl, type ArchiveId } from './archiveIds';

const ARCHIVE_PATHS: Record<ArchiveId, string> = {
  basemap: 'map-assets/basemap/basemap.pmtiles',
  terrain: 'map-assets/terrain/terrain.pmtiles',
};

class MemorySource implements Source {
  constructor(
    private readonly key: string,
    private readonly buffer: ArrayBuffer,
  ) {}
  getKey(): string {
    return this.key;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: this.buffer.slice(offset, offset + length) };
  }
}

let protocol: Protocol | undefined;
const pending = new Map<ArchiveId, Promise<PMTiles>>();

function ensureProtocol(): Protocol {
  if (!protocol) {
    protocol = new Protocol();
    addProtocol('pmtiles', protocol.tile);
  }
  return protocol;
}

async function download(
  url: string,
  onProgress?: (fraction: number) => void,
): Promise<ArrayBuffer> {
  let response: Response | undefined;
  try {
    response = await fetch(url);
  } catch {
    response = undefined;
  }
  if (!response?.ok) return downloadPacked(url, response?.status);
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || !total || !onProgress) return response.arrayBuffer();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress(Math.min(1, received / total));
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

/**
 * Fallback for hosts that only serve a fixed list of file types and refuse `.pmtiles`:
 * the same archive packed as base64 inside a JSON file, `<name>.pmtiles.json`,
 * written by scripts/dev/pack-archives.mjs.
 */
async function downloadPacked(url: string, status: number | undefined): Promise<ArrayBuffer> {
  const failure = new Error(`Could not load ${url}${status ? ` (HTTP ${status})` : ''}`);
  let packed: Response;
  try {
    packed = await fetch(`${url}.json`);
  } catch {
    throw failure;
  }
  if (!packed.ok) throw failure;
  const body = (await packed.json()) as { encoding?: string; data?: string };
  if (body.encoding !== 'base64' || typeof body.data !== 'string') throw failure;
  const binary = atob(body.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Loads an archive once and registers it with MapLibre under pmtiles://<id>. */
export function loadArchive(
  id: ArchiveId,
  onProgress?: (fraction: number) => void,
): Promise<PMTiles> {
  const existing = pending.get(id);
  if (existing) return existing;
  const url = new URL(ARCHIVE_PATHS[id], document.baseURI).href;
  const promise = download(url, onProgress).then((buffer) => {
    const archive = new PMTiles(new MemorySource(id, buffer));
    ensureProtocol().add(archive);
    return archive;
  });
  promise.catch(() => pending.delete(id));
  pending.set(id, promise);
  return promise;
}
