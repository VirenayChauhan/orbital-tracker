"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import type { MutableRefObject } from "react";
import Globe from "globe.gl";
import type { GlobeInstance } from "globe.gl";
import {
  AdditiveBlending,
  AmbientLight,
  CanvasTexture,
  DynamicDrawUsage,
  DirectionalLight,
  ShaderMaterial,
  Vector3,
  Points,
  PointsMaterial,
  Sphere,
  SRGBColorSpace,
} from "three";
import type { BufferAttribute } from "three";

import { REGIME_COLORS, type SpeedMultiplier } from "@/lib/constants";
import {
  altitudeToGlobeUnits,
  footprintRadiusDegrees,
} from "@/lib/satellite/geo";
import { getSubsolarPosition } from "@/lib/satellite/solar";
import {
  predictionSegments,
  type OrbitPathPoint,
} from "@/lib/satellite/path-segments";
import {
  ORBITAL_REGIMES,
  REGIME_BY_CODE,
  type OrbitalRegime,
} from "@/types/satellite";
import type {
  PredictionFrame,
  RegimeVisibility,
  SatelliteCatalog,
} from "@/types/ui";

interface ParticlePoint {
  satelliteIndex: number;
  name: string;
  noradId: number;
  lat: number;
  lng: number;
  /** Globe-radius units (altKm / 6371). */
  alt: number;
}

/**
 * globe.gl expects `particlesData` to be an array of arrays: each data item is
 * a particle group, and `onParticleClick` resolves `group[intersection.index]`.
 * Metadata rides on the array object so each group keeps a stable identity.
 */
interface ParticleGroup extends Array<ParticlePoint> {
  regime: OrbitalRegime;
  color: string;
  /** Set by three-globe's data binder when the Points object is created. */
  __threeObjParticles?: Points;
}

interface OrbitPath {
  satelliteIndex: number;
  regime: OrbitalRegime;
  points: OrbitPathPoint[];
}

interface FootprintRing {
  lat: number;
  lng: number;
  radiusDeg: number;
}

interface SatelliteHighlight {
  satelliteIndex: number;
  lat: number;
  lng: number;
  alt: number;
  altitudeKm: number;
  element: HTMLDivElement;
  altitudeElement: HTMLSpanElement;
}

export interface GlobeCanvasProps {
  catalog: SatelliteCatalog | null;
  positionsRef: MutableRefObject<Float32Array | null>;
  frameVersionRef: MutableRefObject<number>;
  predictionRef: MutableRefObject<PredictionFrame | null>;
  predictionVersionRef: MutableRefObject<number>;
  selectedIndex: number | null;
  visibleRegimes: RegimeVisibility;
  solarShading: boolean;
  simTimeRef: MutableRefObject<number>;
  isPlaying: boolean;
  isFollowing: boolean;
  speed: SpeedMultiplier;
  requestPropagation: (timeMs: number) => void;
  requestPrediction: (satelliteIndex: number, startTimeMs: number) => void;
  onSelectSatellite: (satelliteIndex: number | null) => void;
}

export interface GlobeCanvasHandle {
  focusSatellite: (satelliteIndex: number) => void;
  resetView: () => void;
}

/**
 * SGP4 cadence target. The worker's in-flight guard naturally backs off
 * when a catalog is too large to sustain this rate.
 */
const PROPAGATION_INTERVAL_MS = 16;

/** globe.gl's internal globe radius and angular conversion. */
const GLOBE_SCENE_RADIUS = 100;
const DEG_TO_RAD = Math.PI / 180;

/** Slow, subtle footprint pulse. */
const RING_PULSE_MS = 3200;
const RING_REFRESH_MS = 500;

/** Default camera and free-navigation limits. */
const DEFAULT_VIEW = { lat: 18, lng: 0, altitude: 2.3 } as const;
const MIN_CAMERA_DISTANCE = 105;
const MAX_CAMERA_DISTANCE = 2400;
const SHIFT_WHEEL_ORBIT_SPEED = 0.004;

/**
 * Procedural deep-space backdrop. Generated locally so the scene stays
 * fully offline — no texture CDN or static image asset required.
 */
function createStarfieldDataUrl(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;

  const context = canvas.getContext("2d");
  if (!context) {
    return "";
  }

  const background = context.createRadialGradient(
    512, 256, 0, 512, 256, 620,
  );
  background.addColorStop(0, "#07101f");
  background.addColorStop(0.55, "#030712");
  background.addColorStop(1, "#010208");
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);

  let seed = 0x1f123bb5;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let index = 0; index < 1100; index += 1) {
    const x = random() * canvas.width;
    const y = random() * canvas.height;
    const radius = random() < 0.94 ? 0.45 + random() * 0.55 : 1.1 + random();
    const alpha = 0.25 + random() * 0.7;
    const tint = random();

    context.beginPath();
    context.fillStyle =
      tint > 0.82
        ? `rgba(186, 230, 253, ${alpha})`
        : tint < 0.18
          ? `rgba(254, 240, 199, ${alpha})`
          : `rgba(226, 232, 240, ${alpha})`;
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  return canvas.toDataURL("image/png");
}

type LngLat = readonly [number, number];

const LANDMASSES: ReadonlyArray<readonly LngLat[]> = [
  // North America, including Central America and the Arctic islands.
  [
    [-168, 72], [-153, 70], [-141, 60], [-132, 56], [-128, 50],
    [-124, 43], [-118, 33], [-111, 29], [-106, 23], [-98, 17],
    [-91, 16], [-87, 21], [-83, 22], [-82, 26], [-80, 31], [-76, 35],
    [-74, 40], [-68, 44], [-61, 47], [-56, 52], [-60, 58], [-68, 61],
    [-78, 68], [-91, 72], [-107, 74], [-124, 72], [-141, 70],
  ],
  // South America.
  [
    [-81, 12], [-73, 12], [-64, 10], [-55, 6], [-48, 1], [-43, -3],
    [-36, -7], [-38, -15], [-41, -22], [-48, -28], [-53, -34],
    [-59, -40], [-66, -55], [-71, -55], [-74, -46], [-75, -36],
    [-73, -26], [-77, -16], [-81, -6], [-80, 4],
  ],
  // Africa.
  [
    [-17, 36], [-3, 36], [10, 37], [23, 33], [33, 31], [35, 23],
    [43, 13], [51, 12], [46, 3], [43, -4], [40, -12], [35, -20],
    [31, -29], [21, -35], [13, -34], [8, -28], [2, -22], [-4, -16],
    [-9, -7], [-14, 3], [-17, 14], [-16, 25],
  ],
  // Europe and Asia.
  [
    [-10, 36], [-10, 44], [-6, 48], [-10, 53], [-6, 58], [4, 58],
    [5, 64], [14, 70], [28, 72], [44, 68], [59, 70], [78, 73],
    [99, 76], [119, 73], [139, 70], [158, 66], [176, 63], [178, 57],
    [166, 54], [159, 47], [146, 44], [140, 39], [131, 42], [126, 35],
    [122, 30], [116, 22], [110, 20], [108, 12], [105, 5], [100, 2],
    [96, 9], [91, 22], [86, 20], [81, 8], [77, 8], [73, 19],
    [69, 23], [62, 25], [58, 20], [52, 16], [46, 13], [41, 15],
    [36, 29], [31, 35], [26, 40], [21, 40], [16, 38], [11, 44],
    [6, 43], [1, 40],
  ],
  // Australia.
  [
    [113, -22], [114, -28], [119, -34], [128, -32], [135, -35],
    [141, -38], [148, -38], [153, -32], [153, -26], [147, -19],
    [142, -11], [135, -12], [131, -15], [125, -15], [120, -18],
  ],
  // Greenland.
  [
    [-52, 60], [-43, 60], [-32, 68], [-22, 72], [-25, 78], [-40, 82],
    [-56, 81], [-64, 76], [-60, 70],
  ],
  // Antarctica.
  [
    [-180, -72], [-150, -74], [-120, -73], [-90, -75], [-60, -73],
    [-30, -75], [0, -72], [30, -74], [60, -71], [90, -73],
    [120, -72], [150, -74], [180, -72], [180, -90], [-180, -90],
  ],
  // United Kingdom and Ireland.
  [
    [-8, 51], [-6, 55], [-5, 58], [-2, 58], [0, 54], [-1, 51],
  ],
  // Japan.
  [
    [130, 31], [133, 34], [137, 35], [140, 38], [141, 43], [145, 44],
    [143, 39], [140, 35], [136, 33],
  ],
  // Madagascar.
  [
    [48, -13], [50, -16], [49, -23], [46, -26], [44, -21], [45, -16],
  ],
  // New Zealand.
  [
    [166, -35], [171, -36], [175, -39], [178, -42], [175, -44],
    [170, -42], [167, -40],
  ],
  // Indonesia / maritime southeast Asia.
  [
    [95, 5], [103, 2], [110, -2], [116, -4], [123, -7], [132, -5],
    [140, -7], [146, -8], [141, -3], [131, 1], [121, 0], [112, 3],
    [105, 6],
  ],
];

const CITY_CENTERS: ReadonlyArray<LngLat> = [
  [-74, 40.7], [-118.2, 34], [-87.6, 41.8], [-99.1, 19.4],
  [-46.6, -23.5], [-58.4, -34.6], [-0.1, 51.5], [2.35, 48.85],
  [13.4, 52.5], [37.6, 55.75], [31.2, 30], [28, -26.2],
  [72.9, 19.1], [77.2, 28.6], [103.8, 1.35], [116.4, 39.9],
  [121.5, 31.2], [139.7, 35.7], [127, 37.6], [151.2, -33.9],
  [-79.4, 43.7], [-123.1, 49.3], [-70.6, -33.4], [18.4, -33.9],
];

interface CityLight {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

function seededRandom(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function appendPolygon(
  context: CanvasRenderingContext2D,
  polygon: readonly LngLat[],
  width: number,
  height: number,
): void {
  polygon.forEach(([lng, lat], index) => {
    const x = ((lng + 180) / 360) * width;
    const y = ((90 - lat) / 180) * height;
    if (index === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  });
  context.closePath();
}

function pointInPolygon(
  lng: number,
  lat: number,
  polygon: readonly LngLat[],
): boolean {
  let inside = false;
  for (
    let index = 0, previous = polygon.length - 1;
    index < polygon.length;
    previous = index, index += 1
  ) {
    const [xi, yi] = polygon[index];
    const [xj, yj] = polygon[previous];
    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function createCityLights(width: number, height: number): CityLight[] {
  const random = seededRandom(0x9e3779b9);
  const lights: CityLight[] = [];

  for (const [lng, lat] of CITY_CENTERS) {
    const count = 10 + Math.floor(random() * 12);
    for (let index = 0; index < count; index += 1) {
      const lightLng = lng + (random() - 0.5) * 7;
      const lightLat = lat + (random() - 0.5) * 4;
      lights.push({
        x: ((lightLng + 180) / 360) * width,
        y: ((90 - lightLat) / 180) * height,
        radius: 1.5 + random() * 4.5,
        alpha: 0.25 + random() * 0.65,
      });
    }
  }

  for (let index = 0; index < 650; index += 1) {
    const lng = random() * 360 - 180;
    const lat = random() * 130 - 55;
    if (!LANDMASSES.some((polygon) => pointInPolygon(lng, lat, polygon))) {
      continue;
    }
    lights.push({
      x: ((lng + 180) / 360) * width,
      y: ((90 - lat) / 180) * height,
      radius: 0.5 + random() * 1.8,
      alpha: 0.08 + random() * 0.3,
    });
  }

  return lights;
}

/**
 * Procedural Earth albedo + emissive city-light map. The simplified vector
 * coastlines are rendered locally into an equirectangular texture, avoiding
 * external image requests while giving the globe real geographic structure.
 */
function createEarthTextures(): {
  map: CanvasTexture;
  cityLights: CanvasTexture;
  landMask: CanvasTexture;
} {
  const width = 2048;
  const height = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");

  const lightsCanvas = document.createElement("canvas");
  lightsCanvas.width = width;
  lightsCanvas.height = height;
  const lightsContext = lightsCanvas.getContext("2d");
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = width;
  maskCanvas.height = height;
  const maskContext = maskCanvas.getContext("2d");

  if (!context || !lightsContext || !maskContext) {
    return { map: new CanvasTexture(canvas), cityLights: new CanvasTexture(lightsCanvas), landMask: new CanvasTexture(maskCanvas) };
  }

  const ocean = context.createRadialGradient(
    width * 0.42,
    height * 0.38,
    0,
    width * 0.5,
    height * 0.5,
    width * 0.72,
  );
  ocean.addColorStop(0, "#081527");
  ocean.addColorStop(0.45, "#040d1b");
  ocean.addColorStop(1, "#030712");
  context.fillStyle = ocean;
  context.fillRect(0, 0, width, height);

  // Barely visible ocean graticule, baked into the texture.
  context.strokeStyle = "rgba(56, 189, 248, 0.045)";
  context.lineWidth = 1;
  for (let lng = -180; lng <= 180; lng += 30) {
    const x = ((lng + 180) / 360) * width;
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * height;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }

  // Land base and clipped elevation mottling.
  context.beginPath();
  for (const polygon of LANDMASSES) {
    appendPolygon(context, polygon, width, height);
  }
  const landGradient = context.createLinearGradient(0, 0, 0, height);
  landGradient.addColorStop(0, "#1a3138");
  landGradient.addColorStop(0.38, "#102a2b");
  landGradient.addColorStop(0.7, "#14282a");
  landGradient.addColorStop(1, "#1a272d");
  context.fillStyle = landGradient;
  context.fill();

  const random = seededRandom(0x51f15eed);
  context.save();
  context.beginPath();
  for (const polygon of LANDMASSES) {
    appendPolygon(context, polygon, width, height);
  }
  context.clip();
  const terrainColors = [
    "rgba(41, 74, 67, 0.22)",
    "rgba(51, 78, 76, 0.16)",
    "rgba(26, 56, 56, 0.28)",
    "rgba(63, 82, 77, 0.12)",
    "rgba(16, 39, 43, 0.32)",
  ];
  for (let index = 0; index < 1800; index += 1) {
    const x = random() * width;
    const y = random() * height;
    const radiusX = 6 + random() * 55;
    const radiusY = 4 + random() * 32;
    context.beginPath();
    context.fillStyle = terrainColors[index % terrainColors.length];
    context.ellipse(x, y, radiusX, radiusY, random() * Math.PI, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  // Coastal glow followed by a crisp cyan coastline.
  for (const pass of [
    { width: 4, color: "rgba(14, 165, 233, 0.12)", blur: 8 },
    { width: 1.1, color: "rgba(103, 232, 249, 0.68)", blur: 0 },
  ]) {
    context.save();
    context.lineWidth = pass.width;
    context.strokeStyle = pass.color;
    context.shadowColor = "rgba(34, 211, 238, 0.55)";
    context.shadowBlur = pass.blur;
    for (const polygon of LANDMASSES) {
      context.beginPath();
      appendPolygon(context, polygon, width, height);
      context.stroke();
    }
    context.restore();
  }

  // A separate mask limits water specular highlights and city lights to their
  // respective surfaces; it shares the same equirectangular projection.
  maskContext.fillStyle = "black";
  maskContext.fillRect(0, 0, width, height);
  maskContext.beginPath();
  for (const polygon of LANDMASSES) appendPolygon(maskContext, polygon, width, height);
  maskContext.fillStyle = "white";
  maskContext.fill();

  lightsContext.fillStyle = "#000000";
  lightsContext.fillRect(0, 0, width, height);

  const cityLights = createCityLights(width, height);
  for (const light of cityLights) {
    const emissive = lightsContext.createRadialGradient(
      light.x,
      light.y,
      0,
      light.x,
      light.y,
      light.radius * 1.8,
    );
    emissive.addColorStop(0, `rgba(255, 236, 196, ${light.alpha})`);
    emissive.addColorStop(0.3, `rgba(255, 190, 92, ${light.alpha * 0.7})`);
    emissive.addColorStop(1, "rgba(0, 0, 0, 0)");
    lightsContext.fillStyle = emissive;
    lightsContext.fillRect(
      light.x - light.radius * 1.8,
      light.y - light.radius * 1.8,
      light.radius * 3.6,
      light.radius * 3.6,
    );
  }

  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;

  const cityLightsTexture = new CanvasTexture(lightsCanvas);
  cityLightsTexture.colorSpace = SRGBColorSpace;
  cityLightsTexture.anisotropy = 8;

  const landMask = new CanvasTexture(maskCanvas);
  landMask.anisotropy = 8;

  return { map, cityLights: cityLightsTexture, landMask };
}

/** Soft circular sprite used by the additive satellite glow layer. */
function createParticleSprite(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext("2d");
  if (context) {
    const center = size / 2;
    const gradient = context.createRadialGradient(
      center,
      center,
      0,
      center,
      center,
      center,
    );
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.25, "rgba(255,255,255,0.95)");
    gradient.addColorStop(0.55, "rgba(255,255,255,0.35)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

interface HighlightElements {
  element: HTMLDivElement;
  altitudeElement: HTMLSpanElement;
}

function createHighlightElement(
  name: string,
  noradId: number,
): HighlightElements {
  const anchor = document.createElement("div");
  anchor.style.width = "0";
  anchor.style.height = "0";
  anchor.style.pointerEvents = "none";

  const content = document.createElement("div");
  content.className = "satellite-highlight";

  const badge = document.createElement("span");
  badge.className = "satellite-highlight__tag";

  const callsign = document.createElement("span");
  callsign.className = "satellite-highlight__callsign";
  callsign.textContent = name;

  const altitude = document.createElement("span");
  altitude.className = "satellite-highlight__altitude";
  const altitudeValue = document.createElement("span");
  altitudeValue.textContent = "—";
  altitude.append("ALT ", altitudeValue, " KM");
  badge.append(callsign, altitude);

  const ring = document.createElement("span");
  ring.className = "satellite-highlight__ring";

  const label = document.createElement("span");
  label.className = "satellite-highlight__label";
  label.textContent = `${name} · NORAD ${noradId}`;

  content.append(badge, ring, label);
  anchor.appendChild(content);
  return { element: anchor, altitudeElement: altitudeValue };
}

function createParticleGroup(regime: OrbitalRegime): ParticleGroup {
  const group = [] as unknown as ParticleGroup;
  group.regime = regime;
  group.color = REGIME_COLORS[regime];
  return group;
}

function createEmptyGroups(): Record<OrbitalRegime, ParticleGroup> {
  return {
    LEO: createParticleGroup("LEO"),
    MEO: createParticleGroup("MEO"),
    GEO: createParticleGroup("GEO"),
  };
}

function createEmptyPointBuckets(): Record<OrbitalRegime, ParticlePoint[]> {
  return { LEO: [], MEO: [], GEO: [] };
}

/**
 * Full-bleed globe.gl scene.
 *
 * The 10k-satellite buffer never enters React state. A single rAF loop reads
 * the worker's latest transferred buffer from a ref and imperatively updates
 * the particles, path, and ring layers.
 */
const GlobeCanvas = forwardRef<GlobeCanvasHandle, GlobeCanvasProps>(
  function GlobeCanvas(props, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const globeRef = useRef<GlobeInstance | null>(null);
    const particleSpriteRef = useRef<CanvasTexture | null>(null);
    const earthTexturesRef = useRef<{
      map: CanvasTexture;
      cityLights: CanvasTexture;
      landMask: CanvasTexture;
    } | null>(null);
    const highlightRef = useRef<SatelliteHighlight | null>(null);
    const followRef = useRef(props.isFollowing);
    const propsRef = useRef(props);

    const catalogRef = useRef<SatelliteCatalog | null>(null);
    const groupsRef = useRef<Record<OrbitalRegime, ParticleGroup>>(
      createEmptyGroups(),
    );
    const allPointsRef = useRef<Record<OrbitalRegime, ParticlePoint[]>>(
      createEmptyPointBuckets(),
    );
    const particleRefsRef = useRef<ParticlePoint[]>([]);

    const visibleRegimesRef = useRef<RegimeVisibility>(props.visibleRegimes);
    const selectedIndexRef = useRef<number | null>(props.selectedIndex);
    const isPlayingRef = useRef(props.isPlaying);
    const pendingFocusRef = useRef<number | null>(null);
    const filtersDirtyRef = useRef(false);
    const selectionDirtyRef = useRef(false);
    const selectHandlerRef = useRef<(satelliteIndex: number) => void>(
      () => {},
    );

    useEffect(() => {
      propsRef.current = props;
    });

    const applyVisibility = useCallback(() => {
      const groups = groupsRef.current;
      const allPoints = allPointsRef.current;
      const visibility = visibleRegimesRef.current;

      for (const regime of ORBITAL_REGIMES) {
        const group = groups[regime];
        group.length = 0;

        if (visibility[regime]) {
          const points = allPoints[regime];
          for (let index = 0; index < points.length; index += 1) {
            group.push(points[index]);
          }
        }
      }
    }, []);

    const buildCatalog = useCallback(
      (catalog: SatelliteCatalog) => {
        const buckets = createEmptyPointBuckets();
        const particleRefs: ParticlePoint[] = new Array(catalog.count);

        for (let index = 0; index < catalog.count; index += 1) {
          const regime = REGIME_BY_CODE[catalog.regimes[index]] ?? "LEO";
          const noradId = catalog.noradIds[index] ?? 0;
          const point: ParticlePoint = {
            satelliteIndex: index,
            name: catalog.names[index] ?? `NORAD ${noradId}`,
            noradId,
            lat: 0,
            lng: 0,
            alt: -0.01,
          };
          particleRefs[index] = point;
          buckets[regime].push(point);
        }

        allPointsRef.current = buckets;
        particleRefsRef.current = particleRefs;
        applyVisibility();
        filtersDirtyRef.current = true;
      },
      [applyVisibility],
    );

    const applyPositions = useCallback((buffer: Float32Array) => {
      const particleRefs = particleRefsRef.current;

      for (let index = 0; index < particleRefs.length; index += 1) {
        const point = particleRefs[index];
        if (!point) {
          continue;
        }

        const offset = index * 3;
        const latitude = buffer[offset];
        const longitude = buffer[offset + 1];
        const altitudeKm = buffer[offset + 2];

        if (
          Number.isFinite(latitude) &&
          Number.isFinite(longitude) &&
          Number.isFinite(altitudeKm)
        ) {
          point.lat = latitude;
          point.lng = longitude;
          point.alt = altitudeToGlobeUnits(altitudeKm);
        } else {
          // Park invalid/decayed objects just below the surface so the globe
          // occludes them without a special visibility flag.
          point.lat = 0;
          point.lng = 0;
          point.alt = -0.01;
        }
      }
    }, []);

    /**
     * Update the particle geometry in place.
     *
     * Calling `particlesData(...)` every frame makes three-globe rebuild
     * positions through `Object.values(polar2Cartesian(...))`, allocating
     * thousands of temporary objects. Writing the same coordinates into the
     * existing `BufferAttribute` keeps the frame allocation-free.
     */
    const syncParticleGeometry = useCallback(() => {
      for (const regime of ORBITAL_REGIMES) {
        const group = groupsRef.current[regime];
        const pointsObject = group.__threeObjParticles;
        if (!pointsObject) {
          continue;
        }

        const attribute = pointsObject.geometry.getAttribute(
          "position",
        ) as BufferAttribute | undefined;
        if (!attribute || attribute.count !== group.length) {
          continue;
        }

        const positions = attribute.array as Float32Array;
        pointsObject.frustumCulled = false;

        // The required 0.6-size particle layer is sub-pixel at typical zoom.
        // Add a soft additive glow that shares the same geometry and buffer,
        // so visibility improves without another position array or draw data.
        if (!pointsObject.userData.orbitalGlow) {
          const glowMaterial = new PointsMaterial({
            color: group.color,
            size: 3,
            sizeAttenuation: true,
            map: particleSpriteRef.current ?? undefined,
            transparent: true,
            opacity: 0.5,
            depthWrite: false,
            blending: AdditiveBlending,
          });
          const glow = new Points(pointsObject.geometry, glowMaterial);
          glow.frustumCulled = false;
          pointsObject.add(glow);
          pointsObject.userData.orbitalGlow = glow;
        }

        // Keep raycasting/hover bounds valid after direct position writes.
        const boundingSphere =
          pointsObject.geometry.boundingSphere ?? new Sphere();
        boundingSphere.center.set(0, 0, 0);
        boundingSphere.radius = GLOBE_SCENE_RADIUS * 2;
        pointsObject.geometry.boundingSphere = boundingSphere;

        for (let index = 0; index < group.length; index += 1) {
          const point = group[index];
          const phi = (90 - point.lat) * DEG_TO_RAD;
          const theta = (90 - point.lng) * DEG_TO_RAD;
          const radius = GLOBE_SCENE_RADIUS * (1 + point.alt);
          const sinPhi = Math.sin(phi);
          const offset = index * 3;

          positions[offset] = radius * sinPhi * Math.cos(theta);
          positions[offset + 1] = radius * Math.cos(phi);
          positions[offset + 2] = radius * sinPhi * Math.sin(theta);
        }

        attribute.setUsage(DynamicDrawUsage);
        attribute.needsUpdate = true;
      }
    }, []);

    const resetView = useCallback(() => {
      const globe = globeRef.current;
      if (!globe) {
        return;
      }

      const controls = globe.controls();
      controls.target.set(0, 0, 0);
      controls.update();
      globe.pointOfView(DEFAULT_VIEW, 800);
    }, []);

    const focusSatellite = useCallback((satelliteIndex: number) => {
      const globe = globeRef.current;
      const positions = propsRef.current.positionsRef.current;
      if (!globe || !positions) {
        pendingFocusRef.current = satelliteIndex;
        return;
      }

      const offset = satelliteIndex * 3;
      const latitude = positions[offset];
      const longitude = positions[offset + 1];
      const altitudeKm = positions[offset + 2];

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        !Number.isFinite(altitudeKm)
      ) {
        return;
      }

      const altitudeGlobe = altitudeToGlobeUnits(altitudeKm);
      const catalog = catalogRef.current;
      const regime = catalog
        ? (REGIME_BY_CODE[catalog.regimes[satelliteIndex]] ?? "LEO")
        : "LEO";
      const useOrbitRing = regime === "MEO" || regime === "GEO";

      // LEO keeps the close ground-track view. MEO/GEO use a wider,
      // angled camera so the full inertial orbit ring is visible instead
      // of being clipped by the viewport or viewed edge-on.
      const cameraAltitude = useOrbitRing
        ? Math.max((1 + altitudeGlobe) * 2.4 - 1, altitudeGlobe + 0.8)
        : Math.max(altitudeGlobe + 0.8, 1.5);
      const viewLatitude = useOrbitRing
        ? Math.max(
            -80,
            Math.min(80, latitude + (latitude >= 0 ? 25 : -25)),
          )
        : latitude;
      const viewLongitude = useOrbitRing ? longitude + 25 : longitude;

      // Re-center the orbit target before flying so panning does not leave
      // the selected satellite framed around an off-globe pivot.
      globe.controls().target.set(0, 0, 0);
      globe.pointOfView(
        { lat: viewLatitude, lng: viewLongitude, altitude: cameraAltitude },
        1000,
      );
      pendingFocusRef.current = null;
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        focusSatellite,
        resetView,
      }),
      [focusSatellite, resetView],
    );

    selectHandlerRef.current = (satelliteIndex: number) => {
      propsRef.current.onSelectSatellite(satelliteIndex);
      focusSatellite(satelliteIndex);
    };

    useEffect(() => {
      visibleRegimesRef.current = props.visibleRegimes;
      applyVisibility();
      filtersDirtyRef.current = true;
    }, [props.visibleRegimes, applyVisibility]);

    useEffect(() => {
      selectedIndexRef.current = props.selectedIndex;
      selectionDirtyRef.current = true;
    }, [props.selectedIndex]);

    useEffect(() => {
      isPlayingRef.current = props.isPlaying;
    }, [props.isPlaying]);

    useEffect(() => {
      followRef.current = props.isFollowing;
    }, [props.isFollowing]);

    useEffect(() => {
      catalogRef.current = props.catalog;
      if (props.catalog) {
        buildCatalog(props.catalog);
      }
    }, [props.catalog, buildCatalog]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) {
        return;
      }

      const particleSprite = createParticleSprite();
      particleSpriteRef.current = particleSprite;
      const earthTextures = createEarthTextures();
      earthTexturesRef.current = earthTextures;

      const sunDirection = new Vector3(0, 0, 1);
      const solarDate = new Date();
      const material = new ShaderMaterial({
        uniforms: {
          uMap: { value: earthTextures.map },
          uCityLights: { value: earthTextures.cityLights },
          uLandMask: { value: earthTextures.landMask },
          uSunDirection: { value: sunDirection },
          uSolarShading: { value: 1 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPosition;
          void main() {
            vUv = uv;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vec4 worldPosition = modelMatrix * vec4(position, 1.0);
            vWorldPosition = worldPosition.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPosition;
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform sampler2D uCityLights;
          uniform sampler2D uLandMask;
          uniform vec3 uSunDirection;
          uniform float uSolarShading;
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPosition;
          void main() {
            vec3 normal = normalize(vWorldNormal);
            vec3 sun = normalize(uSunDirection);
            float illumination = dot(normal, sun);
            float daylight = smoothstep(-0.08, 0.08, illumination);
            float land = texture2D(uLandMask, vUv).r;
            vec3 albedo = texture2D(uMap, vUv).rgb;
            vec3 city = texture2D(uCityLights, vUv).rgb * land;
            vec3 viewDir = normalize(cameraPosition - vWorldPosition);
            vec3 halfDir = normalize(sun + viewDir);
            float specular = pow(max(dot(normal, halfDir), 0.0), 90.0) * (1.0 - land) * daylight;
            vec3 day = albedo * (0.85 + 0.8 * max(illumination, 0.0)) + vec3(0.18, 0.36, 0.48) * specular;
            vec3 night = albedo * vec3(0.17, 0.22, 0.32) + vec3(0.001, 0.003, 0.012) + city * 2.2;
            float twilight = 1.0 - smoothstep(0.0, 0.08, abs(illumination));
            vec3 tint = mix(vec3(0.015, 0.045, 0.065), vec3(0.075, 0.025, 0.007), smoothstep(-0.08, 0.08, illumination));
            vec3 shaded = mix(night, day, daylight) + tint * twilight;
            vec3 fullGlobe = albedo * 1.45;
            gl_FragColor = vec4(mix(fullGlobe, shaded, uSolarShading), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      const rimLight = new DirectionalLight(0x7dd3fc, 1.05);
      rimLight.position.set(-260, 90, -190);

      const globe = new Globe(container, {
        animateIn: false,
        waitForGlobeReady: false,
      })
        .backgroundColor("#020617")
        .showGlobe(true)
        .showGraticules(false)
        .showAtmosphere(true)
        .atmosphereColor("#0ea5e9")
        .atmosphereAltitude(0.18)
        .globeMaterial(material)
        .lights([new AmbientLight(0x94a3b8, 0.42), rimLight])
        .particlesList((object) => object as ParticlePoint[])
        .particleLat((object) => (object as ParticlePoint).lat)
        .particleLng((object) => (object as ParticlePoint).lng)
        .particleAltitude((object) => (object as ParticlePoint).alt)
        .particlesSize(0.6)
        .particlesSizeAttenuation(true)
        .particlesColor((object) => (object as ParticleGroup).color)
        .particleLabel((object) => {
          const point = object as ParticlePoint;
          return `${point.name} · NORAD ${point.noradId}`;
        })
        .htmlLat((object) => (object as SatelliteHighlight).lat)
        .htmlLng((object) => (object as SatelliteHighlight).lng)
        .htmlAltitude((object) => (object as SatelliteHighlight).alt)
        .htmlElement((object) => (object as SatelliteHighlight).element)
        .htmlElementVisibilityModifier((element, isVisible) => {
          element.style.opacity = isVisible ? "1" : "0";
        })
        .htmlTransitionDuration(0)
        .pathPoints((object) => (object as OrbitPath).points)
        .pathPointLat((point: OrbitPathPoint) => point.lat)
        .pathPointLng((point: OrbitPathPoint) => point.lng)
        .pathPointAlt((point: OrbitPathPoint) => point.alt)
        .pathColor(() => [
          "#38bdf8",
          "#818cf8",
          "rgba(56, 189, 248, 0.1)",
        ])
        .pathStroke((object: object) =>
          (object as OrbitPath).regime === "LEO" ? 1.05 : 2,
        )
        .pathDashLength(0.026)
        .pathDashGap(0.014)
        .pathDashAnimateTime(3600)
        .pathTransitionDuration(0)
        .ringLat((object) => (object as FootprintRing).lat)
        .ringLng((object) => (object as FootprintRing).lng)
        .ringAltitude(0.002)
        .ringMaxRadius((object) => (object as FootprintRing).radiusDeg)
        .ringPropagationSpeed(
          (object: object) =>
            ((object as FootprintRing).radiusDeg * 1000) / RING_PULSE_MS,
        )
        .ringRepeatPeriod(RING_PULSE_MS)
        .ringColor(() => "rgba(56,189,248,0.45)")
        .onParticleClick((particle: object) => {
          const point = particle as ParticlePoint;
          if (Number.isFinite(point.satelliteIndex)) {
            selectHandlerRef.current(point.satelliteIndex);
          }
        });

      const starfield = createStarfieldDataUrl();
      if (starfield) {
        globe.backgroundImageUrl(starfield);
      }

      globe.pointOfView(DEFAULT_VIEW);

      const controls = globe.controls();
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = true;
      controls.screenSpacePanning = true;
      controls.enableZoom = true;
      controls.enableRotate = true;
      controls.rotateSpeed = 0.8;
      controls.zoomSpeed = 1.1;
      controls.panSpeed = 0.8;
      controls.minDistance = MIN_CAMERA_DISTANCE;
      controls.maxDistance = MAX_CAMERA_DISTANCE;
      // Explicit full horizontal orbit and pole-to-pole vertical orbit.
      controls.minAzimuthAngle = -Infinity;
      controls.maxAzimuthAngle = Infinity;
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = Math.PI;

      // Shift + wheel spins the globe through a full 360° without requiring
      // a drag. Capture the event so OrbitControls does not also zoom.
      const renderer = globe.renderer();
      const canvas = renderer.domElement;
      const handleOrbitWheel = (event: WheelEvent) => {
        if (!event.shiftKey) {
          return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        const delta =
          Math.abs(event.deltaX) > Math.abs(event.deltaY)
            ? event.deltaX
            : event.deltaY;
        controls.rotateLeft(delta * SHIFT_WHEEL_ORBIT_SPEED);
      };
      canvas.addEventListener("wheel", handleOrbitWheel, {
        capture: true,
        passive: false,
      });

      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      globeRef.current = globe;

      const resize = () => {
        globe.width(container.clientWidth).height(container.clientHeight);
      };
      resize();

      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);

      let animationFrame = 0;
      let lastFrameVersion = -1;
      let lastPredictionVersion = -1;
      let lastPropagationAt = -1e9;
      let lastPropagatedSimTime = Number.NaN;
      let lastPredictionAt = performance.now();
      let lastPredictionSimTime = Number.NaN;
      let lastRingIndex: number | null = null;
      let lastRingFrameVersion = -1;
      let lastRingUpdateAt = -1e9;
      let lastHighlightIndex: number | null = null;
      let lastHighlightFrameVersion = -1;
      let lastAltitudeTagAt = -1e9;
      let lastFollowAt = performance.now();

      const tick = (now: number) => {
        const currentProps = propsRef.current;
        const currentCatalog = catalogRef.current;
        const currentGlobe = globeRef.current;

        if (!currentGlobe) {
          animationFrame = requestAnimationFrame(tick);
          return;
        }

        const simTime = currentProps.simTimeRef.current;
        const selected = selectedIndexRef.current;

        // Use the same simulated UTC for the Sun, including pause, warp, and
        // live reset. getCoords accounts for globe.gl's longitude orientation.
        solarDate.setTime(simTime);
        const subsolar = getSubsolarPosition(solarDate);
        const sunCoords = currentGlobe.getCoords(subsolar.lat, subsolar.lng, 1);
        sunDirection.set(sunCoords.x, sunCoords.y, sunCoords.z).normalize();
        material.uniforms.uSolarShading.value = currentProps.solarShading ? 1 : 0;

        if (
          pendingFocusRef.current !== null &&
          currentProps.positionsRef.current
        ) {
          const pendingFocus = pendingFocusRef.current;
          pendingFocusRef.current = null;
          focusSatellite(pendingFocus);
        }

        // Drive the worker's propagation cadence from the simulation clock.
        if (currentCatalog && currentCatalog.count > 0) {
          const shouldPropagate =
            isPlayingRef.current ||
            simTime !== lastPropagatedSimTime ||
            selectionDirtyRef.current;

          if (
            shouldPropagate &&
            now - lastPropagationAt >= PROPAGATION_INTERVAL_MS
          ) {
            currentProps.requestPropagation(simTime);
            lastPropagationAt = now;
            lastPropagatedSimTime = simTime;
          }

          if (selected !== null) {
            const shouldRefreshPrediction = isPlayingRef.current
              ? now - lastPredictionAt >= 1000
              : simTime !== lastPredictionSimTime;

            if (shouldRefreshPrediction) {
              currentProps.requestPrediction(selected, simTime);
              lastPredictionAt = now;
              lastPredictionSimTime = simTime;
            }
          }
        }

        // Imperatively push the latest transferred buffer into particlesData.
        const positions = currentProps.positionsRef.current;
        const frameVersion = currentProps.frameVersionRef.current;

        if (
          currentCatalog &&
          positions &&
          (frameVersion !== lastFrameVersion || filtersDirtyRef.current)
        ) {
          applyPositions(positions);

          if (filtersDirtyRef.current) {
            // Group membership or visibility changed: let three-globe
            // rebuild the Points objects, then update them in place.
            currentGlobe.particlesData([
              groupsRef.current.LEO,
              groupsRef.current.MEO,
              groupsRef.current.GEO,
            ]);
            filtersDirtyRef.current = false;
          } else {
            syncParticleGeometry();
          }

          lastFrameVersion = frameVersion;
        }

        // Smoothly lock the camera above the selected sub-satellite point.
        // The user's zoom/altitude and orbit orientation are preserved.
        if (followRef.current && selected !== null && positions) {
          const offset = selected * 3;
          const latitude = positions[offset];
          const longitude = positions[offset + 1];

          if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
            const currentPov = currentGlobe.pointOfView();
            const elapsed = Math.min(now - lastFollowAt, 64);
            const smoothing = 1 - Math.exp(-elapsed * 0.012);
            const lngDelta =
              ((longitude - currentPov.lng + 540) % 360) - 180;
            const nextLat =
              currentPov.lat + (latitude - currentPov.lat) * smoothing;
            const nextLng = currentPov.lng + lngDelta * smoothing;

            currentGlobe.controls().target.set(0, 0, 0);
            currentGlobe.pointOfView(
              {
                lat: nextLat,
                lng: nextLng,
                altitude: currentPov.altitude,
              },
              0,
            );
          }
        }
        lastFollowAt = now;

        // Screen-space reticle + label for the searched/selected satellite.
        if (selected === null) {
          if (lastHighlightIndex !== null) {
            currentGlobe.htmlElementsData([]);
            lastHighlightIndex = null;
            lastHighlightFrameVersion = -1;
          }
        } else if (positions) {
          const offset = selected * 3;
          const latitude = positions[offset];
          const longitude = positions[offset + 1];
          const altitudeKm = positions[offset + 2];

          if (
            Number.isFinite(latitude) &&
            Number.isFinite(longitude) &&
            Number.isFinite(altitudeKm)
          ) {
            const selectionChanged = lastHighlightIndex !== selected;
            let highlight = highlightRef.current;

            if (!highlight || highlight.satelliteIndex !== selected) {
              const noradId = currentCatalog?.noradIds[selected] ?? 0;
              const name =
                currentCatalog?.names[selected] ?? `NORAD ${noradId}`;
              const elements = createHighlightElement(name, noradId);
              highlight = {
                satelliteIndex: selected,
                lat: latitude,
                lng: longitude,
                alt: altitudeToGlobeUnits(altitudeKm),
                altitudeKm,
                element: elements.element,
                altitudeElement: elements.altitudeElement,
              };
              highlightRef.current = highlight;
              lastAltitudeTagAt = -1e9;
            } else {
              highlight.lat = latitude;
              highlight.lng = longitude;
              highlight.alt = altitudeToGlobeUnits(altitudeKm);
              highlight.altitudeKm = altitudeKm;
            }

            if (now - lastAltitudeTagAt >= 100) {
              const altitudeText = altitudeKm.toLocaleString(undefined, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              });
              if (highlight.altitudeElement.textContent !== altitudeText) {
                highlight.altitudeElement.textContent = altitudeText;
              }
              lastAltitudeTagAt = now;
            }

            if (
              selectionChanged ||
              frameVersion !== lastHighlightFrameVersion
            ) {
              currentGlobe.htmlElementsData([highlight]);
              lastHighlightFrameVersion = frameVersion;
            }

            lastHighlightIndex = selected;
          } else if (lastHighlightIndex !== null) {
            currentGlobe.htmlElementsData([]);
            lastHighlightIndex = null;
            lastHighlightFrameVersion = -1;
          }
        }

        // Selected satellite's one-period trajectory.
        const predictionVersion = currentProps.predictionVersionRef.current;
        if (
          selectionDirtyRef.current ||
          predictionVersion !== lastPredictionVersion
        ) {
          const prediction = currentProps.predictionRef.current;

          if (
            selected !== null &&
            prediction &&
            prediction.satelliteIndex === selected
          ) {
            const segments = predictionSegments(
              prediction.buffer,
              prediction.count,
            );
            currentGlobe.pathsData(
              segments.map((points) => ({
                satelliteIndex: selected,
                regime: prediction.regime,
                points,
              })),
            );
          } else {
            currentGlobe.pathsData([]);
          }

          lastPredictionVersion = predictionVersion;
        }

        // Ground footprint ring tracks the selected satellite.
        if (selected === null) {
          if (lastRingIndex !== null) {
            currentGlobe.ringsData([]);
            lastRingIndex = null;
          }
        } else if (
          positions &&
          (selectionDirtyRef.current ||
            selected !== lastRingIndex ||
            (frameVersion !== lastRingFrameVersion &&
              now - lastRingUpdateAt >= RING_REFRESH_MS))
        ) {
          const offset = selected * 3;
          const latitude = positions[offset];
          const longitude = positions[offset + 1];
          const altitudeKm = positions[offset + 2];

          if (
            Number.isFinite(latitude) &&
            Number.isFinite(longitude) &&
            Number.isFinite(altitudeKm)
          ) {
            const ring: FootprintRing = {
              lat: latitude,
              lng: longitude,
              radiusDeg: footprintRadiusDegrees(altitudeKm),
            };
            currentGlobe.ringsData([ring]);
          } else {
            currentGlobe.ringsData([]);
          }

          lastRingIndex = selected;
          lastRingFrameVersion = frameVersion;
          lastRingUpdateAt = now;
        }

        selectionDirtyRef.current = false;
        animationFrame = requestAnimationFrame(tick);
      };

      animationFrame = requestAnimationFrame(tick);

      return () => {
        cancelAnimationFrame(animationFrame);
        resizeObserver.disconnect();
        canvas.removeEventListener("wheel", handleOrbitWheel, {
          capture: true,
        });
        globe._destructor();
        globeRef.current = null;
        particleSprite.dispose();
        particleSpriteRef.current = null;
        earthTextures.map.dispose();
        earthTextures.cityLights.dispose();
        earthTextures.landMask.dispose();
        material.dispose();
        earthTexturesRef.current = null;
      };
    }, [applyPositions, focusSatellite, syncParticleGeometry]);

    return <div ref={containerRef} className="absolute inset-0" />;
  },
);

export default GlobeCanvas;