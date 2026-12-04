/**
 * Cuts the emblem out of a school's header logo.
 *
 * The header logos are wide: an emblem (mascot or seal) on the left, then the school's
 * name in type. A map badge or a small tile only has room for the emblem, so this finds
 * it: the first block of non-transparent columns, ending at the gap before the lettering.
 * Works on raw RGBA pixels, so it can be tested without any image files.
 */

export type Pixels = { width: number; height: number; data: Uint8Array };
export type Box = { x: number; y: number; width: number; height: number };

const VISIBLE_ALPHA = 24;

function columnIsEmpty(image: Pixels, x: number): boolean {
  for (let y = 0; y < image.height; y++)
    if (image.data[(y * image.width + x) * 4 + 3]! > VISIBLE_ALPHA) return false;
  return true;
}

/**
 * The emblem's bounding box, or null when the picture has no clear emblem-then-gap
 * layout (in which case the whole logo should be used, or the crop set by hand).
 */
export function findEmblem(
  image: Pixels,
  minGap = Math.max(4, Math.round(image.width * 0.012)),
): Box | null {
  let start = 0;
  while (start < image.width && columnIsEmpty(image, start)) start++;
  if (start >= image.width) return null;
  let end = start;
  let gap = 0;
  for (let x = start; x < image.width; x++) {
    if (columnIsEmpty(image, x)) {
      gap++;
      if (gap >= minGap) break;
    } else {
      gap = 0;
      end = x;
    }
  }
  const box = boxForColumns(image, start, end);
  if (!box) return null;
  // An emblem is roughly as wide as it is tall. Anything else is lettering or the whole logo.
  const shape = box.width / box.height;
  if (shape < 0.45 || shape > 2.4 || box.width > image.width * 0.6) return null;
  return box;
}

/** The box around everything visible between two columns (inclusive), trimmed top and bottom. */
export function boxForColumns(image: Pixels, first: number, last: number): Box | null {
  const start = Math.max(0, first);
  const end = Math.min(image.width - 1, last);
  let top = image.height;
  let bottom = -1;
  for (let y = 0; y < image.height; y++)
    for (let x = start; x <= end; x++)
      if (image.data[(y * image.width + x) * 4 + 3]! > VISIBLE_ALPHA) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        break;
      }
  if (bottom < top) return null;
  return { x: start, y: top, width: end - start + 1, height: bottom - top + 1 };
}

/** Copies a box out of an image onto a transparent square with a little breathing room. */
export function squareCrop(image: Pixels, box: Box, padding = 0.06): Pixels {
  const side = Math.round(Math.max(box.width, box.height) * (1 + padding * 2));
  const data = new Uint8Array(side * side * 4);
  const offsetX = Math.floor((side - box.width) / 2);
  const offsetY = Math.floor((side - box.height) / 2);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * image.width + box.x) * 4;
    data.set(image.data.subarray(from, from + box.width * 4), ((offsetY + y) * side + offsetX) * 4);
  }
  return { width: side, height: side, data };
}
