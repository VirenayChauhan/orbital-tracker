import type { OrbitalRegime } from "@/types/satellite";

/** CelesTrak active-satellite feed (three-line TLE format). */
export const CELESTRAK_ACTIVE_TLE_URL =
  "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle";

/** Two hours — matches the `next: { revalidate: 7200 }` contract. */
export const TLE_REVALIDATE_SECONDS = 7200;

export const CELESTRAK_FETCH_TIMEOUT_MS = 20_000;

/** Guard against CelesTrak returning an error page or a truncated payload. */
export const MIN_VALID_TLE_COUNT = 100;

/** Number of float32 values per satellite in position buffers. */
export const POSITION_COMPONENTS = 3;

export const LEO_MAX_ALTITUDE_KM = 2_000;
export const MEO_MAX_ALTITUDE_KM = 35_000;

export const REGIME_COLORS: Record<OrbitalRegime, string> = {
  LEO: "#38bdf8",
  MEO: "#fbbf24",
  GEO: "#e879f9",
};

export const PREDICTION_DURATION_MINUTES = 100;
export const PREDICTION_STEP_SECONDS = 60;

/**
 * MEO/GEO ground tracks are either very long or effectively stationary.
 * Request one full day in an inertial (fixed-GMST) frame so their orbital
 * path is visible as a complete ring around the globe.
 */
export const ORBIT_PATH_DURATION_MINUTES = 1440;
export const ORBIT_PATH_STEP_SECONDS = 300;

export const SPEED_OPTIONS = [1, 10, 100, 500] as const;
export type SpeedMultiplier = (typeof SPEED_OPTIONS)[number];

/** Mean Earth radius used by globe.gl for altitude unit conversion. */
export const GLOBE_RADIUS_KM = 6371;

/** WGS-72 constants used by SGP4. */
export const EARTH_RADIUS_KM = 6378.137;
export const EARTH_MU_KM3_S2 = 398600.4418;