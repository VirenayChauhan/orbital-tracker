import {
  ORBIT_PATH_STEP_SECONDS,
  PREDICTION_DURATION_MINUTES,
  PREDICTION_STEP_SECONDS,
} from "@/lib/constants";
import type { OrbitalRegime, PredictionFrameMode } from "@/types/satellite";

/** Plan one TLE-derived orbital period, with bounded worker and render cost. */
export function predictionPlan(regime: OrbitalRegime, periodMinutes: number) {
  const durationMinutes = Number.isFinite(periodMinutes) && periodMinutes > 0
    ? periodMinutes
    : regime === "LEO" ? PREDICTION_DURATION_MINUTES : 1440;
  const targetStep = regime === "LEO"
    ? PREDICTION_STEP_SECONDS
    : ORBIT_PATH_STEP_SECONDS;
  const steps = Math.max(96, Math.min(288, Math.ceil(durationMinutes * 60 / targetStep)));
  return {
    durationMinutes,
    stepSeconds: durationMinutes * 60 / steps,
    frame: (regime === "LEO" ? "ground" : "inertial") as PredictionFrameMode,
  };
}
