"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";

import type { TelemetrySnapshot } from "@/types/ui";

/**
 * Measures main-thread rAF rate and mirrors the worker's latest SGP4 compute
 * time into a ref. The badge reads the ref imperatively, so this hook never
 * triggers React re-renders.
 */
export function useTelemetry(
  workerComputeMsRef: MutableRefObject<number>,
): MutableRefObject<TelemetrySnapshot> {
  const telemetryRef = useRef<TelemetrySnapshot>({ fps: 0, computeMs: 0 });

  useEffect(() => {
    let animationFrame = 0;
    let frames = 0;
    let windowStart = performance.now();

    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - windowStart;

      if (elapsed >= 500) {
        telemetryRef.current.fps = Math.round((frames * 1000) / elapsed);
        telemetryRef.current.computeMs = workerComputeMsRef.current;
        frames = 0;
        windowStart = now;
      }

      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [workerComputeMsRef]);

  return telemetryRef;
}