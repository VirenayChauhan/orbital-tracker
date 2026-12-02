"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LayerToggles } from "@/components/LayerToggles";
import { MissionControlHUD } from "@/components/MissionControlHUD";
import { SearchBar } from "@/components/SearchBar";
import { TelemetryBadge } from "@/components/TelemetryBadge";
import { TimeControlBar } from "@/components/TimeControlBar";
import type { GlobeCanvasHandle } from "@/components/GlobeCanvas";
import { useSatelliteWorker } from "@/hooks/useSatelliteWorker";
import { useSimulationTime } from "@/hooks/useSimulationTime";
import { useTelemetry } from "@/hooks/useTelemetry";
import {
  countRegimes,
  regimeForIndex,
  visibleObjectCount,
} from "@/lib/satellite/catalog";
import type { OrbitalRegime } from "@/types/satellite";
import type {
  RegimeVisibility,
  SelectedSatelliteMeta,
} from "@/types/ui";

const GlobeCanvas = dynamic(() => import("@/components/GlobeCanvas"), {
  ssr: false,
});

const INITIAL_VISIBILITY: RegimeVisibility = {
  LEO: true,
  MEO: true,
  GEO: true,
};

export default function HomePage() {
  const tracker = useSatelliteWorker();
  const simulation = useSimulationTime();
  const telemetryRef = useTelemetry(tracker.computeMsRef);
  const globeRef = useRef<GlobeCanvasHandle>(null);

  const [visibleRegimes, setVisibleRegimes] =
    useState<RegimeVisibility>(INITIAL_VISIBILITY);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const counts = useMemo(() => countRegimes(tracker.catalog), [tracker.catalog]);
  const visibleCount = useMemo(
    () => visibleObjectCount(counts, visibleRegimes),
    [counts, visibleRegimes],
  );

  const selectedMeta = useMemo<SelectedSatelliteMeta | null>(() => {
    if (selectedIndex === null || !tracker.catalog) {
      return null;
    }

    const catalog = tracker.catalog;
    return {
      index: selectedIndex,
      name:
        catalog.names[selectedIndex] ??
        `NORAD ${catalog.noradIds[selectedIndex] ?? "unknown"}`,
      noradId: catalog.noradIds[selectedIndex] ?? 0,
      regime: regimeForIndex(catalog, selectedIndex),
    };
  }, [selectedIndex, tracker.catalog]);

  const selectSatellite = tracker.selectSatellite;
  const simTimeRef = simulation.simTimeRef;

  const handleSelectSatellite = useCallback(
    (satelliteIndex: number | null) => {
      setSelectedIndex(satelliteIndex);
      selectSatellite(satelliteIndex, simTimeRef.current);
    },
    [selectSatellite, simTimeRef],
  );

  const handleSearchSelect = useCallback(
    (satelliteIndex: number) => {
      setSelectedIndex(satelliteIndex);
      selectSatellite(satelliteIndex, simTimeRef.current);
      globeRef.current?.focusSatellite(satelliteIndex);
    },
    [selectSatellite, simTimeRef],
  );

  const handleToggleRegime = useCallback((regime: OrbitalRegime) => {
    setVisibleRegimes((current) => ({
      ...current,
      [regime]: !current[regime],
    }));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable
      ) {
        return;
      }

      setSelectedIndex(null);
      selectSatellite(null, simTimeRef.current);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectSatellite, simTimeRef]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-950">
      <GlobeCanvas
        ref={globeRef}
        catalog={tracker.catalog}
        positionsRef={tracker.positionsRef}
        frameVersionRef={tracker.frameVersionRef}
        predictionRef={tracker.predictionRef}
        predictionVersionRef={tracker.predictionVersionRef}
        selectedIndex={selectedIndex}
        visibleRegimes={visibleRegimes}
        simTimeRef={simulation.simTimeRef}
        isPlaying={simulation.isPlaying}
        speed={simulation.speed}
        requestPropagation={tracker.requestPropagation}
        requestPrediction={tracker.requestPrediction}
        onSelectSatellite={handleSelectSatellite}
      />

      <div className="vignette pointer-events-none absolute inset-0 z-[1]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-40 bg-gradient-to-b from-slate-950/70 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-40 bg-gradient-to-t from-slate-950/70 to-transparent" />

      <div className="pointer-events-none absolute inset-0 z-10">
        <div className="absolute inset-x-3 top-3 flex flex-col gap-3 sm:inset-x-4 sm:top-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="panel-enter pointer-events-auto w-full space-y-3 sm:w-72">
            <SearchBar
              names={tracker.catalog?.names ?? null}
              noradIds={tracker.catalog?.noradIds ?? null}
              regimes={tracker.catalog?.regimes ?? null}
              onSelect={handleSearchSelect}
            />
            <LayerToggles
              counts={counts}
              visible={visibleRegimes}
              onToggle={handleToggleRegime}
            />
          </div>

          <div className="panel-enter pointer-events-auto w-full sm:w-64">
            <TelemetryBadge
              telemetryRef={telemetryRef}
              visibleCount={visibleCount}
              totalCount={tracker.catalog?.count ?? 0}
              source={tracker.catalog?.source ?? null}
              isLoading={tracker.status === "loading"}
            />
          </div>
        </div>

        <div className="absolute left-1/2 top-5 hidden -translate-x-1/2 text-center lg:block">
          <div className="text-[11px] font-semibold uppercase tracking-[0.35em] text-slate-300">
            Orbital Tracker
          </div>
          <div className="mt-1 text-[9px] uppercase tracking-[0.25em] text-slate-600">
            Live Satellite Globe
          </div>
        </div>

        {selectedMeta && (
          <div className="pointer-events-auto absolute inset-x-3 bottom-28 sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-40 sm:w-80">
            <MissionControlHUD
              meta={selectedMeta}
              selectedStateRef={tracker.selectedStateRef}
              onClose={() => handleSelectSatellite(null)}
            />
          </div>
        )}

        <div className="pointer-events-auto absolute inset-x-3 bottom-3 sm:inset-x-auto sm:bottom-6 sm:left-1/2 sm:w-auto sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2">
          <TimeControlBar
            isPlaying={simulation.isPlaying}
            speed={simulation.speed}
            simTimeRef={simulation.simTimeRef}
            onTogglePlay={simulation.togglePlay}
            onSetSpeed={simulation.setSpeed}
            onResetToLive={simulation.resetToLive}
          />
        </div>

        <div className="absolute bottom-5 left-5 hidden items-center gap-2 text-[10px] text-slate-600 xl:flex">
          <span>Drag to orbit 360°</span>
          <span className="h-0.5 w-0.5 rounded-full bg-slate-700" />
          <span>Scroll to zoom</span>
          <span className="h-0.5 w-0.5 rounded-full bg-slate-700" />
          <span>Shift + scroll to spin</span>
          <span className="h-0.5 w-0.5 rounded-full bg-slate-700" />
          <span>Right-drag to pan</span>
          <span className="h-0.5 w-0.5 rounded-full bg-slate-700" />
          <button
            type="button"
            onClick={() => globeRef.current?.resetView()}
            className="pointer-events-auto rounded-md border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-[9px] text-slate-400 transition-colors hover:border-sky-400/40 hover:text-sky-200"
          >
            Reset view
          </button>
        </div>
        <div className="absolute bottom-5 right-5 hidden items-center gap-1.5 text-[10px] text-slate-600 xl:flex">
          <kbd className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5 font-mono text-[9px]">
            /
          </kbd>
          <span>to search</span>
          <span className="ml-1 h-0.5 w-0.5 rounded-full bg-slate-700" />
          <kbd className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5 font-mono text-[9px]">
            Esc
          </kbd>
          <span>to deselect</span>
        </div>
      </div>

      {tracker.status === "loading" && (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-950/40 backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <div className="panel-enter flex flex-col items-center rounded-2xl border border-slate-800 bg-slate-950/85 px-8 py-6 shadow-2xl shadow-black/50">
            <div className="relative flex h-10 w-10 items-center justify-center">
              <span className="absolute inset-0 animate-spin rounded-full border-2 border-sky-400/20 border-t-sky-400" />
              <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.9)]" />
            </div>
            <p className="mt-4 text-xs font-medium text-slate-200">
              Acquiring TLE catalog
            </p>
            <p className="mt-1 text-[10px] text-slate-500">
              Initializing SGP4 propagator…
            </p>
          </div>
        </div>
      )}

      {tracker.status === "error" && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="panel-enter w-full max-w-sm rounded-2xl border border-rose-400/30 bg-slate-950/90 p-6 text-center shadow-2xl shadow-black/50">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-rose-400/30 bg-rose-400/10 text-rose-300">
              <span className="text-lg">!</span>
            </div>
            <h1 className="mt-3 text-sm font-semibold text-rose-200">
              Telemetry link lost
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              {tracker.errorMessage ?? "The propagator worker failed."}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:text-sky-200"
            >
              Retry connection
            </button>
          </div>
        </div>
      )}
    </main>
  );
}