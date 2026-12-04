import assert from "node:assert/strict";
import test from "node:test";
import { getSubsolarPosition, isSatelliteEclipsed } from "../src/lib/satellite/solar";

// Independent PyEphem apparent Sun/Greenwich sidereal time reference values.
for (const [date, lat, lng] of [
  ["2026-03-20T12:00:00Z", -0.04544, 1.85917],
  ["2026-06-21T00:00:00Z", 23.43752, -179.57303],
  ["2026-12-21T12:00:00Z", -23.43690, -0.48368],
  ["2026-09-23T18:00:00Z", -0.29046, -91.92889],
] as const) {
  test(`subsolar coordinates agree with ephemeris at ${date}`, () => {
    const actual = getSubsolarPosition(new Date(date));
    assert.ok(Math.abs(actual.lat - lat) < 0.03);
    assert.ok(Math.abs(actual.lng - lng) < 0.03);
  });
}

test("UTC rotation shifts subsolar longitude westward with time", () => {
  const noon = getSubsolarPosition(new Date("2026-03-20T12:00:00Z"));
  const later = getSubsolarPosition(new Date("2026-03-20T18:00:00Z"));
  assert.ok(Math.abs((later.lng - noon.lng) + 90) < 0.2);
});

test("cylindrical eclipse includes nightside and excludes sunward and high limb satellites", () => {
  assert.equal(isSatelliteEclipsed(0, 0, 400, 0, 0), false);
  assert.equal(isSatelliteEclipsed(0, 180, 400, 0, 0), true);
  assert.equal(isSatelliteEclipsed(0, 105, 400, 0, 0), false);
  assert.equal(isSatelliteEclipsed(0, 110, 35786, 0, 0), false);
  assert.equal(isSatelliteEclipsed(0, 179, 35786, 0, 0), true);
  assert.equal(isSatelliteEclipsed(-30, -135, 400, 30, 45), true);
  assert.equal(isSatelliteEclipsed(30, 45, 400, 30, 45), false);
});
