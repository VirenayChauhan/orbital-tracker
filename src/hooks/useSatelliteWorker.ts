"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";

import {
  ORBIT_PATH_DURATION_MINUTES,
  ORBIT_PATH_STEP_SECONDS,
  PREDICTION_DURATION_MINUTES,
  PREDICTION_STEP_SECONDS,
} from "@/lib/constants";
import {
  loadTleDataWithStatus,
  type TleCacheState,
} from "@/lib/tle/cache";
import {
  REGIME_BY_CODE,
  type SelectedSatelliteState,
  type TleSource,
  type WorkerRequest,
  type WorkerResponse,
} from "@/types/satellite";
import type {
  PredictionFrame,
  SatelliteCatalog,
  TleLinkStatus,
} from "@/types/ui";

export type TrackerStatus = "loading" | "ready" | "error";

export interface SatelliteWorkerApi {
  status: TrackerStatus;
  errorMessage: string | null;
  catalog: SatelliteCatalog | null;
  positionsRef: MutableRefObject<Float32Array | null>;
  frameVersionRef: MutableRefObject<number>;
  selectedStateRef: MutableRefObject<SelectedSatelliteState | null>;
  computeMsRef: MutableRefObject<number>;
  predictionRef: MutableRefObject<PredictionFrame | null>;
  predictionVersionRef: MutableRefObject<number>;
  selectedIndexRef: MutableRefObject<number | null>;
  requestPropagation: (timeMs: number) => void;
  requestPrediction: (satelliteIndex: number, startTimeMs: number) => void;
  selectSatellite: (
    satelliteIndex: number | null,
    startTimeMs: number,
  ) => void;
}

/**
 * Owns the propagator worker, the TLE catalog, and the ping-pong position
 * buffers. Continuous data lives in refs so React never re-renders for
 * per-frame satellite motion.
 */
export function useSatelliteWorker(): SatelliteWorkerApi {
  const [status, setStatus] = useState<TrackerStatus>("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<SatelliteCatalog | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const catalogRef = useRef<SatelliteCatalog | null>(null);
  const sourceRef = useRef<{
    source: TleSource;
    fetchedAt: string;
    cacheState: TleCacheState;
  } | null>(null);

  const positionsRef = useRef<Float32Array | null>(null);
  const frameVersionRef = useRef(0);
  const selectedStateRef = useRef<SelectedSatelliteState | null>(null);
  const computeMsRef = useRef(0);
  const predictionRef = useRef<PredictionFrame | null>(null);
  const predictionVersionRef = useRef(0);
  const selectedIndexRef = useRef<number | null>(null);

  const latestFrameRef = useRef<{
    buffer: Float32Array;
    timeMs: number;
  } | null>(null);
  const bufferPoolRef = useRef<Float32Array[]>([]);
  const inFlightRef = useRef(false);
  const propagateRequestIdRef = useRef(0);
  const predictionRequestIdRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const worker = new Worker(
      new URL("../workers/propagator.worker.ts", import.meta.url),
      { type: "module" },
    );
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      if (cancelled) {
        return;
      }

      const message = event.data;

      switch (message.type) {
        case "ready": {
          const source = sourceRef.current;
          const linkStatus: TleLinkStatus =
            source?.source === "celestrak"
              ? source.cacheState === "cache"
                ? "cached"
                : "live"
              : "fallback";
          const nextCatalog: SatelliteCatalog = {
            count: message.count,
            names: message.names,
            noradIds: message.noradIds,
            regimes: message.regimes,
            periodsMinutes: message.periodsMinutes,
            inclinationsDeg: message.inclinationsDeg,
            source: source?.source ?? "fallback",
            fetchedAt: source?.fetchedAt ?? new Date().toISOString(),
            linkStatus,
          };

          catalogRef.current = nextCatalog;
          bufferPoolRef.current = [
            new Float32Array(message.count * 3),
            new Float32Array(message.count * 3),
          ];
          setCatalog(nextCatalog);
          setStatus("ready");
          break;
        }
        case "positions": {
          inFlightRef.current = false;

          const previousFrame = latestFrameRef.current;
          latestFrameRef.current = {
            buffer: message.buffer,
            timeMs: message.timeMs,
          };
          if (previousFrame) {
            bufferPoolRef.current.push(previousFrame.buffer);
          }

          positionsRef.current = message.buffer;
          frameVersionRef.current += 1;
          computeMsRef.current = message.computeMs;

          if (message.selectedState) {
            selectedStateRef.current = message.selectedState;
          }
          break;
        }
        case "prediction": {
          if (
            message.requestId !== predictionRequestIdRef.current ||
            message.satelliteIndex !== selectedIndexRef.current
          ) {
            break;
          }

          const currentCatalog = catalogRef.current;
          const regime = currentCatalog
            ? (REGIME_BY_CODE[currentCatalog.regimes[message.satelliteIndex]] ??
              "LEO")
            : "LEO";

          predictionRef.current = {
            satelliteIndex: message.satelliteIndex,
            regime,
            buffer: message.buffer,
            count: message.count,
          };
          predictionVersionRef.current += 1;
          break;
        }
        case "error":
          inFlightRef.current = false;
          setErrorMessage(message.message);
          setStatus("error");
          break;
      }
    };

    worker.onerror = (event: ErrorEvent) => {
      if (cancelled) {
        return;
      }
      setErrorMessage(event.message || "Propagator worker failed");
      setStatus("error");
    };

    loadTleDataWithStatus()
      .then(({ payload, cacheState }) => {
        if (cancelled) {
          return;
        }
        sourceRef.current = {
          source: payload.source,
          fetchedAt: payload.fetchedAt,
          cacheState,
        };
        const request: WorkerRequest = {
          type: "init",
          tles: payload.satellites,
        };
        worker.postMessage(request);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setErrorMessage(
          error instanceof Error ? error.message : "Failed to load TLE data",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const requestPropagation = useCallback((timeMs: number) => {
    const worker = workerRef.current;
    if (!worker || inFlightRef.current) {
      return;
    }

    const buffer = bufferPoolRef.current.pop();
    if (!buffer) {
      return;
    }

    inFlightRef.current = true;
    const request: WorkerRequest = {
      type: "propagate",
      requestId: ++propagateRequestIdRef.current,
      timeMs,
      buffer,
    };
    worker.postMessage(request, [buffer.buffer]);
  }, []);

  const requestPrediction = useCallback(
    (satelliteIndex: number, startTimeMs: number) => {
      const worker = workerRef.current;
      if (!worker || !catalogRef.current) {
        return;
      }

      const regime =
        REGIME_BY_CODE[catalogRef.current.regimes[satelliteIndex]] ?? "LEO";
      const useOrbitRing = regime === "MEO" || regime === "GEO";

      const request: WorkerRequest = {
        type: "predict",
        requestId: ++predictionRequestIdRef.current,
        satelliteIndex,
        startTimeMs,
        durationMinutes: useOrbitRing
          ? ORBIT_PATH_DURATION_MINUTES
          : PREDICTION_DURATION_MINUTES,
        stepSeconds: useOrbitRing
          ? ORBIT_PATH_STEP_SECONDS
          : PREDICTION_STEP_SECONDS,
        frame: useOrbitRing ? "inertial" : "ground",
      };
      worker.postMessage(request);
    },
    [],
  );

  const selectSatellite = useCallback(
    (satelliteIndex: number | null, startTimeMs: number) => {
      selectedIndexRef.current = satelliteIndex;

      const selectRequest: WorkerRequest = {
        type: "select",
        satelliteIndex,
      };
      workerRef.current?.postMessage(selectRequest);

      if (satelliteIndex === null) {
        selectedStateRef.current = null;
        predictionRef.current = null;
        predictionVersionRef.current += 1;
        return;
      }

      const currentCatalog = catalogRef.current;
      const positions = positionsRef.current;
      const previousState = selectedStateRef.current;
      selectedStateRef.current = null;

      if (currentCatalog && positions) {
        const offset = satelliteIndex * 3;
        const latitude = positions[offset];
        const longitude = positions[offset + 1];
        const altitudeKm = positions[offset + 2];

        if (
          Number.isFinite(latitude) &&
          Number.isFinite(longitude) &&
          Number.isFinite(altitudeKm)
        ) {
          selectedStateRef.current = {
            index: satelliteIndex,
            name:
              currentCatalog.names[satelliteIndex] ??
              `NORAD ${currentCatalog.noradIds[satelliteIndex]}`,
            noradId: currentCatalog.noradIds[satelliteIndex] ?? 0,
            regime:
              REGIME_BY_CODE[currentCatalog.regimes[satelliteIndex]] ?? "LEO",
            latitude,
            longitude,
            altitudeKm,
            velocityKmS:
              previousState?.index === satelliteIndex
                ? previousState.velocityKmS
                : 0,
          };
        }
      }

      requestPrediction(satelliteIndex, startTimeMs);
    },
    [requestPrediction],
  );

  return {
    status,
    errorMessage,
    catalog,
    positionsRef,
    frameVersionRef,
    selectedStateRef,
    computeMsRef,
    predictionRef,
    predictionVersionRef,
    selectedIndexRef,
    requestPropagation,
    requestPrediction,
    selectSatellite,
  };
}