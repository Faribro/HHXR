import assert from "node:assert/strict";
import test from "node:test";
import {
  IST_PHASE_PALETTES,
  getIstDayPhase,
  getIstHour,
} from "../components/hhxr/istDayPhase.ts";

// Helper: convert IST (UTC+05:30) wall time into an exact UTC Date
function istDate(hour: number, minute = 0): Date {
  const totalMinutesUtc = hour * 60 + minute - 330;
  const base = Date.UTC(2026, 11, 23, 0, 0, 0);
  return new Date(base + totalMinutesUtc * 60_000);
}

test("getIstDayPhase maps all 4 IST boundary windows deterministically", () => {
  assert.equal(getIstHour(istDate(5, 0)), 5);
  assert.equal(getIstDayPhase(istDate(5, 0)), "morning");
  assert.equal(getIstDayPhase(istDate(10, 59)), "morning");

  assert.equal(getIstHour(istDate(11, 0)), 11);
  assert.equal(getIstDayPhase(istDate(11, 0)), "day");
  assert.equal(getIstDayPhase(istDate(15, 37)), "day");
  assert.equal(getIstDayPhase(istDate(16, 59)), "day");

  assert.equal(getIstHour(istDate(17, 0)), 17);
  assert.equal(getIstDayPhase(istDate(17, 0)), "evening");
  assert.equal(getIstDayPhase(istDate(19, 59)), "evening");

  assert.equal(getIstHour(istDate(20, 0)), 20);
  assert.equal(getIstDayPhase(istDate(20, 0)), "night");
  assert.equal(getIstDayPhase(istDate(2, 0)), "night");
  assert.equal(getIstDayPhase(istDate(4, 59)), "night");
});

test("IST_PHASE_PALETTES disables lamps & headlamp in bright day and enables stars at night", () => {
  assert.equal(IST_PHASE_PALETTES.day.lampsLit, false);
  assert.equal(IST_PHASE_PALETTES.day.showHeadlamp, false);
  assert.equal(IST_PHASE_PALETTES.day.showClouds, true);
  assert.equal(IST_PHASE_PALETTES.day.celestialType, "sun");

  assert.equal(IST_PHASE_PALETTES.morning.showClouds, true);
  assert.equal(IST_PHASE_PALETTES.morning.celestialType, "sunrise");

  assert.equal(IST_PHASE_PALETTES.evening.showStars, true);
  assert.equal(IST_PHASE_PALETTES.evening.lampsLit, true);
  assert.equal(IST_PHASE_PALETTES.evening.celestialType, "sunset");

  assert.equal(IST_PHASE_PALETTES.night.showStars, true);
  assert.equal(IST_PHASE_PALETTES.night.showHeadlamp, true);
  assert.equal(IST_PHASE_PALETTES.night.celestialType, "moon");
});
