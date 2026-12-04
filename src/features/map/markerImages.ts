/**
 * Square markers are drawn on demand into small canvases. The image id carries the
 * colours ("marker:square:<fill>:<outline>"), so a new theme simply asks for new ids
 * and nothing has to be regenerated or tracked.
 */
import type { Map as MapLibreMap } from 'maplibre-gl';

const PIXEL_RATIO = 4;
const LOGICAL_SIZE = 20;

/** Image ids look like "marker:square:<fill>:<outline>". */
export const SQUARE_MARKER_PREFIX = 'marker:square:';

function drawSquare(fill: string, outline: string): ImageData | null {
  const size = LOGICAL_SIZE * PIXEL_RATIO;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const inset = 3.5 * PIXEL_RATIO;
  const side = size - inset * 2;
  ctx.beginPath();
  ctx.roundRect(inset, inset, side, side, 1.5 * PIXEL_RATIO);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.75 * PIXEL_RATIO;
  ctx.strokeStyle = outline;
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

/** Site logos are added as "logo:<siteId>", drawn to fit a square of this many CSS pixels. */
export const LOGO_IMAGE_PREFIX = 'logo:';
export const LOGO_IMAGE_SIZE = 32;
const LOGO_PIXEL_RATIO = 3;

/**
 * Draws a loaded logo, scaled to fit and centred, into a map image. Returns false when
 * the picture cannot be read (for example a file that is not an image after all).
 */
const logoPictures = new Map<string, HTMLImageElement>();

/** Makes a loaded logo available to the map; the image itself is drawn when a style asks for it. */
export function registerLogoPicture(siteId: string, picture: HTMLImageElement): void {
  logoPictures.set(siteId, picture);
}

function addLogoImage(map: MapLibreMap, siteId: string, picture: HTMLImageElement): boolean {
  const id = `${LOGO_IMAGE_PREFIX}${siteId}`;
  if (map.hasImage(id)) return true;
  const size = LOGO_IMAGE_SIZE * LOGO_PIXEL_RATIO;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const width = picture.naturalWidth || size;
  const height = picture.naturalHeight || size;
  if (!ctx) return false;
  // Keep the logo inside the inscribed circle of the square, so the disc never clips it.
  const fit = (size * 0.86) / Math.max(width, height);
  try {
    ctx.drawImage(
      picture,
      (size - width * fit) / 2,
      (size - height * fit) / 2,
      width * fit,
      height * fit,
    );
    map.addImage(id, ctx.getImageData(0, 0, size, size), { pixelRatio: LOGO_PIXEL_RATIO });
    return true;
  } catch {
    return false;
  }
}

/**
 * A transparent image the size of a marker. A symbol layer draws it over every site
 * so that names (of sites, streets and places) are kept off the markers; circle
 * layers on their own do not take part in MapLibre's label collision.
 */
export const BLOCKER_IMAGE = 'marker:blocker';
const BLOCKER_SIZE = 16;

export function installMarkerImages(map: MapLibreMap): void {
  map.setMissingStyleImageResolver((id) => {
    if (id === BLOCKER_IMAGE) {
      if (!map.hasImage(id))
        map.addImage(id, {
          width: BLOCKER_SIZE,
          height: BLOCKER_SIZE,
          data: new Uint8Array(BLOCKER_SIZE * BLOCKER_SIZE * 4),
        });
      return;
    }
    if (id.startsWith(LOGO_IMAGE_PREFIX)) {
      const siteId = id.slice(LOGO_IMAGE_PREFIX.length);
      const picture = logoPictures.get(siteId);
      if (picture) addLogoImage(map, siteId, picture);
      return;
    }
    const match = /^marker:square:(#[0-9a-fA-F]{3,8}):(#[0-9a-fA-F]{3,8})$/.exec(id);
    if (!match || map.hasImage(id)) return;
    const image = drawSquare(match[1]!, match[2]!);
    if (image) map.addImage(id, image, { pixelRatio: PIXEL_RATIO });
  });
}
