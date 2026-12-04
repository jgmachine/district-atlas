import { describe, expect, it } from 'vitest';
import { boxForColumns, findEmblem, squareCrop, type Pixels } from './emblem';

/** A transparent canvas with opaque rectangles painted on it: [x, y, width, height]. */
function canvas(width: number, height: number, blocks: [number, number, number, number][]): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (const [bx, by, bw, bh] of blocks)
    for (let y = by; y < by + bh; y++)
      for (let x = bx; x < bx + bw; x++) data.set([10, 20, 30, 255], (y * width + x) * 4);
  return { width, height, data };
}

describe('findEmblem', () => {
  it('finds the block on the left and stops at the gap before the lettering', () => {
    // An emblem 40 wide, a 12 px gap, then "letters" with 2 px gaps between them.
    const logo = canvas(300, 60, [
      [10, 8, 40, 44],
      [62, 20, 18, 22],
      [82, 20, 18, 22],
      [102, 20, 60, 22],
    ]);
    expect(findEmblem(logo)).toEqual({ x: 10, y: 8, width: 40, height: 44 });
  });

  it('keeps an emblem whole when it has narrow gaps of its own', () => {
    const logo = canvas(300, 60, [
      [10, 8, 18, 44],
      [30, 8, 20, 44],
      [70, 20, 100, 22],
    ]);
    expect(findEmblem(logo)).toEqual({ x: 10, y: 8, width: 40, height: 44 });
  });

  it('gives up when there is no emblem-then-gap layout', () => {
    expect(findEmblem(canvas(300, 60, [[10, 20, 280, 22]]))).toBeNull(); // lettering only
    expect(findEmblem(canvas(300, 60, []))).toBeNull(); // nothing at all
    expect(findEmblem(canvas(300, 60, [[10, 0, 8, 60]]))).toBeNull(); // a thin rule
  });
});

describe('boxForColumns and squareCrop', () => {
  const logo = canvas(200, 50, [
    [20, 10, 30, 20],
    [52, 5, 100, 40],
  ]);

  it('trims a hand-set column range to what is visible inside it', () => {
    expect(boxForColumns(logo, 18, 49)).toEqual({ x: 18, y: 10, width: 32, height: 20 });
    expect(boxForColumns(logo, 0, 10)).toBeNull();
  });

  it('centres the crop on a transparent square', () => {
    const square = squareCrop(logo, { x: 20, y: 10, width: 30, height: 20 }, 0);
    expect([square.width, square.height]).toEqual([30, 30]);
    const alpha = (x: number, y: number) => square.data[(y * square.width + x) * 4 + 3];
    expect(alpha(15, 2)).toBe(0); // above the emblem
    expect(alpha(15, 15)).toBe(255); // inside it
    expect(alpha(15, 28)).toBe(0); // below it
  });
});
