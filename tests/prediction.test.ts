import assert from "node:assert/strict";
import test from "node:test";
import { eciToGeodetic, gstime, jday, sgp4, twoline2satrec } from "satellite.js";
import { PropagatorEngine } from "../src/lib/satellite/propagator-engine";
import { predictionPlan } from "../src/lib/satellite/prediction-plan";
import { predictionSegments } from "../src/lib/satellite/path-segments";
import { FALLBACK_TLE_TEXT } from "../src/lib/tle/fallback";
import { parseTleText } from "../src/lib/tle/parse";
import { REGIME_BY_CODE } from "../src/types/satellite";

const tles = parseTleText(FALLBACK_TLE_TEXT);
const engine = new PropagatorEngine();
const catalog = engine.loadTles(tles);
const time = Date.UTC(2026, 11, 2, 12);

for (const name of ["ISS (ZARYA)", "LAGEOS 1", "GPS BIIR-5", "INTELSAT"]) {
  test(`${name}: one period, correct frame and SGP4 samples`, () => {
    const index = catalog.names.findIndex((value) => value.includes(name));
    assert.notEqual(index, -1, `Missing test TLE ${name}`);
    const record = tles.find((tle) => tle.noradId === catalog.noradIds[index])!;
    const regime = REGIME_BY_CODE[catalog.regimes[index]];
    const plan = predictionPlan(regime, catalog.periodsMinutes[index]);
    const expectedSteps = Math.round(plan.durationMinutes * 60 / plan.stepSeconds);
    assert.ok(expectedSteps >= 96 && expectedSteps <= 288);
    assert.equal(plan.frame, regime === "LEO" ? "ground" : "inertial");
    assert.ok(Math.abs(plan.durationMinutes - catalog.periodsMinutes[index]) < 1e-6);
    const prediction = engine.predict(index, time, plan.durationMinutes, plan.stepSeconds, plan.frame);
    assert.equal(prediction.count, expectedSteps + 1);
    const position = engine.propagate(time, new Float32Array(catalog.count * 3)).buffer;
    for (let i = 0; i < 3; i++) assert.equal(prediction.buffer[i], position[index * 3 + i]);

    // Higher-orbit examples should trace approximately one revolution, not
    // the multiple loops produced by the old fixed 24-hour prediction.
    if (plan.frame === "inertial") {
      const direction = (step: number) => {
        const lat = prediction.buffer[step * 3] * Math.PI / 180;
        const lng = prediction.buffer[step * 3 + 1] * Math.PI / 180;
        return [Math.cos(lat) * Math.cos(lng), Math.cos(lat) * Math.sin(lng), Math.sin(lat)];
      };
      const angle = (a: number[], b: number[]) => Math.acos(Math.max(-1, Math.min(1, a.reduce((sum, value, i) => sum + value * b[i], 0))));
      let swept = 0;
      for (let step = 1; step <= expectedSteps; step++) swept += angle(direction(step - 1), direction(step));
      assert.ok(Math.abs(swept - 2 * Math.PI) < 0.1, `${name} swept ${swept} radians`);
      assert.ok(angle(direction(0), direction(expectedSteps)) < 0.1, `${name} ends near its starting direction`);
    }

    const rec = twoline2satrec(record.line1, record.line2);
    for (const step of [0, Math.floor(expectedSteps / 4), Math.floor(expectedSteps / 2), expectedSteps]) {
      const date = new Date(time + step * plan.stepSeconds * 1000);
      const jd = jday(date);
      const pv = sgp4(rec, (jd - rec.jdsatepoch) * 1440);
      assert.ok(pv);
      const gmst = gstime(jday(plan.frame === "inertial" ? new Date(time) : date));
      const geo = eciToGeodetic(pv.position, gmst);
      const expected = [geo.latitude * 180 / Math.PI, geo.longitude * 180 / Math.PI, geo.height];
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(prediction.buffer[step * 3 + i] - expected[i]) < 0.01, `${name} step ${step} coordinate ${i}`);
      }
    }
  });
}

test("invalid or decayed samples break paths instead of creating false connections", () => {
  const data = new Float32Array([0, 0, 400, 1, 1, 400, NaN, NaN, NaN, 10, 10, 400, 11, 11, 400, 12, 12, -1]);
  const paths = predictionSegments(data, 6);
  assert.deepEqual(paths.map((path) => path.map((point) => point.lat)), [[0, 1], [10, 11]]);
});

test("path plans bound sample count and tolerate invalid periods", () => {
  for (const period of [NaN, -1, 1, 100, 720, 1440, 10080]) {
    for (const regime of ["LEO", "MEO", "GEO"] as const) {
      const plan = predictionPlan(regime, period);
      const samples = Math.round(plan.durationMinutes * 60 / plan.stepSeconds);
      assert.ok(samples >= 96 && samples <= 288);
      assert.ok(Number.isFinite(plan.durationMinutes) && plan.durationMinutes > 0);
    }
  }
});
