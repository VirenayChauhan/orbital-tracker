import {
  gstime,
  jday,
  sgp4,
  twoline2satrec,
  type SatRec,
} from "satellite.js";

import { POSITION_COMPONENTS } from "@/lib/constants";
import { writeGeodeticPosition } from "@/lib/satellite/geodetic";
import { regimeCodeFromMeanMotion } from "@/lib/satellite/regime";
import {
  REGIME_BY_CODE,
  type OrbitalRegime,
  type PredictionFrameMode,
  type SelectedSatelliteState,
  type TleRecord,
} from "@/types/satellite";

export interface LoadedCatalog {
  count: number;
  names: string[];
  noradIds: Uint32Array;
  regimes: Uint8Array;
  periodsMinutes: Float32Array;
  inclinationsDeg: Float32Array;
  parseMs: number;
}

export interface PropagationResult {
  count: number;
  buffer: Float32Array;
  selectedState: SelectedSatelliteState | null;
}

export interface PredictionResult {
  count: number;
  buffer: Float32Array;
}

const MINUTES_PER_DAY = 1440;

/**
 * Owns the parsed SatRec catalog and performs all SGP4 math.
 *
 * Instances live inside the propagator worker. The main thread never imports
 * this module, which keeps `satellite.js` out of the UI bundle.
 */
export class PropagatorEngine {
  private satrecs: SatRec[] = [];
  private names: string[] = [];
  private noradIds: number[] = [];
  private regimes: Uint8Array = new Uint8Array(0);
  private selectedIndex: number | null = null;

  get count(): number {
    return this.satrecs.length;
  }

  /** Parse TLEs exactly once and classify each object's orbital regime. */
  loadTles(tles: readonly TleRecord[]): LoadedCatalog {
    const startedAt = performance.now();

    const satrecs: SatRec[] = [];
    const names: string[] = [];
    const noradIds: number[] = [];
    const regimeCodes: number[] = [];
    const periodsMinutes: number[] = [];
    const inclinationsDeg: number[] = [];

    for (const tle of tles) {
      try {
        const satrec = twoline2satrec(tle.line1, tle.line2);
        if (!satrec || satrec.error !== 0) {
          continue;
        }

        satrecs.push(satrec);
        names.push(tle.name);
        noradIds.push(tle.noradId);
        regimeCodes.push(regimeCodeFromMeanMotion(satrec.no));
        periodsMinutes.push(
          satrec.no > 0 ? (2 * Math.PI) / satrec.no : Number.NaN,
        );
        inclinationsDeg.push((satrec.inclo * 180) / Math.PI);
      } catch {
        // A single malformed TLE must not take down the whole catalog.
      }
    }

    this.satrecs = satrecs;
    this.names = names;
    this.noradIds = noradIds;
    this.regimes = Uint8Array.from(regimeCodes);
    this.selectedIndex = null;

    return {
      count: satrecs.length,
      names,
      // Return a copy: the worker transfers this buffer to the main thread,
      // and the engine must keep its own regime lookup table intact.
      regimes: this.regimes.slice(),
      noradIds: Uint32Array.from(noradIds),
      periodsMinutes: Float32Array.from(periodsMinutes),
      inclinationsDeg: Float32Array.from(inclinationsDeg),
      parseMs: performance.now() - startedAt,
    };
  }

  setSelected(satelliteIndex: number | null): void {
    if (
      satelliteIndex === null ||
      satelliteIndex < 0 ||
      satelliteIndex >= this.satrecs.length
    ) {
      this.selectedIndex = null;
      return;
    }
    this.selectedIndex = satelliteIndex;
  }

  /**
   * Propagate the entire catalog for a single instant.
   *
   * Writes [lat, lng, alt] triplets into `target` (reused ping-pong buffer)
   * and returns the same buffer so the caller can transfer it back.
   */
  propagate(
    timeMs: number,
    target: Float32Array,
  ): PropagationResult {
    const count = this.satrecs.length;
    const requiredLength = count * POSITION_COMPONENTS;
    const buffer =
      target.length === requiredLength
        ? target
        : new Float32Array(requiredLength);

    // `propagate()` would recompute the Julian date for every object. Compute
    // it once and call `sgp4` directly with minutes since each TLE's epoch.
    const julianDate = jday(new Date(timeMs));
    const gmst = gstime(julianDate);
    let selectedState: SelectedSatelliteState | null = null;

    for (let index = 0; index < count; index += 1) {
      const satrec = this.satrecs[index];
      const offset = index * POSITION_COMPONENTS;
      const positionAndVelocity = sgp4(
        satrec,
        (julianDate - satrec.jdsatepoch) * MINUTES_PER_DAY,
      );

      if (!positionAndVelocity) {
        buffer[offset] = Number.NaN;
        buffer[offset + 1] = Number.NaN;
        buffer[offset + 2] = Number.NaN;
        continue;
      }

      const { position, velocity } = positionAndVelocity;
      writeGeodeticPosition(position, gmst, buffer, offset);

      if (index === this.selectedIndex) {
        selectedState = {
          index,
          name: this.names[index],
          noradId: this.noradIds[index],
          regime: REGIME_BY_CODE[this.regimes[index]] ?? "LEO",
          latitude: buffer[offset],
          longitude: buffer[offset + 1],
          altitudeKm: buffer[offset + 2],
          velocityKmS: Math.sqrt(
            velocity.x * velocity.x +
              velocity.y * velocity.y +
              velocity.z * velocity.z,
          ),
        };
      }
    }

    return { count, buffer, selectedState };
  }

  /** Propagate one object forward in time for the orbit-prediction path. */
  predict(
    satelliteIndex: number,
    startTimeMs: number,
    durationMinutes: number,
    stepSeconds: number,
    frame: PredictionFrameMode,
  ): PredictionResult {
    const satrec = this.satrecs[satelliteIndex];
    if (!satrec) {
      throw new RangeError(`Unknown satellite index: ${satelliteIndex}`);
    }

    const stepCount = Math.max(
      1,
      Math.floor((durationMinutes * 60) / stepSeconds),
    );
    const count = stepCount + 1;
    const buffer = new Float32Array(count * POSITION_COMPONENTS);
    // A fixed GMST freezes the Earth-fixed frame at the epoch, turning the
    // prediction into an inertial orbit ring (essential for GEO, whose
    // ground track is otherwise a single point).
    const fixedGmst =
      frame === "inertial"
        ? gstime(jday(new Date(startTimeMs)))
        : null;

    for (let step = 0; step <= stepCount; step += 1) {
      const julianDate = jday(
        new Date(startTimeMs + step * stepSeconds * 1000),
      );
      const gmst = fixedGmst ?? gstime(julianDate);
      const positionAndVelocity = sgp4(
        satrec,
        (julianDate - satrec.jdsatepoch) * MINUTES_PER_DAY,
      );
      const offset = step * POSITION_COMPONENTS;

      if (!positionAndVelocity) {
        buffer[offset] = Number.NaN;
        buffer[offset + 1] = Number.NaN;
        buffer[offset + 2] = Number.NaN;
        continue;
      }

      writeGeodeticPosition(
        positionAndVelocity.position,
        gmst,
        buffer,
        offset,
      );
    }

    return { count, buffer };
  }

  /** Exposed for diagnostics and tests. */
  getRegime(satelliteIndex: number): OrbitalRegime {
    return REGIME_BY_CODE[this.regimes[satelliteIndex]] ?? "LEO";
  }
}