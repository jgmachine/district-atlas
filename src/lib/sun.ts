/**
 * Where the sun is in the sky for a place and time. Used to light the 3D view from the
 * sun's real direction and to switch a wall display to its night theme after sunset.
 *
 * Standard low-precision solar position formulas (accurate to a fraction of a degree,
 * far more than lighting needs). No data files and no network.
 */
const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2_440_588;
const J2000 = 2_451_545;
const OBLIQUITY = RAD * 23.4397;

export type SunPosition = {
  /** Compass direction of the sun, degrees clockwise from north. */
  azimuth: number;
  /** Degrees above the horizon; negative when the sun is down. */
  altitude: number;
};

export function sunPosition(date: Date, latitude: number, longitude: number): SunPosition {
  const days = date.getTime() / DAY_MS - 0.5 + J1970 - J2000;
  const meanAnomaly = RAD * (357.5291 + 0.98560028 * days);
  const center =
    RAD *
    (1.9148 * Math.sin(meanAnomaly) +
      0.02 * Math.sin(2 * meanAnomaly) +
      0.0003 * Math.sin(3 * meanAnomaly));
  const eclipticLongitude = meanAnomaly + center + RAD * 102.9372 + Math.PI;
  const declination = Math.asin(Math.sin(OBLIQUITY) * Math.sin(eclipticLongitude));
  const rightAscension = Math.atan2(
    Math.sin(eclipticLongitude) * Math.cos(OBLIQUITY),
    Math.cos(eclipticLongitude),
  );
  const siderealTime = RAD * (280.16 + 360.9856235 * days) + RAD * longitude;
  const hourAngle = siderealTime - rightAscension;
  const phi = RAD * latitude;
  const altitude = Math.asin(
    Math.sin(phi) * Math.sin(declination) +
      Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle),
  );
  const fromSouth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi),
  );
  return { azimuth: (fromSouth / RAD + 180 + 360) % 360, altitude: altitude / RAD };
}

const COMPASS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
];

/** 135 → "south-east". */
export function compassWord(azimuth: number): string {
  return COMPASS[Math.round((((azimuth % 360) + 360) % 360) / 45) % 8]!;
}
