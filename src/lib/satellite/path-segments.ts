import { altitudeToGlobeUnits } from "@/lib/satellite/geo";

export interface OrbitPathPoint {
  lat: number;
  lng: number;
  alt: number;
}

/** Never connect across failed SGP4 samples: doing so fabricates an orbit. */
export function predictionSegments(
  buffer: Float32Array,
  count: number,
): OrbitPathPoint[][] {
  const segments: OrbitPathPoint[][] = [];
  let points: OrbitPathPoint[] = [];
  const sampleCount = Math.min(count, Math.floor(buffer.length / 3));
  for (let index = 0; index < sampleCount; index += 1) {
    const offset = index * 3;
    const lat = buffer[offset];
    const lng = buffer[offset + 1];
    const altitudeKm = buffer[offset + 2];
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      !Number.isFinite(altitudeKm) ||
      altitudeKm < 0
    ) {
      if (points.length > 1) segments.push(points);
      points = [];
    } else {
      points.push({ lat, lng, alt: altitudeToGlobeUnits(altitudeKm) });
    }
  }
  if (points.length > 1) segments.push(points);
  return segments;
}
