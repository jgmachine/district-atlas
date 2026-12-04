/** Names of the PMTiles archives and the URLs MapLibre sources use for them. No runtime imports. */
export type ArchiveId = 'basemap' | 'terrain';

export function archiveUrl(id: ArchiveId): string {
  return `pmtiles://${id}`;
}
