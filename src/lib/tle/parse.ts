import type { TleRecord } from "@/types/satellite";

const LINE1_PATTERN = /^1 [\dA-Z]{5}[A-Z ]/;
const LINE2_PATTERN = /^2 [\dA-Z]{5}/;
const ALPHA5_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

function isLine1(line: string): boolean {
  return line.length >= 69 && LINE1_PATTERN.test(line);
}

function isLine2(line: string): boolean {
  return line.length >= 69 && LINE2_PATTERN.test(line);
}

/** Decode a TLE catalog field, including the Alpha-5 extension (A0000+). */
function parseNoradId(field: string): number {
  const value = field.trim();

  if (/^\d+$/.test(value)) {
    return Number.parseInt(value, 10);
  }

  const prefixIndex = ALPHA5_ALPHABET.indexOf(value.charAt(0));
  if (prefixIndex >= 0 && /^\d{4}$/.test(value.slice(1))) {
    return (prefixIndex + 10) * 10_000 + Number.parseInt(value.slice(1), 10);
  }

  return Number.NaN;
}

/**
 * Parse a CelesTrak three-line TLE payload into flat records.
 *
 * Handles both three-line (name + line1 + line2) and two-line (line1 +
 * line2) entries, skips malformed rows, and never throws.
 */
export function parseTleText(raw: string): TleRecord[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);

  const records: TleRecord[] = [];
  let cursor = 0;

  while (cursor < lines.length) {
    const current = lines[cursor];
    const next = lines[cursor + 1];
    const afterNext = lines[cursor + 2];

    let name: string;
    let line1: string;
    let line2: string;

    if (isLine1(current) && next !== undefined && isLine2(next)) {
      name = `NORAD ${current.slice(2, 7).trim()}`;
      line1 = current;
      line2 = next;
      cursor += 2;
    } else if (
      next !== undefined &&
      afterNext !== undefined &&
      isLine1(next) &&
      isLine2(afterNext)
    ) {
      name = current.trim();
      line1 = next;
      line2 = afterNext;
      cursor += 3;
    } else {
      cursor += 1;
      continue;
    }

    const noradId = parseNoradId(line1.slice(2, 7));
    if (!Number.isFinite(noradId)) {
      continue;
    }

    records.push({ name, line1, line2, noradId });
  }

  return records;
}