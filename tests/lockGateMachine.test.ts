import assert from "node:assert/strict";
import test from "node:test";
import {
  createInitialLockGateState,
  formatCooldownLabel,
  lockGateReducer,
} from "../lib/lockGateMachine.ts";

test("lockGateReducer executes full happy path INTRO_PLAYING -> NAVIGATING", () => {
  let state = createInitialLockGateState({ skipIntro: false });
  assert.equal(state.phase, "INTRO_PLAYING");

  state = lockGateReducer(state, { type: "VIDEO_SETTLE" });
  assert.equal(state.phase, "ZOOM_SETTLING");

  state = lockGateReducer(state, { type: "SETTLE_DONE" });
  assert.equal(state.phase, "LOCK_READY");

  state = lockGateReducer(state, { type: "SUBMIT" });
  assert.equal(state.phase, "VERIFYING");

  state = lockGateReducer(state, {
    type: "UNLOCK_OK",
    redirectUrl: "/dashboard/MP",
    roleLabel: "MP · SPM",
  });
  assert.equal(state.phase, "UNLOCKING_GATE");
  assert.equal(state.redirectUrl, "/dashboard/MP");
  assert.equal(state.roleLabel, "MP · SPM");

  state = lockGateReducer(state, { type: "GATE_OPENED" });
  assert.equal(state.phase, "NAVIGATING");
});

test("lockGateReducer handles skip intro, reduced motion, video fallback, and replay", () => {
  let state = createInitialLockGateState({ skipIntro: true });
  assert.equal(state.phase, "LOCK_READY");

  state = lockGateReducer(state, { type: "REPLAY_INTRO" });
  assert.equal(state.phase, "INTRO_PLAYING");

  state = lockGateReducer(state, { type: "VIDEO_ERROR" });
  assert.equal(state.useFallbackZoom, true);

  state = lockGateReducer(state, { type: "SKIP_INTRO" });
  assert.equal(state.phase, "LOCK_READY");
});

test("lockGateReducer handles denied shake, remaining attempts, and 429 cooldown lock", () => {
  let state = createInitialLockGateState({ skipIntro: true });
  state = lockGateReducer(state, { type: "SUBMIT" });
  state = lockGateReducer(state, {
    type: "UNLOCK_DENIED",
    message: "Too many failed attempts.",
    remainingAttempts: 0,
    retryAfterSeconds: 90,
  });
  assert.equal(state.phase, "DENIED_SHAKE");
  assert.equal(state.retryAfterSeconds, 90);
  assert.equal(formatCooldownLabel(90), "1m 30s");

  state = lockGateReducer(state, { type: "SHAKE_DONE" });
  assert.equal(state.phase, "LOCK_READY");

  // Cannot submit while cooldown > 0
  const blocked = lockGateReducer(state, { type: "SUBMIT" });
  assert.equal(blocked.phase, "LOCK_READY");

  state = lockGateReducer(state, { type: "COOLDOWN_TICK" });
  assert.equal(state.retryAfterSeconds, 89);
});
