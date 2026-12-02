"use client";

import { useState } from "react";

import { GlassPanel } from "@/components/GlassPanel";
import { ChevronDownIcon } from "@/components/icons";
import { REGIME_COLORS } from "@/lib/constants";
import { ORBITAL_REGIMES, type OrbitalRegime } from "@/types/satellite";
import type { RegimeCounts, RegimeVisibility } from "@/types/ui";

interface LayerTogglesProps {
  counts: RegimeCounts;
  visible: RegimeVisibility;
  onToggle: (regime: OrbitalRegime) => void;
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
}: LayerTogglesProps) {
  const [isOpen, setIsOpen] = useState(true);
  const visibleTotal = ORBITAL_REGIMES.reduce(
    (total, regime) => total + (visible[regime] ? counts[regime] : 0),
    0,
  );

  return (
    <GlassPanel className="overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors hover:bg-slate-900/40"
      >
        <span>
          <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            Orbital layers
          </span>
          <span className="mt-0.5 block text-[10px] text-slate-600">
            {visibleTotal.toLocaleString()} objects visible
          </span>
        </span>
        <ChevronDownIcon
          className={`h-4 w-4 text-slate-500 transition-transform duration-200 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div className="fade-enter space-y-1 border-t border-slate-800/70 p-2">
          {ORBITAL_REGIMES.map((regime) => {
            const isVisible = visible[regime];
            const color = REGIME_COLORS[regime];

            return (
              <button
                key={regime}
                type="button"
                role="switch"
                aria-checked={isVisible}
                onClick={() => onToggle(regime)}
                className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-slate-800/50"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full transition-opacity"
                  style={{
                    backgroundColor: color,
                    boxShadow: isVisible ? `0 0 12px ${color}` : "none",
                    opacity: isVisible ? 1 : 0.25,
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-xs font-semibold transition-colors ${
                      isVisible ? "text-slate-100" : "text-slate-500"
                    }`}
                  >
                    {regime}
                  </span>
                  <span className="block text-[10px] text-slate-500">
                    {REGIME_SUBTITLES[regime]}
                  </span>
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {counts[regime].toLocaleString()}
                </span>
                <span
                  className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${
                    isVisible ? "bg-sky-400/80" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                      isVisible ? "translate-x-3.5" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </GlassPanel>
  );
}