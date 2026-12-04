import type { EciVec3 } from "satellite.js";

const WGS84_A_KM = 6378.137;
const WGS84_B_KM = 6356.7523142;
const WGS84_FLATTENING = (WGS84_A_KM - WGS84_B_KM) / WGS84_A_KM;
const WGS84_E2 =
  2 * WGS84_FLATTENING - WGS84_FLATTENING * WGS84_FLATTENING;

const TWO_PI = 2 * Math.PI;
const RAD_TO_DEG = 180 / Math.PI;
const MAX_ITERATIONS = 8;
const CONVERGENCE_RAD = 1e-11;

/**
 * Convert an ECI position to geodetic coordinates and write
 * `[latitudeDeg, longitudeDeg, altitudeKm]` into `target` at `offset`.
 *
 * This mirrors `satellite.js` `eciToGeodetic`, but stops the iterative
 * latitude solve as soon as it converges (typically 2–4 passes instead of
 * the library's fixed 20) and writes straight into the caller's buffer to
 * avoid a per-satellite result object.
 */
export function writeGeodeticPosition(
  eci: EciVec3<number>,
  gmst: number,
  target: Float32Array,
  offset: number,
): void {
  const radiusXY = Math.sqrt(eci.x * eci.x + eci.y * eci.y);

  let longitude = Math.atan2(eci.y, eci.x) - gmst;
  while (longitude < -Math.PI) {
    longitude += TWO_PI;
  }
  while (longitude > Math.PI) {
    longitude -= TWO_PI;
  }

  let latitude = Math.atan2(eci.z, radiusXY);

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
    const sinLatitude = Math.sin(latitude);
    const c = 1 / Math.sqrt(1 - WGS84_E2 * sinLatitude * sinLatitude);
    const nextLatitude = Math.atan2(
      eci.z + WGS84_A_KM * c * WGS84_E2 * sinLatitude,
      radiusXY,
    );

    if (Math.abs(nextLatitude - latitude) < CONVERGENCE_RAD) {
      latitude = nextLatitude;
      break;
    }
    latitude = nextLatitude;
  }

  const sinLatitude = Math.sin(latitude);
  const c = 1 / Math.sqrt(1 - WGS84_E2 * sinLatitude * sinLatitude);
  const altitudeKm = radiusXY / Math.cos(latitude) - WGS84_A_KM * c;

  target[offset] = latitude * RAD_TO_DEG;
  target[offset + 1] = longitude * RAD_TO_DEG;
  target[offset + 2] = altitudeKm;
}