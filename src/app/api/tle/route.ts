import { NextResponse } from "next/server";

import {
  CELESTRAK_ACTIVE_TLE_URL,
  CELESTRAK_FETCH_TIMEOUT_MS,
  MIN_VALID_TLE_COUNT,
  TLE_REVALIDATE_SECONDS,
} from "@/lib/constants";
import { FALLBACK_TLE_TEXT } from "@/lib/tle/fallback";
import { parseTleText } from "@/lib/tle/parse";
import type { TleApiResponse, TleRecord } from "@/types/satellite";

export const runtime = "nodejs";
export const dynamic = "force-static";
// Next.js statically analyses route config, so this must be a literal.
export const revalidate = 7200;

const FALLBACK_RECORDS: TleRecord[] = parseTleText(FALLBACK_TLE_TEXT);

function jsonResponse(
  body: TleApiResponse,
  init?: { status?: number },
): NextResponse<TleApiResponse> {
  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: {
      "Cache-Control": `public, s-maxage=${TLE_REVALIDATE_SECONDS}, stale-while-revalidate=86400`,
    },
  });
}

function fallbackResponse(reason: string): NextResponse<TleApiResponse> {
  // `reason` is intentionally logged server-side only; the client just needs
  // to know it received the bundled sample dataset.
  console.warn(`[api/tle] Serving fallback TLE dataset: ${reason}`);

  return jsonResponse({
    source: "fallback",
    fetchedAt: new Date().toISOString(),
    count: FALLBACK_RECORDS.length,
    satellites: FALLBACK_RECORDS,
  });
}

export async function GET(): Promise<NextResponse<TleApiResponse>> {
  try {
    const response = await fetch(CELESTRAK_ACTIVE_TLE_URL, {
      // Next.js Data Cache: CelesTrak is hit at most once every 2 hours.
      next: { revalidate: TLE_REVALIDATE_SECONDS },
      headers: {
        Accept: "text/plain",
        "User-Agent": "OrbitalTracker/1.0 (satellite-visualization)",
      },
      signal: AbortSignal.timeout(CELESTRAK_FETCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      return fallbackResponse(`CelesTrak responded ${response.status}`);
    }

    const payload = await response.text();
    const satellites = parseTleText(payload);

    if (satellites.length < MIN_VALID_TLE_COUNT) {
      return fallbackResponse(
        `CelesTrak payload too small (${satellites.length} records)`,
      );
    }

    return jsonResponse({
      source: "celestrak",
      fetchedAt: new Date().toISOString(),
      count: satellites.length,
      satellites,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return fallbackResponse(`CelesTrak unreachable (${message})`);
  }
}