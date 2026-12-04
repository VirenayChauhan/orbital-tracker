/**
 * Shared domain types for Orbital Tracker.
 *
 * This module is imported by the Route Handler, the Web Worker, and the
 * client UI. It must stay free of runtime dependencies so it is safe to use
 * in every environment (Node, browser main thread, worker).
 */

export const ORBITAL_REGIMES = ["LEO", "MEO", "GEO"] as const;

export type OrbitalRegime = (typeof ORBITAL_REGIMES)[number];

/** Compact numeric encoding used in the worker's transferable regime buffer. */
export const REGIME_CODE: Record<OrbitalRegime, number> = {
  LEO: 0,
  MEO: 1,
  GEO: 2,
};

export const REGIME_BY_CODE: readonly OrbitalRegime[] = ["LEO", "MEO", "GEO"];

export interface TleRecord {
  /** Human readable object name (line 0 of a three-line TLE). */
  name: string;
  /** TLE line 1. */
  line1: string;
  /** TLE line 2. */
  line2: string;
  /** NORAD catalog id parsed from line 1. */
  noradId: number;
}

export type TleSource = "celestrak" | "fallback";

export interface TleApiResponse {
  source: TleSource;
  /** ISO-8601 timestamp of when the payload was produced. */
  fetchedAt: string;
  count: number;
  satellites: TleRecord[];
}

export interface SelectedSatelliteState {
  index: number;
  name: string;
  noradId: number;
  regime: OrbitalRegime;
  latitude: number;
  longitude: number;
  altitudeKm: number;
  velocityKmS: number;
}

/* ------------------------------------------------------------------ */
/* Worker protocol                                                     */
/* ------------------------------------------------------------------ */

export interface WorkerInitRequest {
  type: "init";
  tles: TleRecord[];
}

export interface WorkerPropagateRequest {
  type: "propagate";
  requestId: number;
  /** Simulation time in epoch milliseconds (UTC). */
  timeMs: number;
  /**
   * Recycled position buffer handed back to the worker (ping-pong).
   * Layout: [lat, lng, alt] * count. Transferred, not cloned.
   */
  buffer: Float32Array;
}

export interface WorkerSelectRequest {
  type: "select";
  satelliteIndex: number | null;
}

export type PredictionFrameMode = "ground" | "inertial";

export interface WorkerPredictRequest {
  type: "predict";
  requestId: number;
  satelliteIndex: number;
  startTimeMs: number;
  durationMinutes: number;
  stepSeconds: number;
  /** Ground track, or an inertial orbit ring using a fixed GMST. */
  frame: PredictionFrameMode;
}

export type WorkerRequest =
  | WorkerInitRequest
  | WorkerPropagateRequest
  | WorkerSelectRequest
  | WorkerPredictRequest;

export interface WorkerReadyResponse {
  type: "ready";
  count: number;
  names: string[];
  noradIds: Uint32Array;
  /** One REGIME_CODE per satellite. */
  regimes: Uint8Array;
  /** Orbital period and inclination derived from each TLE. */
  periodsMinutes: Float32Array;
  inclinationsDeg: Float32Array;
  parseMs: number;
}

export interface WorkerPositionsResponse {
  type: "positions";
  requestId: number;
  timeMs: number;
  count: number;
  /** Layout: [lat, lng, alt] * count. Transferred, not cloned. */
  buffer: Float32Array;
  selectedState: SelectedSatelliteState | null;
  /** Wall-clock time spent inside the SGP4 loop, in milliseconds. */
  computeMs: number;
}

export interface WorkerPredictionResponse {
  type: "prediction";
  requestId: number;
  satelliteIndex: number;
  startTimeMs: number;
  stepSeconds: number;
  count: number;
  /** Layout: [lat, lng, alt] * count. Transferred, not cloned. */
  buffer: Float32Array;
  computeMs: number;
}

export interface WorkerErrorResponse {
  type: "error";
  requestId: number | null;
  message: string;
}

export type WorkerResponse =
  | WorkerReadyResponse
  | WorkerPositionsResponse
  | WorkerPredictionResponse
  | WorkerErrorResponse;