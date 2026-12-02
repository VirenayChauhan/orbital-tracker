"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import { PauseIcon, PlayIcon, ResetIcon } from "@/components/icons";
import { SPEED_OPTIONS, type SpeedMultiplier } from "@/lib/constants";

interface TimeControlBarProps {
  isPlaying: boolean;
  speed: SpeedMultiplier;
  simTimeRef: MutableRefObject<number>;
  onTogglePlay: () => void;
  onSetSpeed: (speed: SpeedMultiplier) => void;
  onResetToLive: () => void;
}

function formatUtcDate(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

function formatUtcTime(epochMs: number): string {
  return `${new Date(epochMs).toISOString().slice(11, 19)} UTC`;
}

export function TimeControlBar({
  isPlaying,
  speed,
  simTimeRef,
  onTogglePlay,
  onSetSpeed,
  onResetToLive,
}: TimeControlBarProps) {
  const dateRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let animationFrame = 0;
    let lastUpdate = 0;

    const tick = (now: number) => {
      if (now - lastUpdate >= 100) {
        if (dateRef.current) {
          dateRef.current.textContent = formatUtcDate(simTimeRef.current);
        }
        if (timeRef.current) {
          timeRef.current.textContent = formatUtcTime(simTimeRef.current);
        }
        lastUpdate = now;
      }
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [simTimeRef]);

  return (
    <GlassPanel className="flex flex-wrap items-center justify-center gap-2 px-2.5 py-2 sm:gap-3 sm:px-3">
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? "Pause simulation" : "Play simulation"}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-sky-300 shadow-inner shadow-black/20 transition-all hover:border-sky-400/50 hover:bg-sky-400/10 hover:text-sky-200 active:scale-95"
      >
        {isPlaying ? (
          <PauseIcon className="h-4 w-4" />
        ) : (
          <PlayIcon className="h-4 w-4" />
        )}
      </button>

      <div
        className="flex items-center gap-0.5 rounded-xl border border-slate-800 bg-slate-900/70 p-1"
        role="group"
        aria-label="Simulation speed"
      >
        {SPEED_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onSetSpeed(option)}
            aria-pressed={speed === option}
            className={`rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-all active:scale-95 ${
              speed === option
                ? "bg-sky-400/20 text-sky-200 shadow-inner shadow-sky-400/10"
                : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            }`}
          >
            {option}x
          </button>
        ))}
      </div>

      <div className="hidden h-8 w-px bg-slate-800 sm:block" />

      <div className="order-last flex w-full items-center justify-center gap-2 border-t border-slate-800/70 pt-2 sm:order-none sm:w-auto sm:justify-start sm:border-t-0 sm:pt-0">
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            isPlaying && speed === 1
              ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
              : "bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.7)]"
          }`}
        />
        <div className="min-w-0 text-center sm:text-left">
          <span
            ref={dateRef}
            className="block font-mono text-[9px] uppercase tracking-[0.16em] text-slate-500"
          >
            —
          </span>
          <span
            ref={timeRef}
            className="block font-mono text-xs tabular-nums text-slate-200"
          >
            —
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onResetToLive}
        className="flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] font-medium text-slate-300 transition-all hover:border-emerald-400/40 hover:bg-emerald-400/10 hover:text-emerald-200 active:scale-95"
      >
        <ResetIcon className="h-3.5 w-3.5" />
        <span className="hidden md:inline">Reset to Live</span>
        <span className="md:hidden">Live</span>
      </button>
    </GlassPanel>
  );
}