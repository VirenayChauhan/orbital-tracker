"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import type { TelemetrySnapshot, TleLinkStatus } from "@/types/ui";

interface TelemetryBadgeProps {
  telemetryRef: MutableRefObject<TelemetrySnapshot>;
  visibleCount: number;
  totalCount: number;
  linkStatus: TleLinkStatus | null;
  isLoading: boolean;
}

const STATUS_STYLES = {
  live: {
    label: "LIVE",
    pill: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
    dot: "live-pulse bg-emerald-400",
  },
  cached: {
    label: "CACHED",
    pill: "border-cyan-400/30 bg-cyan-400/10 text-cyan-300",
    dot: "bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]",
  },
  fallback: {
    label: "FALLBACK",
    pill: "border-amber-400/30 bg-amber-400/10 text-amber-300",
    dot: "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]",
  },
  acquiring: {
    label: "ACQUIRING",
    pill: "border-slate-700 bg-slate-800/60 text-slate-400",
    dot: "animate-pulse bg-slate-400",
  },
} as const;

export function TelemetryBadge({
  telemetryRef,
  visibleCount,
  totalCount,
  linkStatus,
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

  const statusKey = isLoading
    ? "acquiring"
    : (linkStatus ?? "fallback");
  const status = STATUS_STYLES[statusKey];

  return (
    <GlassPanel className="px-3 py-2.5 sm:px-3.5 sm:py-3">
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dot}`} />
          <span className="hidden text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-400 sm:inline">
            Telemetry
          </span>
        </div>
        <span
          className={`rounded-full border px-2 py-0.5 font-mono text-[8px] font-semibold tracking-wider sm:text-[9px] ${status.pill}`}
        >
          {status.label}
        </span>
      </div>

      <div className="mt-3 hidden grid-cols-3 gap-2 sm:grid">
        <div className="rounded-lg border border-cyan-500/10 bg-slate-900/50 px-2.5 py-2">
          <div className="text-[8px] uppercase tracking-[0.16em] text-slate-500">
            FPS
          </div>
          <div className="mt-1 font-mono text-base leading-none tabular-nums text-cyan-300">
            <span ref={fpsRef}>0</span>
          </div>
        </div>
        <div className="rounded-lg border border-cyan-500/10 bg-slate-900/50 px-2.5 py-2">
          <div className="text-[8px] uppercase tracking-[0.16em] text-slate-500">
            SGP4 ms
          </div>
          <div className="mt-1 font-mono text-base leading-none tabular-nums text-cyan-300">
            <span ref={computeRef}>0.0</span>
          </div>
        </div>
        <div className="rounded-lg border border-cyan-500/10 bg-slate-900/50 px-2.5 py-2">
          <div className="text-[8px] uppercase tracking-[0.16em] text-slate-500">
            Tracked
          </div>
          <div className="mt-1 font-mono text-sm leading-none tabular-nums text-slate-100">
            {visibleCount.toLocaleString()}
            <span className="block pt-0.5 text-[8px] text-slate-600">
              /{totalCount.toLocaleString()}
            </span>
          </div>
        </div>
      </div>
    </GlassPanel>
  );
}