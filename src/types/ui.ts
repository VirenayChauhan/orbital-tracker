import type { OrbitalRegime, TleSource } from "@/types/satellite";

export type TleLinkStatus = "live" | "cached" | "fallback";

/** Client-side catalog metadata returned by the worker's `ready` message. */
export interface SatelliteCatalog {
  count: number;
  names: string[];
  noradIds: Uint32Array;
  /** One REGIME_CODE per satellite. */
  regimes: Uint8Array;
  /** Per-object Keplerian details derived from the TLE. */
  periodsMinutes: Float32Array;
  inclinationsDeg: Float32Array;
  source: TleSource;
  fetchedAt: string;
  linkStatus: TleLinkStatus;
}

export type RegimeVisibility = Record<OrbitalRegime, boolean>;

export type RegimeCounts = Record<OrbitalRegime, number>;

export interface SelectedSatelliteMeta {
  index: number;
  name: string;
  noradId: number;
  regime: OrbitalRegime;
  periodMinutes: number;
  inclinationDeg: number;
}

export interface PredictionFrame {
  satelliteIndex: number;
  regime: OrbitalRegime;
  /** Flat [lat, lng, altKm] triplets, transferred from the worker. */
  buffer: Float32Array;
  count: number;
}

export interface TelemetrySnapshot {
  fps: number;
  computeMs: number;
}