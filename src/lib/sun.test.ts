import { describe, expect, it } from 'vitest';
import { compassWord, sunPosition } from './sun';

const PLACE = { latitude: 38.5816, longitude: -121.4944 };
const at = (iso: string) => sunPosition(new Date(iso), PLACE.latitude, PLACE.longitude);

describe('sunPosition', () => {
  it('puts the midsummer noon sun due south at 90 - latitude + 23.44 degrees', () => {
    // Solar noon there on the June solstice is about 20:08 UTC.
    const sun = at('2026-06-21T20:07:40Z');
    expect(sun.altitude).toBeCloseTo(90 - PLACE.latitude + 23.44, 0);
    expect(Math.abs(sun.azimuth - 180)).toBeLessThan(2);
  });

  it('puts the midwinter noon sun low in the south', () => {
    const sun = at('2026-12-21T20:04:40Z');
    expect(sun.altitude).toBeCloseTo(90 - PLACE.latitude - 23.44, 0);
    expect(Math.abs(sun.azimuth - 180)).toBeLessThan(2);
  });

  it('has the sun in the east in the morning and the west in the evening', () => {
    expect(at('2026-09-22T15:00:00Z').azimuth).toBeLessThan(180); // 8 am PDT
    expect(at('2026-09-22T15:00:00Z').altitude).toBeGreaterThan(0);
    expect(at('2026-09-23T00:00:00Z').azimuth).toBeGreaterThan(180); // 5 pm PDT
  });

  it('has the sun below the horizon at local midnight', () => {
    expect(at('2026-12-04T08:00:00Z').altitude).toBeLessThan(-30);
  });
});

describe('compassWord', () => {
  it('names the eight directions', () => {
    expect(compassWord(0)).toBe('north');
    expect(compassWord(135)).toBe('south-east');
    expect(compassWord(350)).toBe('north');
    expect(compassWord(-90)).toBe('west');
  });
});
