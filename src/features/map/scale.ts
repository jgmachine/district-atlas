import { metersPerWorldUnit } from '@/lib/geo';

const FEET_PER_METER = 3.280839895;
const FEET_PER_MILE = 5280;

/** Ground metres per CSS pixel for a Web Mercator map with 512 px world tiles. */
export function metersPerPixel(latitude: number, zoom: number): number {
  return metersPerWorldUnit(latitude) / (512 * 2 ** zoom);
}

export type ScaleBar = { label: string; pixels: number; meters: number };

const NICE = [1, 2, 5];

function niceBelow(value: number): number {
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  let best = base;
  for (const n of NICE) if (n * base <= value) best = n * base;
  return best;
}

/**
 * A scale bar no longer than `maxPixels`, in miles or feet with a round number.
 * `metersPerUnit` is ground metres per layout unit (pixel on screen, point on paper).
 */
export function imperialScaleBar(metersPerUnit: number, maxPixels: number): ScaleBar {
  const maxFeet = metersPerUnit * maxPixels * FEET_PER_METER;
  if (maxFeet >= FEET_PER_MILE / 2) {
    const candidates = [0.5, ...[1, 2, 5, 10, 20, 50, 100]];
    const maxMiles = maxFeet / FEET_PER_MILE;
    const miles = candidates.filter((c) => c <= maxMiles).at(-1) ?? 0.5;
    const meters = (miles * FEET_PER_MILE) / FEET_PER_METER;
    return {
      label: miles === 0.5 ? '½ mile' : `${miles} ${miles === 1 ? 'mile' : 'miles'}`,
      pixels: meters / metersPerUnit,
      meters,
    };
  }
  const feet = niceBelow(maxFeet);
  const meters = feet / FEET_PER_METER;
  return { label: `${feet.toLocaleString('en-US')} ft`, pixels: meters / metersPerUnit, meters };
}

export function metricScaleBar(metersPerUnit: number, maxPixels: number): ScaleBar {
  const meters = niceBelow(metersPerUnit * maxPixels);
  return {
    label: meters >= 1000 ? `${meters / 1000} km` : `${meters} m`,
    pixels: meters / metersPerUnit,
    meters,
  };
}

/** Representative fraction for a printed map: 1 : n. */
export function representativeFraction(metersPerPoint: number): number {
  const metersPerInchOnPaper = metersPerPoint * 72;
  return metersPerInchOnPaper / 0.0254;
}
