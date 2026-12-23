import assert from "node:assert/strict";
import test from "node:test";
import {
  computeScrollProgress,
  formatHeaderRouteContext,
  formatUtilityRoleLabel,
  nextScrollCompactState,
} from "../lib/useScrollHeader.ts";

test("nextScrollCompactState enforces hysteresis and short-page protection", () => {
  // Normal tall page (overflow = 1200 >= 100)
  assert.equal(nextScrollCompactState(false, 0, 2000, 800), false);
  assert.equal(nextScrollCompactState(false, 40, 2000, 800), false);
  assert.equal(nextScrollCompactState(false, 60, 2000, 800), true);

  // Hysteresis band: stays compact at 24, expands only below 16
  assert.equal(nextScrollCompactState(true, 24, 2000, 800), true);
  assert.equal(nextScrollCompactState(true, 16, 2000, 800), true);
  assert.equal(nextScrollCompactState(true, 10, 2000, 800), false);

  // Short page (overflow = 80 < 100) never compacts
  assert.equal(nextScrollCompactState(false, 60, 880, 800), false);
});

test("computeScrollProgress clamps cleanly to [0, 1]", () => {
  assert.equal(computeScrollProgress(0, 800, 800), 0);
  assert.equal(computeScrollProgress(-10, 1800, 800), 0);
  assert.equal(computeScrollProgress(250, 1800, 800), 0.25);
  assert.equal(computeScrollProgress(1500, 1800, 800), 1);
});

test("formatHeaderRouteContext formats all 5 dashboard routes accurately", () => {
  const opts = { stateName: "Madhya Pradesh", stateCode: "MP" };
  assert.equal(
    formatHeaderRouteContext("/dashboard/pm", opts),
    "ALL STATES · PM CONSOLIDATED"
  );
  assert.equal(
    formatHeaderRouteContext("/dashboard/MP", opts),
    "MADHYA PRADESH (MP) · OVERVIEW"
  );
  assert.equal(
    formatHeaderRouteContext("/dashboard/MP/2026-02", opts),
    "MADHYA PRADESH (MP) · FEB 2026"
  );
  assert.equal(
    formatHeaderRouteContext("/dashboard/MP/2026-02/2026-02-18", opts),
    "MADHYA PRADESH (MP) · 18 FEB 2026"
  );
  assert.equal(
    formatHeaderRouteContext("/dashboard/MP/2026-02/2026-02-18/MP-001/update", opts),
    "MADHYA PRADESH (MP) · UPDATE FOLLOW-UP"
  );
});

test("formatUtilityRoleLabel formats concise PM and State role pills", () => {
  assert.equal(formatUtilityRoleLabel("pm", "PM", "*"), "PM · NATIONAL");
  assert.equal(formatUtilityRoleLabel("state", "SPM", "mp"), "MP · SPM");
  assert.equal(formatUtilityRoleLabel("state", "ME", "gj"), "GJ · ME");
});
