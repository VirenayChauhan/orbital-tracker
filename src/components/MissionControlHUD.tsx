"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import { CloseIcon, SatelliteIcon } from "@/components/icons";
import { REGIME_COLORS } from "@/lib/constants";
import type { SelectedSatelliteState } from "@/types/satellite";
import type { SelectedSatelliteMeta } from "@/types/ui";

interface MissionControlHUDProps {
  meta: SelectedSatelliteMeta;
  selectedStateRef: MutableRefObject<SelectedSatelliteState | null>;
  onClose: () => void;
}

function formatLatitude(value: number): string {
  return `${Math.abs(value).toFixed(2)}° ${value >= 0 ? "N" : "S"}`;
}

function formatLongitude(value: number): string {
  return `${Math.abs(value).toFixed(2)}° ${value >= 0 ? "E" : "W"}`;
}

export function MissionControlHUD({
  meta,
  selectedStateRef,
  onClose,
}: MissionControlHUDProps) {
  const altitudeRef = useRef<HTMLSpanElement>(null);
  const velocityRef = useRef<HTMLSpanElement>(null);
  const latitudeRef = useRef<HTMLSpanElement>(null);
  const longitudeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let animationFrame = 0;
    let lastUpdate = 0;

    const tick = (now: number) => {
      if (now - lastUpdate >= 100) {
        const state = selectedStateRef.current;

        if (altitudeRef.current) {
          altitudeRef.current.textContent = state
            ? state.altitudeKm.toLocaleString(undefined, {
                maximumFractionDigits: 1,
              })
            : "—";
        }
        if (velocityRef.current) {
          velocityRef.current.textContent = state
            ? state.velocityKmS.toFixed(2)
            : "—";
        }
        if (latitudeRef.current) {
          latitudeRef.current.textContent = state
            ? formatLatitude(state.latitude)
            : "—";
        }
        if (longitudeRef.current) {
          longitudeRef.current.textContent = state
            ? formatLongitude(state.longitude)
            : "—";
        }

        lastUpdate = now;
      }
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [selectedStateRef]);

  const regimeColor = REGIME_COLORS[meta.regime];

  return (
    <GlassPanel
      as="aside"
      className="hud-enter p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
            style={{
              borderColor: `${regimeColor}40`,
              backgroundColor: `${regimeColor}14`,
              color: regimeColor,
            }}
          >
            <SatelliteIcon className="h-5 w-5" />
            <span
              className="absolute -right-0.5 -top-0.5 h-2 w-2 animate-pulse rounded-full"
              style={{ backgroundColor: regimeColor }}
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                Tracking
              </span>
              <span className="h-px w-4 bg-slate-800" />
              <span className="text-[9px] uppercase tracking-wider text-slate-600">
                Live
              </span>
            </div>
            <h2 className="mt-0.5 truncate text-sm font-semibold text-slate-100">
              {meta.name}
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close and deselect satellite"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 text-slate-400 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="rounded-md border border-slate-800 bg-slate-900/80 px-2 py-1 font-mono text-[10px] text-slate-400">
          NORAD {meta.noradId}
        </span>
        <span
          className="rounded-md border px-2 py-1 text-[10px] font-semibold"
          style={{
            borderColor: `${regimeColor}40`,
            backgroundColor: `${regimeColor}14`,
            color: regimeColor,
          }}
        >
          {meta.regime}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 p-3">
          <dt className="text-[9px] uppercase tracking-wider text-slate-500">
            Altitude
          </dt>
          <dd className="mt-1 font-mono text-sm tabular-nums text-slate-100">
            <span ref={altitudeRef}>—</span>
            <span className="ml-1 text-[10px] text-slate-500">km</span>
          </dd>
        </div>
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 p-3">
          <dt className="text-[9px] uppercase tracking-wider text-slate-500">
            Velocity
          </dt>
          <dd className="mt-1 font-mono text-sm tabular-nums text-slate-100">
            <span ref={velocityRef}>—</span>
            <span className="ml-1 text-[10px] text-slate-500">km/s</span>
          </dd>
        </div>
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 p-3">
          <dt className="text-[9px] uppercase tracking-wider text-slate-500">
            Latitude
          </dt>
          <dd className="mt-1 font-mono text-xs tabular-nums text-slate-200">
            <span ref={latitudeRef}>—</span>
          </dd>
        </div>
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 p-3">
          <dt className="text-[9px] uppercase tracking-wider text-slate-500">
            Longitude
          </dt>
          <dd className="mt-1 font-mono text-xs tabular-nums text-slate-200">
            <span ref={longitudeRef}>—</span>
          </dd>
        </div>
      </dl>

      <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-800/60 bg-slate-900/30 px-3 py-2">
        <span
          className="h-1 w-6 shrink-0 rounded-full"
          style={{
            background: `linear-gradient(90deg, ${regimeColor}, transparent)`,
          }}
        />
        <p className="text-[10px] leading-relaxed text-slate-500">
          {meta.regime === "LEO"
            ? "100-minute ground track"
            : "24-hour inertial orbit ring"}{" "}
          · nadir footprint ring
        </p>
      </div>
    </GlassPanel>
  );
}