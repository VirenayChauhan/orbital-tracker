import { GLOBE_RADIUS_KM } from "@/lib/constants";

/** Convert kilometres above the ellipsoid to globe.gl radius units. */
export function altitudeToGlobeUnits(altitudeKm: number): number {
  return altitudeKm / GLOBE_RADIUS_KM;
}

/**
 * Angular radius in degrees of the ground footprint visible from a given
 * altitude (the Earth-central angle to the horizon).
 */
export function footprintRadiusDegrees(altitudeKm: number): number {
  const safeAltitudeKm = Math.max(0, altitudeKm);
  const ratio = GLOBE_RADIUS_KM / (GLOBE_RADIUS_KM + safeAltitudeKm);
  const centralAngle = Math.acos(Math.min(1, Math.max(-1, ratio)));
  return (centralAngle * 180) / Math.PI;
}