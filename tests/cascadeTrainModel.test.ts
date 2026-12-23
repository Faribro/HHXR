import test from "node:test";
import assert from "node:assert/strict";
import {
  TRAIN_COUPLER_KEYS,
  TRAIN_STAGE_SPECS,
  deriveTrainState,
  shouldShowSteam,
} from "../components/hhxr/cascadeTrainModel.ts";

test("TRAIN_STAGE_SPECS orders 01 -> 05 with exact Swiss hex accents and 4 couplers", () => {
  assert.deepEqual(
    TRAIN_STAGE_SPECS.map((s) => s.badge),
    ["01", "02", "03", "04", "05"]
  );
  assert.deepEqual(
    TRAIN_STAGE_SPECS.map((s) => s.key),
    ["screened", "referred", "diagnosed", "tbTx", "artTx"]
  );
  assert.deepEqual(
    TRAIN_STAGE_SPECS.map((s) => s.bandColor),
    ["#1E3A8A", "#D97706", "#DC2626", "#0EA5E9", "#16A34A"]
  );
  assert.equal(TRAIN_COUPLER_KEYS.length, 4);
  assert.deepEqual(TRAIN_COUPLER_KEYS, ["01-02", "02-03", "03-04", "04-05"]);
});

test("deriveTrainState resolves depot, paused, dispatching, idle, and reduced deterministically", () => {
  assert.equal(
    deriveTrainState({ screened: 0, userPaused: false, isDispatching: false, reducedMotion: false }),
    "depot"
  );
  assert.equal(
    deriveTrainState({ screened: 7, userPaused: false, isDispatching: false, reducedMotion: true }),
    "reduced"
  );
  assert.equal(
    deriveTrainState({ screened: 7, userPaused: true, isDispatching: true, reducedMotion: false }),
    "paused"
  );
  assert.equal(
    deriveTrainState({ screened: 7, userPaused: false, isDispatching: true, reducedMotion: false }),
    "dispatching"
  );
  assert.equal(
    deriveTrainState({ screened: 7, userPaused: false, isDispatching: false, reducedMotion: false }),
    "idle"
  );
});

test("shouldShowSteam suppresses steam in depot, paused, and reduced states", () => {
  assert.equal(shouldShowSteam("idle", 7), true);
  assert.equal(shouldShowSteam("dispatching", 7), true);
  assert.equal(shouldShowSteam("depot", 0), false);
  assert.equal(shouldShowSteam("idle", 0), false);
  assert.equal(shouldShowSteam("paused", 7), false);
  assert.equal(shouldShowSteam("reduced", 7), false);
});
