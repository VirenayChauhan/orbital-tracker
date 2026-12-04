const wrapDegrees = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** Approximate apparent Sun position (degrees) and GMST, valid for normal
 * satellite-tracking dates. The result is Earth-fixed, longitude east-positive.
 * Solar coordinates follow the standard low-precision Meeus/NOAA formulas;
 * GMST uses the conventional Julian-century polynomial. */
export function getSubsolarPosition(date: Date): { lat: number; lng: number } {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545.0) / 36525;
  const rad = Math.PI / 180;
  const meanLongitude = wrapDegrees(280.46646 + t * (36000.76983 + t * 0.0003032));
  const anomaly = wrapDegrees(357.52911 + t * (35999.05029 - 0.0001537 * t)) * rad;
  const equationOfCenter =
    (1.914602 - t * (0.004817 + 0.000014 * t)) * Math.sin(anomaly) +
    (0.019993 - 0.000101 * t) * Math.sin(2 * anomaly) +
    0.000289 * Math.sin(3 * anomaly);
  const omega = (125.04 - 1934.136 * t) * rad;
  const apparentLongitude =
    (meanLongitude + equationOfCenter - 0.00569 - 0.00478 * Math.sin(omega)) * rad;
  const meanObliquity =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - 0.001813 * t))) / 60) / 60;
  const obliquity = (meanObliquity + 0.00256 * Math.cos(omega)) * rad;
  const rightAscension =
    Math.atan2(Math.cos(obliquity) * Math.sin(apparentLongitude), Math.cos(apparentLongitude)) / rad;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(apparentLongitude)) / rad;
  const gmst = wrapDegrees(
    280.46061837 + 360.98564736629 * (jd - 2451545.0) +
      0.000387933 * t * t - t * t * t / 38710000,
  );
  return { lat: declination, lng: wrapDegrees(rightAscension - gmst + 180) - 180 };
}

/** Approximate cylindrical umbra, using a spherical Earth and WGS84 satellite
 * geodetic coordinates. A satellite on the Sun-facing side is never eclipsed. */
export function isSatelliteEclipsed(
  lat: number,
  lng: number,
  altitudeKm: number,
  sunLat: number,
  sunLng: number,
): boolean {
  const rad = Math.PI / 180;
  const phi = lat * rad;
  const lambda = lng * rad;
  const sunPhi = sunLat * rad;
  const sunLambda = sunLng * rad;
  const a = 6378.137;
  const e2 = 6.69437999014e-3;
  const sinPhi = Math.sin(phi);
  const n = a / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  // Standard Earth-fixed axes: x at 0° longitude, y east, z north.
  const x = (n + altitudeKm) * Math.cos(phi) * Math.cos(lambda);
  const y = (n + altitudeKm) * Math.cos(phi) * Math.sin(lambda);
  const z = (n * (1 - e2) + altitudeKm) * sinPhi;
  const sx = Math.cos(sunPhi) * Math.cos(sunLambda);
  const sy = Math.cos(sunPhi) * Math.sin(sunLambda);
  const sz = Math.sin(sunPhi);
  const projection = x * sx + y * sy + z * sz;
  return projection < 0 && x * x + y * y + z * z - projection * projection < a * a;
}
