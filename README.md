# Orbital Tracker — Live Satellite Globe

Real-time 3D satellite tracking built with Next.js (App Router), TypeScript,
Tailwind CSS, `globe.gl`, `three`, and `satellite.js`.

The render loop targets 60 FPS while SGP4 propagation runs entirely off the
main thread in a dedicated Web Worker. Position data crosses the thread
boundary as flat `Float32Array` buffers whose ownership is transferred (never
cloned) using a ping-pong buffer pattern.

## Current phase

**Phase 1 (complete):** project scaffold, shared types/constants, TLE proxy
route, fallback dataset, and the propagator worker.

**Phase 2 (complete):** full-bleed `globe.gl` UI with 10k+ particle
satellites, LEO/MEO/GEO layer toggles, search with camera flights, a Mission
Control telemetry drawer, simulation time controls, and a live FPS/worker
telemetry badge. The UI loads through a client-only dynamic import, so the
server render stays a lightweight static shell.

**Phase 3 (complete):** performance pass over the propagation and render hot
paths. The worker now computes the Julian date once per tick and uses an
early-exit geodetic solver, roughly halving 10k-object propagation time. The
globe updates particle `BufferAttribute`s directly instead of re-digesting
`particlesData` every frame, eliminating thousands of temporary objects per
frame. Search also pre-normalizes names once per catalog.

## Project tree

```text
orbital-tracker/
├── package.json
├── tsconfig.json
├── next.config.ts
├── postcss.config.mjs
├── .gitignore
├── public/                          # static assets (phase 2)
└── src/
    ├── app/
    │   ├── api/
    │   │   └── tle/
    │   │       └── route.ts         # CelesTrak proxy + fallback
    │   ├── globals.css              # Tailwind + full-bleed base styles
    │   ├── layout.tsx               # root shell / metadata
    │   └── page.tsx                 # client-only globe + glass HUD layout
    ├── components/
    │   ├── GlobeCanvas.tsx          # imperative globe.gl particles/path/ring
    │   ├── MissionControlHUD.tsx    # selected satellite glass HUD
    │   ├── TimeControlBar.tsx       # play/pause, speed, UTC reset/clock
    │   ├── SearchBar.tsx            # search + camera fly-to
    │   ├── LayerToggles.tsx         # LEO / MEO / GEO switches + counts
    │   ├── TelemetryBadge.tsx       # main FPS + worker compute ms
    │   └── icons.tsx                # dependency-free SVG icons
    ├── hooks/
    │   ├── useSatelliteWorker.ts    # worker lifecycle + ping-pong buffers
    │   ├── useSimulationTime.ts     # play/pause/speed/UTC clock
    │   └── useTelemetry.ts          # FPS + worker compute metrics
    ├── lib/
    │   ├── constants.ts             # URLs, thresholds, colors, speeds
    │   ├── satellite/
    │   │   ├── propagator-engine.ts # SatRec catalog + SGP4 loops
    │   │   ├── geodetic.ts          # allocation-free geodetic conversion
    │   │   ├── regime.ts            # LEO/MEO/GEO classification
    │   │   ├── catalog.ts           # regime counts / UI lookups
    │   │   └── geo.ts               # altitude + footprint conversions
    │   └── tle/
    │       ├── cache.ts             # IndexedDB TTL cache + localStorage
    │       ├── fallback.ts          # bundled 125-object sample TLEs
    │       └── parse.ts             # three-line/two-line TLE parser
    ├── types/
    │   ├── satellite.ts             # domain + worker protocol types
    │   └── ui.ts                    # client catalog / telemetry types
    └── workers/
        └── propagator.worker.ts     # worker message plumbing
```

## Data flow

1. `GET /api/tle` fetches CelesTrak's `active` group with
   `next: { revalidate: 7200 }`. If the request fails, times out, or returns a
   suspiciously small payload, the route serves the bundled fallback TLEs.
2. The client caches the response in IndexedDB for two hours (with a
   localStorage fallback). Fresh cache hits skip the network entirely; an
   expired entry is still used if the network is unavailable.
3. The client sends the records to `propagator.worker.ts` once. The worker
   parses each TLE with `twoline2satrec()` and classifies the orbit from mean
   motion (LEO < 2,000 km, MEO 2,000–35,000 km, GEO > 35,000 km).
4. On each propagation tick the main thread transfers a recycled
   `Float32Array` to the worker. The worker runs
   `propagate()` + `eciToGeodetic()` for the whole catalog, writes
   `[lat, lng, alt]` triplets, and transfers the buffer back.
5. The main thread renders the returned buffer at 60 FPS. Two buffers
   alternate (ping-pong), so the worker can fill one while the renderer reads
   the other — no per-frame allocations and no GC spikes. The 10k+ coordinate
   buffer lives in refs and is pushed into `globe.particlesData()`
   imperatively; React never re-renders on satellite motion.
6. Selecting a satellite (particle click or search) sends `select` + `predict`
   requests, flies the camera to the object, and opens the Mission Control
   drawer. Each prediction covers one TLE-derived orbital period, with 97–289
   samples. LEO uses an Earth-fixed trajectory; MEO/GEO use a fixed-GMST
   inertial trajectory (a GEO Earth-fixed track would otherwise be nearly
   stationary). The selected path uses
   `pathsData`; the nadir footprint uses `ringsData`.
7. Play/Pause, speed multipliers, and Reset to Live drive the simulation
   clock; the clock ref advances in a rAF loop while the UI only re-renders
   for play/pause/speed changes. A GPU shader uses the same simulated UTC
   to draw the solar terminator, ocean highlights and land-based night lights.
   The selected-satellite SUNLIT/ECLIPSE badge uses a cylindrical Earth-shadow
   approximation (no penumbra).

## Navigation

- **Drag** to orbit a full 360° around the globe and pole-to-pole.
- **Scroll** to zoom from just above the surface out to the full GEO shell.
- **Shift + scroll** to spin the globe without dragging.
- **Right-drag** to pan the camera target.
- **Reset view** restores the default camera and orbit target.
- **Search or click a satellite** to pin a pulsing highlight reticle, live
  callsign/altitude tag, and label to it, along with its gradient trajectory
  and ground footprint. MEO/GEO selections frame the full orbit ring; LEO
  selections keep the close Earth-fixed trajectory.
- **Follow Satellite** locks the camera smoothly to the target; **Clear Target**
  or `Esc` releases it.
- **Solar Shading** in Orbital Layers switches between simulated day/night and
  full-globe illumination without changing satellite visibility. Time warp,
  pause, and LIVE reset apply to solar shading too. The procedural Earth map
  and city lights use locally generated textures; no external textures are fetched.
- Quick-pick chips, collapsible layer controls, link-status telemetry,
  keyboard help, and the live-sync time dock keep the HUD compact on mobile.

## Worker protocol

All messages are defined in `src/types/satellite.ts`.

| Direction | Message | Purpose |
| --- | --- | --- |
| main → worker | `init` | Parse TLEs once, return names/NORAD IDs/regimes/period/inclination |
| main → worker | `select` | Track the inspected satellite |
| main → worker | `propagate` | Fill a transferred position buffer |
| main → worker | `predict` | One-period forward trajectory |
| worker → main | `ready` | Catalog metadata + parse time |
| worker → main | `positions` | Transferred `[lat,lng,alt]` buffer + compute ms |
| worker → main | `prediction` | Transferred trajectory buffer |
| worker → main | `error` | Recoverable error report |

## Performance notes

Measured in Node microbenchmarks on this workspace (10,000 propagated
objects, warm JIT):

| Hot path | Before | After |
| --- | --- | ---: |
| Worker propagation tick | ~27.9 ms | ~14.2 ms |
| Geodetic conversion, 10k calls | ~14.2 ms | ~4.0 ms |
| Particle position upload | three-globe re-digest + temporary objects | ~0.6 ms direct `BufferAttribute` write |

The optimized geodetic solver was compared against the original
`satellite.js` `propagate` + `eciToGeodetic` path at nine epochs from −7 to
+7 days, plus a 101-point prediction. Latitude, longitude, and altitude
matched exactly (zero observed delta), including NaN handling.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
```

Production verification:

```bash
npm run typecheck  # strict TypeScript check
npm run build      # optimized production build
npm run start      # serve the production build
```

The globe is fully procedural (dark globe material, graticules, atmosphere),
so it renders offline without texture CDNs. With no network access, `/api/tle`
serves the bundled 125-object fallback catalog; layer counts, search,
selection, paths, and footprint rings all work from that dataset. For the full
10,000+ object experience, run on a network that can reach CelesTrak — the
server route caches the live `active` group for two hours.

## Notes

- No paid APIs, API keys, or external texture CDNs are used.
- `satellite.js` is pinned to the pure-JavaScript v6 line; v7's optional WASM
  runtime pulls Node builtins into the worker bundle and is intentionally
  avoided.
- The fallback TLE snapshot is for demonstration only. SGP4 will propagate it
  far from epoch, but operational accuracy requires the live CelesTrak feed.
