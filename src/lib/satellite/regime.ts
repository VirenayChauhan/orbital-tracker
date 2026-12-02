import {
  EARTH_MU_KM3_S2,
  EARTH_RADIUS_KM,
  LEO_MAX_ALTITUDE_KM,
  MEO_MAX_ALTITUDE_KM,
} from "@/lib/constants";
import { REGIME_CODE, type OrbitalRegime } from "@/types/satellite";

/** Classify an altitude (km) into an orbital regime. */
export function regimeFromAltitude(altitudeKm: number): OrbitalRegime {
  if (!Number.isFinite(altitudeKm) || altitudeKm < LEO_MAX_ALTITUDE_KM) {
    return "LEO";
  }
  if (altitudeKm <= MEO_MAX_ALTITUDE_KM) {
    return "MEO";
  }
  return "GEO";
}

export function regimeCodeFromAltitude(altitudeKm: number): number {
  return REGIME_CODE[regimeFromAltitude(altitudeKm)];
}

/**
 * Classify from SGP4 mean motion (radians per minute, as exposed by
 * satellite.js `satrec.no`). This avoids an extra propagation pass during
 * worker initialisation.
 */
export function regimeFromMeanMotion(meanMotionRadPerMinute: number): OrbitalRegime {
  if (
    !Number.isFinite(meanMotionRadPerMinute) ||
    meanMotionRadPerMinute <= 0
  ) {
    return "LEO";
  }

  const meanMotionRadPerSecond = meanMotionRadPerMinute / 60;
  const semiMajorAxisKm = Math.cbrt(
    EARTH_MU_KM3_S2 / meanMotionRadPerSecond ** 2,
  );

  return regimeFromAltitude(semiMajorAxisKm - EARTH_RADIUS_KM);
}

export function regimeCodeFromMeanMotion(
  meanMotionRadPerMinute: number,
): number {
  return REGIME_CODE[regimeFromMeanMotion(meanMotionRadPerMinute)];
}