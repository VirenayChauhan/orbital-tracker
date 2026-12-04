import {
  ORBITAL_REGIMES,
  REGIME_BY_CODE,
  type OrbitalRegime,
} from "@/types/satellite";
import type {
  RegimeCounts,
  RegimeVisibility,
  SatelliteCatalog,
} from "@/types/ui";

export function countRegimes(
  catalog: SatelliteCatalog | null,
): RegimeCounts {
  const counts: RegimeCounts = { LEO: 0, MEO: 0, GEO: 0 };
  if (!catalog) {
    return counts;
  }

  for (let index = 0; index < catalog.count; index += 1) {
    const regime = REGIME_BY_CODE[catalog.regimes[index]] ?? "LEO";
    counts[regime] += 1;
  }

  return counts;
}

export function visibleObjectCount(
  counts: RegimeCounts,
  visible: RegimeVisibility,
): number {
  return ORBITAL_REGIMES.reduce(
    (total, regime) => total + (visible[regime] ? counts[regime] : 0),
    0,
  );
}

export function regimeForIndex(
  catalog: SatelliteCatalog,
  index: number,
): OrbitalRegime {
  return REGIME_BY_CODE[catalog.regimes[index]] ?? "LEO";
}