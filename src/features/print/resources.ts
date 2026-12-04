/** Browser-side inputs for the poster renderer: tiles from the loaded archive, fonts from bundled files. */
import mono from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff?url';
import condItalic from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-italic.woff?url';
import condRegular from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-normal.woff?url';
import condMedium from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-500-normal.woff?url';
import condSemibold from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-600-normal.woff?url';
import sansRegular from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url';
import sansMedium from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff?url';
import { loadArchive } from '@/features/map/archives';
import { boundary, manifest, programs, sites } from '@/integrations/publicData';
import type { PosterData } from './renderPoster';
import type { TileSource } from './tileData';
import type { FontBuffers, FontKey } from './typesetter';

const FONT_URLS: Record<FontKey, string> = {
  'cond-regular': condRegular,
  'cond-medium': condMedium,
  'cond-semibold': condSemibold,
  'cond-italic': condItalic,
  'sans-regular': sansRegular,
  'sans-medium': sansMedium,
  mono,
};

let fontsPromise: Promise<FontBuffers> | undefined;

export function loadPosterFonts(): Promise<FontBuffers> {
  fontsPromise ??= Promise.all(
    Object.entries(FONT_URLS).map(async ([key, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load the ${key} font (HTTP ${response.status})`);
      return [key, await response.arrayBuffer()] as const;
    }),
  ).then((entries) => Object.fromEntries(entries) as FontBuffers);
  fontsPromise.catch(() => (fontsPromise = undefined));
  return fontsPromise;
}

export async function loadPosterTiles(): Promise<TileSource> {
  const archive = await loadArchive('basemap');
  return { getTile: async (z, x, y) => (await archive.getZxy(z, x, y))?.data };
}

export const posterData: PosterData = {
  sites,
  programs,
  boundary,
  snapshotDate: manifest.snapshotDate,
  osmDataDate: manifest.basemap?.osmDataTime?.slice(0, 10) ?? null,
};
