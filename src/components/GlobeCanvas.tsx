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
  MeshPhongMaterial,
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

interface OrbitPathPoint {
  lat: number;
  lng: number;
  alt: number;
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
  element: HTMLDivElement;
}

export interface GlobeCanvasProps {
  catalog: SatelliteCatalog | null;
  positionsRef: MutableRefObject<Float32Array | null>;
  frameVersionRef: MutableRefObject<number>;
  predictionRef: MutableRefObject<PredictionFrame | null>;
  predictionVersionRef: MutableRefObject<number>;
  selectedIndex: number | null;
  visibleRegimes: RegimeVisibility;
  simTimeRef: MutableRefObject<number>;
  isPlaying: boolean;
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

function createHighlightElement(
  name: string,
  noradId: number,
): HTMLDivElement {
  const anchor = document.createElement("div");
  anchor.style.width = "0";
  anchor.style.height = "0";
  anchor.style.pointerEvents = "none";

  const content = document.createElement("div");
  content.className = "satellite-highlight";

  const ring = document.createElement("span");
  ring.className = "satellite-highlight__ring";

  const label = document.createElement("span");
  label.className = "satellite-highlight__label";
  label.textContent = `${name} · NORAD ${noradId}`;

  content.append(ring, label);
  anchor.appendChild(content);
  return anchor;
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
    const highlightRef = useRef<SatelliteHighlight | null>(null);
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

      const globe = new Globe(container, {
        animateIn: false,
        waitForGlobeReady: false,
      })
        .backgroundColor("#020617")
        .showGlobe(true)
        .showGraticules(true)
        .showAtmosphere(true)
        .atmosphereColor("#38bdf8")
        .atmosphereAltitude(0.15)
        .globeMaterial(
          new MeshPhongMaterial({
            color: "#0b1220",
            emissive: "#020617",
            shininess: 6,
          }),
        )
        .lights([
          new AmbientLight(0xffffff, 1.0),
          new DirectionalLight(0xffffff, 1.6),
        ])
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
        .htmlTransitionDuration(0)
        .pathPoints((object) => (object as OrbitPath).points)
        .pathPointLat((point: OrbitPathPoint) => point.lat)
        .pathPointLng((point: OrbitPathPoint) => point.lng)
        .pathPointAlt((point: OrbitPathPoint) => point.alt)
        .pathColor(
          (object: object) => REGIME_COLORS[(object as OrbitPath).regime],
        )
        .pathStroke((object: object) =>
          (object as OrbitPath).regime === "LEO" ? 1 : 1.8,
        )
        .pathDashLength(0.02)
        .pathDashGap(0.01)
        .pathDashAnimateTime(6000)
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
              highlight = {
                satelliteIndex: selected,
                lat: latitude,
                lng: longitude,
                alt: altitudeToGlobeUnits(altitudeKm),
                element: createHighlightElement(name, noradId),
              };
              highlightRef.current = highlight;
            } else {
              highlight.lat = latitude;
              highlight.lng = longitude;
              highlight.alt = altitudeToGlobeUnits(altitudeKm);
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

        // Selected satellite's 100-minute trajectory.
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
            const points: OrbitPathPoint[] = [];

            for (let index = 0; index < prediction.count; index += 1) {
              const offset = index * 3;
              const latitude = prediction.buffer[offset];
              const longitude = prediction.buffer[offset + 1];
              const altitudeKm = prediction.buffer[offset + 2];

              if (
                Number.isFinite(latitude) &&
                Number.isFinite(longitude) &&
                Number.isFinite(altitudeKm)
              ) {
                points.push({
                  lat: latitude,
                  lng: longitude,
                  alt: altitudeToGlobeUnits(altitudeKm),
                });
              }
            }

            currentGlobe.pathsData(
              points.length > 1
                ? [
                    {
                      satelliteIndex: selected,
                      regime: prediction.regime,
                      points,
                    },
                  ]
                : [],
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
      };
    }, [applyPositions, focusSatellite, syncParticleGeometry]);

    return <div ref={containerRef} className="absolute inset-0" />;
  },
);

export default GlobeCanvas;