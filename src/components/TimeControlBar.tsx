"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import { PauseIcon, PlayIcon, ResetIcon } from "@/components/icons";
import { SPEED_OPTIONS, type SpeedMultiplier } from "@/lib/constants";

interface TimeControlBarProps {
  isPlaying: boolean;
  isLive: boolean;
  speed: SpeedMultiplier;
  simTimeRef: MutableRefObject<number>;
  onTogglePlay: () => void;
  onSetSpeed: (speed: SpeedMultiplier) => void;
  onResetToLive: () => void;
}

function formatUtcClock(epochMs: number): string {
  const iso = new Date(epochMs).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

export function TimeControlBar({
  isPlaying,
  isLive,
  speed,
  simTimeRef,
  onTogglePlay,
  onSetSpeed,
  onResetToLive,
}: TimeControlBarProps) {
  const clockRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let animationFrame = 0;
    let lastUpdate = 0;

    const tick = (now: number) => {
      if (now - lastUpdate >= 100) {
        if (clockRef.current) {
          clockRef.current.textContent = formatUtcClock(simTimeRef.current);
        }
        lastUpdate = now;
      }
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [simTimeRef]);

  return (
    <GlassPanel className="flex flex-wrap items-center justify-center gap-2 rounded-full px-2.5 py-2 sm:flex-nowrap sm:gap-2.5 sm:px-3">
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? "Pause simulation" : "Play simulation"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-cyan-500/20 bg-cyan-400/10 text-cyan-300 transition-all hover:border-cyan-400/50 hover:bg-cyan-400/20 hover:text-cyan-100 active:scale-95"
      >
        {isPlaying ? (
          <PauseIcon className="h-4 w-4" />
        ) : (
          <PlayIcon className="h-4 w-4" />
        )}
      </button>

      <div
        className="flex items-center gap-0.5 rounded-full border border-cyan-500/10 bg-slate-900/70 p-0.5"
        role="group"
        aria-label="Simulation speed"
      >
        {SPEED_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onSetSpeed(option)}
            aria-pressed={speed === option}
            className={`rounded-full px-2.5 py-1.5 font-mono text-[10px] font-semibold tabular-nums transition-all active:scale-95 ${
              speed === option
                ? "bg-cyan-400/20 text-cyan-200 shadow-[inset_0_0_12px_rgba(34,211,238,0.12)]"
                : "text-slate-500 hover:bg-slate-800 hover:text-slate-200"
            }`}
          >
            {option}x
          </button>
        ))}
      </div>

      <div className="hidden h-7 w-px bg-cyan-500/10 sm:block" />

      <div className="order-last flex w-full items-center justify-center gap-2 border-t border-cyan-500/10 pt-2 sm:order-none sm:w-auto sm:border-t-0 sm:pt-0">
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            isLive
              ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
              : "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]"
          }`}
        />
        <span
          ref={clockRef}
          className="whitespace-nowrap font-mono text-[10px] tabular-nums tracking-wide text-slate-200 sm:text-[11px]"
        >
          —
        </span>
      </div>

      <button
        type="button"
        onClick={onResetToLive}
        aria-label="Synchronize simulation to live UTC"
        className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-semibold tracking-wider transition-all active:scale-95 ${
          isLive
            ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300 shadow-[0_0_14px_rgba(52,211,153,0.16)]"
            : "border-amber-400/50 bg-amber-400/10 text-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.18)] hover:bg-amber-400/20"
        }`}
      >
        <ResetIcon className="h-3 w-3" />
        LIVE
      </button>
    </GlassPanel>
  );
}