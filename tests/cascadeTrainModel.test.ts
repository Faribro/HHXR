import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  TRAIN_COUPLER_KEYS,
  TRAIN_STAGE_SPECS,
  deriveTrainState,
  shouldShowSteam,
} from "../components/hhxr/cascadeTrainModel.ts";

test("Pass 27C: TRAIN_STAGE_SPECS orders 6 cars 01 -> 06 with Royal Violet 03 Referred and 5 couplers", () => {
  assert.equal(TRAIN_STAGE_SPECS.length, 6);
  assert.deepEqual(
    TRAIN_STAGE_SPECS.map((s) => s.badge),
    ["01", "02", "03", "04", "05", "06"]
  );
  assert.deepEqual(
    TRAIN_STAGE_SPECS.map((s) => s.key),
    ["screened", "suspected", "referred", "diagnosed", "tbTx", "artTx"]
  );
  assert.deepEqual(
    TRAIN_STAGE_SPECS.map((s) => s.bandColor),
    ["#1E3A8A", "#D97706", "#6D28D9", "#DC2626", "#0284C7", "#16A34A"]
  );
  assert.equal(TRAIN_COUPLER_KEYS.length, 5);
  assert.deepEqual(TRAIN_COUPLER_KEYS, ["01-02", "02-03", "03-04", "04-05", "05-06"]);
});

test("deriveTrainState resolves depot, paused, dispatching, idle, and reduced deterministically", () => {
  assert.equal(
    deriveTrainState({ screened: 0, userPaused: false, isDispatching: false, reducedMotion: false }),
    "depot"
  );
  assert.equal(
    deriveTrainState({ screened: 5, userPaused: true, isDispatching: false, reducedMotion: false }),
    "paused"
  );
  assert.equal(
    deriveTrainState({ screened: 5, userPaused: false, isDispatching: true, reducedMotion: false }),
    "dispatching"
  );
  assert.equal(
    deriveTrainState({ screened: 5, userPaused: false, isDispatching: false, reducedMotion: false }),
    "idle"
  );
  assert.equal(
    deriveTrainState({ screened: 5, userPaused: false, isDispatching: true, reducedMotion: true }),
    "reduced"
  );
});

test("shouldShowSteam suppresses steam in depot, paused, and reduced states", () => {
  assert.equal(shouldShowSteam("depot", 0), false);
  assert.equal(shouldShowSteam("paused", 10), false);
  assert.equal(shouldShowSteam("reduced", 10), false);
  assert.equal(shouldShowSteam("idle", 10), true);
  assert.equal(shouldShowSteam("dispatching", 10), true);
});

test("Pass 27B/27C: CascadeKpiStrip renders 6 cars, Pending Referral sub-note, and grounded 3-layer track", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "components/hhxr/CascadeKpiStrip.tsx"),
    "utf8"
  );
  assert.equal(src.includes('data-testid="grounded-railway-track"'), true);
  assert.equal(src.includes("hhxr-ballast-pattern"), true);
  assert.equal(src.includes("hhxr-sleeper-pattern"), true);
  assert.equal(src.includes("trussLattice"), false);
  assert.equal(src.includes('data-testid="viaduct-bridge"'), false);
  assert.equal(src.includes("From Suspected Pool"), true);
  assert.equal(src.includes("Pending Referral"), true);
  assert.equal(src.includes("Referred •"), false);
});

test("Pass 30D: Car 04 renders double-deck horizontal split (TB top / HIV bottom) with zero diagonal SVG", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "components/hhxr/CascadeKpiStrip.tsx"),
    "utf8"
  );
  assert.equal(src.includes('data-testid="car-04-double-deck"'), true);
  assert.equal(src.includes('data-testid="car-04-diagonal-split"'), false);
  assert.equal(src.includes('points="0,100 100,0 100,100"'), false);
  assert.equal(src.includes('points="18,100 100,18 100,100"'), false);
  assert.equal(src.includes("TB Diagnosed"), true);
  assert.equal(src.includes("TB-only"), true);
  assert.equal(src.includes("HIV+"), true);
  assert.equal(src.includes("HIV-only"), true);
  assert.equal(src.includes("have TB-HIV"), true);
  assert.equal(src.includes("↳ 0 TB-HIV co-infected"), true);
  assert.equal(src.includes("#FDF2F8"), true);
  assert.equal(src.includes("#E11D48"), true);
  assert.equal(src.includes("#9D174D"), true);
  assert.equal(src.includes("unique diagnosed"), true);
});
