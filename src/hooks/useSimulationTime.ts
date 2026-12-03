"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";

import type { SpeedMultiplier } from "@/lib/constants";

export interface SimulationClock {
  isPlaying: boolean;
  speed: SpeedMultiplier;
  /** True only while the clock is synchronized to wall-clock UTC. */
  isLive: boolean;
  /** Current simulation time in epoch milliseconds (UTC). */
  simTimeRef: MutableRefObject<number>;
  togglePlay: () => void;
  setSpeed: (speed: SpeedMultiplier) => void;
  resetToLive: () => void;
}

/**
 * Owns the simulation timeline without re-rendering on every tick.
 *
 * The current time is written to `simTimeRef` inside a rAF loop; consumers
 * read it imperatively. React state only changes for play/pause and speed.
 */
export function useSimulationTime(): SimulationClock {
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeedState] = useState<SpeedMultiplier>(1);
  const [isLive, setIsLive] = useState(true);
  const isLiveRef = useRef(true);

  const updateLive = useCallback((nextLive: boolean) => {
    if (isLiveRef.current === nextLive) {
      return;
    }
    isLiveRef.current = nextLive;
    setIsLive(nextLive);
  }, []);

  const simTimeRef = useRef(Date.now());
  const baseSimTimeRef = useRef(simTimeRef.current);
  const baseRealTimeRef = useRef(performance.now());
  const playingRef = useRef(true);
  const speedRef = useRef<SpeedMultiplier>(1);

  useEffect(() => {
    let animationFrame = 0;

    const tick = () => {
      simTimeRef.current = playingRef.current
        ? baseSimTimeRef.current +
          (performance.now() - baseRealTimeRef.current) * speedRef.current
        : baseSimTimeRef.current;
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, []);

  const readCurrentTime = useCallback((): number => {
    return playingRef.current
      ? baseSimTimeRef.current +
          (performance.now() - baseRealTimeRef.current) * speedRef.current
      : baseSimTimeRef.current;
  }, []);

  const togglePlay = useCallback(() => {
    const current = readCurrentTime();
    baseSimTimeRef.current = current;
    baseRealTimeRef.current = performance.now();
    playingRef.current = !playingRef.current;
    simTimeRef.current = current;
    setIsPlaying(playingRef.current);
    // Pausing or resuming a warped clock no longer matches wall-clock UTC.
    updateLive(false);
  }, [readCurrentTime, updateLive]);

  const setSpeed = useCallback(
    (nextSpeed: SpeedMultiplier) => {
      const current = readCurrentTime();
      baseSimTimeRef.current = current;
      baseRealTimeRef.current = performance.now();
      speedRef.current = nextSpeed;
      simTimeRef.current = current;
      setSpeedState(nextSpeed);
      if (nextSpeed !== 1) {
        updateLive(false);
      }
    },
    [readCurrentTime, updateLive],
  );

  const resetToLive = useCallback(() => {
    const now = Date.now();
    baseSimTimeRef.current = now;
    baseRealTimeRef.current = performance.now();
    simTimeRef.current = now;
    speedRef.current = 1;
    playingRef.current = true;
    setSpeedState(1);
    setIsPlaying(true);
    updateLive(true);
  }, [updateLive]);

  return {
    isPlaying,
    speed,
    isLive,
    simTimeRef,
    togglePlay,
    setSpeed,
    resetToLive,
  };
}