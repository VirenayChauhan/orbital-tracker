"use client";

import { useEffect, useState } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import { ChevronDownIcon } from "@/components/icons";
import { REGIME_COLORS } from "@/lib/constants";
import { ORBITAL_REGIMES, type OrbitalRegime } from "@/types/satellite";
import type { RegimeCounts, RegimeVisibility } from "@/types/ui";

interface LayerTogglesProps {
  counts: RegimeCounts;
  visible: RegimeVisibility;
  onToggle: (regime: OrbitalRegime) => void;
  onSetAll: (visible: boolean) => void;
  solarShading: boolean;
  onToggleSolar: () => void;
}

const REGIME_SUBTITLES: Record<OrbitalRegime, string> = {
  LEO: "< 2,000 km",
  MEO: "2,000–35,000 km",
  GEO: "> 35,000 km",
};

export function LayerToggles({
  counts,
  visible,
  onToggle,
  onSetAll,
  solarShading,
  onToggleSolar,
}: LayerTogglesProps) {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    setIsOpen(window.matchMedia("(min-width: 640px)").matches);
  }, []);

  const visibleTotal = ORBITAL_REGIMES.reduce(
    (total, regime) => total + (visible[regime] ? counts[regime] : 0),
    0,
  );
  const allTotal = ORBITAL_REGIMES.reduce(
    (total, regime) => total + counts[regime],
    0,
  );
  const allVisible = visibleTotal === allTotal && allTotal > 0;

  return (
    <GlassPanel className="overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          aria-expanded={isOpen}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
        >
          <span>
            <span className="block text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-400">
              Orbital layers
            </span>
            <span className="mt-0.5 block font-mono text-[9px] tabular-nums text-slate-600">
              {visibleTotal.toLocaleString()}
              <span className="text-slate-700"> / </span>
              {allTotal.toLocaleString()} tracked
            </span>
          </span>
          <ChevronDownIcon
            className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-200 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </button>
        <button
          type="button"
          onClick={() => onSetAll(!allVisible)}
          className="shrink-0 rounded-full border border-slate-800 bg-slate-900/70 px-2 py-1 font-mono text-[8px] font-semibold uppercase tracking-wider text-slate-500 transition-colors hover:border-cyan-400/40 hover:text-cyan-200"
        >
          {allVisible ? "Hide all" : "Show all"}
        </button>
      </div>

      <div className="flex h-1 gap-px overflow-hidden bg-slate-900">
        {ORBITAL_REGIMES.map((regime) => {
          const share = allTotal > 0 ? (counts[regime] / allTotal) * 100 : 0;
          return (
            <span
              key={regime}
              className="block h-full transition-opacity duration-300"
              style={{
                width: `${share}%`,
                backgroundColor: REGIME_COLORS[regime],
                opacity: visible[regime] ? 0.85 : 0.18,
                boxShadow: `0 0 8px ${REGIME_COLORS[regime]}`,
              }}
            />
          );
        })}
      </div>

      {isOpen && (
        <div className="fade-enter space-y-1 border-t border-cyan-500/10 p-1.5">
          {ORBITAL_REGIMES.map((regime) => {
            const isVisible = visible[regime];
            const color = REGIME_COLORS[regime];
            const count = counts[regime];
            const share = allTotal > 0 ? (count / allTotal) * 100 : 0;

            return (
              <button
                key={regime}
                type="button"
                role="switch"
                aria-checked={isVisible}
                onClick={() => onToggle(regime)}
                className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-800/50"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full transition-opacity"
                  style={{
                    backgroundColor: color,
                    boxShadow: isVisible ? `0 0 10px ${color}` : "none",
                    opacity: isVisible ? 1 : 0.25,
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span
                      className={`text-[11px] font-semibold ${
                        isVisible ? "text-slate-100" : "text-slate-500"
                      }`}
                    >
                      {regime}
                    </span>
                    <span className="truncate text-[8px] text-slate-600">
                      {REGIME_SUBTITLES[regime]}
                    </span>
                  </span>
                  <span className="mt-0.5 block h-0.5 overflow-hidden rounded-full bg-slate-800">
                    <span
                      className="block h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${share}%`,
                        backgroundColor: color,
                        opacity: isVisible ? 0.8 : 0.2,
                      }}
                    />
                  </span>
                </span>
                <span className="shrink-0 text-right font-mono text-[10px] tabular-nums text-slate-400">
                  {isVisible ? count.toLocaleString() : "0"}
                  <span className="block text-[8px] text-slate-600">
                    {share.toFixed(1)}%
                  </span>
                </span>
                <span
                  className={`relative h-3.5 w-6 shrink-0 rounded-full transition-colors ${
                    isVisible ? "bg-cyan-400/80" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                      isVisible ? "translate-x-3" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
            );
          })}
          <button
            type="button"
            role="switch"
            aria-checked={solarShading}
            onClick={onToggleSolar}
            className="flex w-full items-center gap-2.5 rounded-lg border-t border-cyan-500/10 px-2 py-2 text-left transition-colors hover:bg-slate-800/50"
          >
            <span className="text-sm text-amber-400" aria-hidden="true">☀</span>
            <span className="flex-1 text-[11px] font-semibold text-slate-200">Solar Shading</span>
            <span className="font-mono text-[9px] uppercase text-slate-500">{solarShading ? "On" : "Off"}</span>
            <span className={`relative h-3.5 w-6 shrink-0 rounded-full transition-colors ${solarShading ? "bg-cyan-400/80" : "bg-slate-700"}`}>
              <span className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${solarShading ? "translate-x-3" : "translate-x-0.5"}`} />
            </span>
          </button>
        </div>
      )}
    </GlassPanel>
  );
}