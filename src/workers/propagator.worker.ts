/**
 * Off-main-thread SGP4 propagator.
 *
 * Responsibilities:
 *  - Parse the TLE catalog once (`twoline2satrec`).
 *  - Run the propagation loop (`propagate` + `eciToGeodetic`) on demand.
 *  - Return flat Float32Array position buffers, transferring ownership back
 *    to the main thread so no per-frame objects are cloned or retained.
 *
 * The main thread drives the cadence (and therefore play/pause/speed); this
 * worker never allocates a position array after warm-up unless the catalog
 * size changes.
 */

import { PropagatorEngine } from "@/lib/satellite/propagator-engine";
import type {
  TleRecord,
  WorkerErrorResponse,
  WorkerRequest,
  WorkerResponse,
} from "@/types/satellite";

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer: Transferable[]): void;
}

const workerScope = globalThis as unknown as WorkerScope;
const engine = new PropagatorEngine();

function post(message: WorkerResponse, transfer: Transferable[] = []): void {
  workerScope.postMessage(message, transfer);
}

function postError(requestId: number | null, error: unknown): void {
  const message =
    error instanceof Error ? error.message : "Unknown propagator error";
  const response: WorkerErrorResponse = { type: "error", requestId, message };
  post(response);
}

function handleInit(tles: readonly TleRecord[]): void {
  const catalog = engine.loadTles(tles);

  post(
    {
      type: "ready",
      count: catalog.count,
      names: catalog.names,
      noradIds: catalog.noradIds,
      regimes: catalog.regimes,
      periodsMinutes: catalog.periodsMinutes,
      inclinationsDeg: catalog.inclinationsDeg,
      parseMs: catalog.parseMs,
    },
    [
      catalog.noradIds.buffer,
      catalog.regimes.buffer,
      catalog.periodsMinutes.buffer,
      catalog.inclinationsDeg.buffer,
    ],
  );
}

function handlePropagate(
  requestId: number,
  timeMs: number,
  buffer: Float32Array,
): void {
  const startedAt = performance.now();
  const result = engine.propagate(timeMs, buffer);
  const computeMs = performance.now() - startedAt;

  post(
    {
      type: "positions",
      requestId,
      timeMs,
      count: result.count,
      buffer: result.buffer,
      selectedState: result.selectedState,
      computeMs,
    },
    [result.buffer.buffer],
  );
}

function handlePredict(
  requestId: number,
  satelliteIndex: number,
  startTimeMs: number,
  durationMinutes: number,
  stepSeconds: number,
  frame: "ground" | "inertial",
): void {
  const startedAt = performance.now();
  const result = engine.predict(
    satelliteIndex,
    startTimeMs,
    durationMinutes,
    stepSeconds,
    frame,
  );
  const computeMs = performance.now() - startedAt;

  post(
    {
      type: "prediction",
      requestId,
      satelliteIndex,
      startTimeMs,
      stepSeconds,
      count: result.count,
      buffer: result.buffer,
      computeMs,
    },
    [result.buffer.buffer],
  );
}

workerScope.onmessage = (event: MessageEvent<WorkerRequest>): void => {
  const request = event.data;

  try {
    switch (request.type) {
      case "init":
        handleInit(request.tles);
        break;
      case "select":
        engine.setSelected(request.satelliteIndex);
        break;
      case "propagate":
        handlePropagate(request.requestId, request.timeMs, request.buffer);
        break;
      case "predict":
        handlePredict(
          request.requestId,
          request.satelliteIndex,
          request.startTimeMs,
          request.durationMinutes,
          request.stepSeconds,
          request.frame,
        );
        break;
      default:
        postError(null, new Error("Unknown worker request"));
    }
  } catch (error) {
    const requestId =
      request.type === "propagate" || request.type === "predict"
        ? request.requestId
        : null;
    postError(requestId, error);
  }
};