"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import {
  CloseIcon,
  NavigationIcon,
  SatelliteIcon,
  TargetIcon,
} from "@/components/icons";
import { REGIME_COLORS } from "@/lib/constants";
import { getSubsolarPosition, isSatelliteEclipsed } from "@/lib/satellite/solar";
import type { SelectedSatelliteState } from "@/types/satellite";
import type { SelectedSatelliteMeta } from "@/types/ui";

interface MissionControlHUDProps {
  meta: SelectedSatelliteMeta;
  selectedStateRef: MutableRefObject<SelectedSatelliteState | null>;
  simTimeRef: MutableRefObject<number>;
  isFollowing: boolean;
  onToggleFollow: () => void;
  onClose: () => void;
}

function formatLatitude(value: number): string {
  return `${Math.abs(value).toFixed(2)}° ${value >= 0 ? "N" : "S"}`;
}

function formatLongitude(value: number): string {
  return `${Math.abs(value).toFixed(2)}° ${value >= 0 ? "E" : "W"}`;
}

function formatFixed(value: number, digits: number): string {
  return Number.isFinite(value)
    ? value.toLocaleString(undefined, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    : "—";
}

export function MissionControlHUD({
  meta,
  selectedStateRef,
  simTimeRef,
  isFollowing,
  onToggleFollow,
  onClose,
}: MissionControlHUDProps) {
  const altitudeRef = useRef<HTMLSpanElement>(null);
  const velocityRef = useRef<HTMLSpanElement>(null);
  const latitudeRef = useRef<HTMLSpanElement>(null);
  const longitudeRef = useRef<HTMLSpanElement>(null);
  const solarStatusRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let animationFrame = 0;
    let lastUpdate = 0;

    const tick = (now: number) => {
      if (now - lastUpdate >= 100) {
        const candidate = selectedStateRef.current;
        const state = candidate?.index === meta.index ? candidate : null;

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

        if (solarStatusRef.current) {
          const valid = state && Number.isFinite(state.latitude) &&
            Number.isFinite(state.longitude) && Number.isFinite(state.altitudeKm);
          let status = "unknown";
          if (valid && state) {
            const sun = getSubsolarPosition(new Date(simTimeRef.current));
            status = isSatelliteEclipsed(state.latitude, state.longitude, state.altitudeKm, sun.lat, sun.lng)
              ? "eclipse" : "sunlit";
          }
          solarStatusRef.current.dataset.state = status;
          solarStatusRef.current.setAttribute("aria-label", status === "unknown" ? "Solar status unavailable" : status === "eclipse" ? "Earth's shadow: eclipse" : "Direct sunlight: sunlit");
        }

        lastUpdate = now;
      }
      animationFrame = requestAnimationFrame(tick);
    };

    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [selectedStateRef, simTimeRef, meta.index]);

  const regimeColor = REGIME_COLORS[meta.regime];

  return (
    <GlassPanel
      as="aside"
      className="hud-enter flex max-h-full w-full flex-col overflow-hidden"
    >
      <div className="flex items-start justify-between gap-3 border-b border-cyan-500/10 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border"
            style={{
              borderColor: `${regimeColor}40`,
              backgroundColor: `${regimeColor}14`,
              color: regimeColor,
            }}
          >
            <SatelliteIcon className="h-5 w-5" />
            <span
              className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full live-pulse"
              style={{ backgroundColor: regimeColor }}
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[8px] font-semibold uppercase tracking-[0.22em] text-cyan-400/70">
                Target lock
              </span>
              <span className="h-px w-4 bg-cyan-500/20" />
              <span className="font-mono text-[8px] uppercase tracking-wider text-slate-600">
                {isFollowing ? "Following" : "Tracked"}
              </span>
            </div>
            <h2 className="mt-0.5 truncate text-sm font-semibold tracking-tight text-slate-100">
              {meta.name}
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close and deselect satellite"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 text-slate-400 transition-colors hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-200"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="min-h-0 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-slate-800 bg-slate-900/80 px-2 py-1 font-mono text-[10px] tabular-nums text-slate-400">
            NORAD {meta.noradId}
          </span>
          <span
            className="rounded-md border px-2 py-1 font-mono text-[10px] font-semibold"
            style={{
              borderColor: `${regimeColor}40`,
              backgroundColor: `${regimeColor}14`,
              color: regimeColor,
            }}
          >
            {meta.regime}
          </span>
          <span ref={solarStatusRef} data-state="unknown" aria-label="Solar status unavailable" className="group inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/80 px-2 py-1 font-mono text-[9px] font-semibold text-slate-400 data-[state=sunlit]:border-amber-500/30 data-[state=sunlit]:text-amber-300 data-[state=eclipse]:border-indigo-500/30 data-[state=eclipse]:text-indigo-300">
            <svg aria-hidden="true" className="hidden h-3 w-3 group-data-[state=sunlit]:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" /></svg>
            <svg aria-hidden="true" className="hidden h-3 w-3 group-data-[state=eclipse]:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.9 13.3A8.5 8.5 0 0 1 10.7 3.1 8.5 8.5 0 1 0 20.9 13.3Z" /></svg>
            <span className="hidden group-data-[state=sunlit]:inline">SUNLIT</span>
            <span className="hidden group-data-[state=eclipse]:inline">ECLIPSE</span>
            <span className="hidden group-data-[state=unknown]:inline">SOLAR —</span>
          </span>
          <span className="font-mono text-[9px] uppercase tracking-wider text-slate-600">
            SGP4 · Live
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-cyan-500/10 bg-slate-900/40 p-3">
            <dt className="text-[8px] uppercase tracking-[0.16em] text-slate-500">
              Altitude
            </dt>
            <dd className="mt-1.5 font-mono text-sm tabular-nums text-slate-100">
              <span ref={altitudeRef}>—</span>
              <span className="ml-1 text-[9px] text-slate-500">km</span>
            </dd>
          </div>
          <div className="rounded-lg border border-cyan-500/10 bg-slate-900/40 p-3">
            <dt className="text-[8px] uppercase tracking-[0.16em] text-slate-500">
              Velocity
            </dt>
            <dd className="mt-1.5 font-mono text-sm tabular-nums text-slate-100">
              <span ref={velocityRef}>—</span>
              <span className="ml-1 text-[9px] text-slate-500">km/s</span>
            </dd>
          </div>
          <div className="rounded-lg border border-cyan-500/10 bg-slate-900/40 p-3">
            <dt className="text-[8px] uppercase tracking-[0.16em] text-slate-500">
              Latitude
            </dt>
            <dd className="mt-1.5 font-mono text-xs tabular-nums text-slate-200">
              <span ref={latitudeRef}>—</span>
            </dd>
          </div>
          <div className="rounded-lg border border-cyan-500/10 bg-slate-900/40 p-3">
            <dt className="text-[8px] uppercase tracking-[0.16em] text-slate-500">
              Longitude
            </dt>
            <dd className="mt-1.5 font-mono text-xs tabular-nums text-slate-200">
              <span ref={longitudeRef}>—</span>
            </dd>
          </div>
        </dl>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-slate-900/30 px-3 py-2.5">
            <span className="text-[8px] uppercase tracking-[0.14em] text-slate-500">
              Period
            </span>
            <span className="font-mono text-[11px] tabular-nums text-cyan-200">
              {formatFixed(meta.periodMinutes, 1)}
              <span className="ml-1 text-[8px] text-slate-600">min</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-slate-900/30 px-3 py-2.5">
            <span className="text-[8px] uppercase tracking-[0.14em] text-slate-500">
              Inclination
            </span>
            <span className="font-mono text-[11px] tabular-nums text-cyan-200">
              {formatFixed(meta.inclinationDeg, 2)}
              <span className="ml-0.5 text-[8px] text-slate-600">°</span>
            </span>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-lg border border-cyan-500/10 bg-cyan-400/[0.03] px-3 py-2">
          <TargetIcon className="h-3.5 w-3.5 shrink-0 text-cyan-400/70" />
          <p className="font-mono text-[9px] leading-relaxed text-slate-500">
            {meta.regime === "LEO"
              ? "One-period Earth-fixed track"
              : "One-period inertial trajectory"}{" "}
            · nadir footprint
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-cyan-500/10 p-3">
        <button
          type="button"
          onClick={onToggleFollow}
          aria-pressed={isFollowing}
          className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-[10px] font-semibold transition-all active:scale-[0.98] ${
            isFollowing
              ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.14)]"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
          }`}
        >
          <NavigationIcon
            className={`h-3.5 w-3.5 ${isFollowing ? "animate-pulse" : ""}`}
          />
          {isFollowing ? "Following" : "Follow Satellite"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-[10px] font-semibold text-slate-300 transition-all hover:border-rose-400/40 hover:bg-rose-400/10 hover:text-rose-200 active:scale-[0.98]"
        >
          <CloseIcon className="h-3.5 w-3.5" />
          Clear Target
        </button>
      </div>
    </GlassPanel>
  );
}