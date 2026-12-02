"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import type { TleSource } from "@/types/satellite";
import type { TelemetrySnapshot } from "@/types/ui";

interface TelemetryBadgeProps {
  telemetryRef: MutableRefObject<TelemetrySnapshot>;
  visibleCount: number;
  totalCount: number;
  source: TleSource | null;
  isLoading: boolean;
}

export function TelemetryBadge({
  telemetryRef,
  visibleCount,
  totalCount,
  source,
  isLoading,
}: TelemetryBadgeProps) {
  const fpsRef = useRef<HTMLSpanElement>(null);
  const computeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let animationFrame = 0;
    let lastUpdate = 0;

    const tick = (now: number) => {
      if (now - lastUpdate >= 250) {
        const snapshot = telemetryRef.current;
        if (fpsRef.current) {
          fpsRef.current.textContent = String(snapshot.fps);
        }
        if (computeRef.current) {
          computeRef.current.textContent = snapshot.computeMs.toFixed(1);
        }
        lastUpdate = now;
      }
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [telemetryRef]);

  const sourceLabel = isLoading
    ? "ACQUIRING"
    : source === "celestrak"
      ? "LIVE FEED"
      : "FALLBACK";

  const sourceClasses = isLoading
    ? "border-slate-700 bg-slate-800/60 text-slate-400"
    : source === "celestrak"
      ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
      : "border-amber-400/30 bg-amber-400/10 text-amber-300";

  const dotClasses = isLoading
    ? "animate-pulse bg-slate-400"
    : source === "celestrak"
      ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
      : "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]";

  return (
    <GlassPanel className="px-3.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className={`h-1.5 w-1.5 rounded-full ${dotClasses}`} />
          <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Telemetry
          </span>
        </div>
        <span
          className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold tracking-wider ${sourceClasses}`}
        >
          {sourceLabel}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 px-2.5 py-2">
          <div className="text-[9px] uppercase tracking-wider text-slate-500">
            Main FPS
          </div>
          <div className="mt-0.5 font-mono text-base leading-none tabular-nums text-sky-300">
            <span ref={fpsRef}>0</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 px-2.5 py-2">
          <div className="text-[9px] uppercase tracking-wider text-slate-500">
            SGP4 ms
          </div>
          <div className="mt-0.5 font-mono text-base leading-none tabular-nums text-sky-300">
            <span ref={computeRef}>0.0</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 px-2.5 py-2">
          <div className="text-[9px] uppercase tracking-wider text-slate-500">
            Objects
          </div>
          <div className="mt-0.5 font-mono text-base leading-none tabular-nums text-slate-100">
            {visibleCount.toLocaleString()}
            <span className="text-[10px] text-slate-500">
              /{totalCount.toLocaleString()}
            </span>
          </div>
        </div>
      </div>
    </GlassPanel>
  );
}