import test from "node:test";
import assert from "node:assert/strict";
import {
  createInitialLockGateState,
  deriveGatePhase,
  GATE_HOLD_TIME_SEC,
  INTRO_HOLD_TIME_SEC,
  lockGateReducer,
  resolvePlaybackPhaseAction,
} from "../lib/lockGateMachine.ts";
import { filterMapStatesForSession } from "../lib/stateMapModel.ts";
import { evaluateAuthorizedScope } from "../lib/auth/authorization.ts";
import {
  computeKeypadAnchorTransform,
  computeObjectCoverRect,
  KEYPAD_BASE_HEIGHT,
  KEYPAD_BASE_WIDTH,
  sampleRawLockPlate,
} from "../lib/lockPlateTrack.ts";

test("resolvePlaybackPhaseAction pauses at 6.917s intro IDR and plays/falls back cleanly on unlock", () => {
  assert.equal(INTRO_HOLD_TIME_SEC, 6.917);
  assert.equal(GATE_HOLD_TIME_SEC, 7.0);
  assert.equal(
    resolvePlaybackPhaseAction({ phase: "INTRO_PLAYING", currentTimeSec: 3.2 }),
    "NONE"
  );
  assert.equal(
    resolvePlaybackPhaseAction({ phase: "INTRO_PLAYING", currentTimeSec: 6.917 }),
    "PAUSE_AT_HOLD"
  );
  assert.equal(
    resolvePlaybackPhaseAction({ phase: "INTRO_PLAYING", currentTimeSec: 0, readyState: 0 }),
    "FALLBACK_STATIC"
  );
  assert.equal(
    resolvePlaybackPhaseAction({ phase: "INTRO_PLAYING", currentTimeSec: 2.0, hasError: true }),
    "FALLBACK_STATIC"
  );
  assert.equal(
    resolvePlaybackPhaseAction({
      phase: "UNLOCKING_GATE",
      currentTimeSec: 7.0,
      readyState: 4,
    }),
    "RESUME_DIRECT"
  );
  assert.equal(
    resolvePlaybackPhaseAction({
      phase: "UNLOCKING_GATE",
      currentTimeSec: 3.1,
      readyState: 4,
    }),
    "SEEK_TO_HOLD_THEN_PLAY"
  );
  assert.equal(
    resolvePlaybackPhaseAction({
      phase: "UNLOCKING_GATE",
      currentTimeSec: 7.0,
      reducedMotion: true,
    }),
    "REDIRECT_NOW"
  );
  assert.equal(
    resolvePlaybackPhaseAction({
      phase: "UNLOCKING_GATE",
      currentTimeSec: 0,
      readyState: 0,
    }),
    "REDIRECT_NOW"
  );
});

test("gatePhase stays hard-locked in LOCKED_HOLD until otpVerifySucceeded === true", () => {
  const s0 = createInitialLockGateState({ skipIntro: false });
  assert.equal(deriveGatePhase(s0), "INTRO_PLAYING");
  assert.equal(s0.otpVerifySucceeded, false);

  // Even after VIDEO_SETTLE / SKIP_INTRO / VIDEO_ERROR, never unlocks
  const sHold = lockGateReducer(s0, { type: "VIDEO_SETTLE" });
  assert.equal(deriveGatePhase(sHold), "LOCKED_HOLD");
  assert.equal(sHold.otpVerifySucceeded, false);

  const sOpenedPremature = lockGateReducer(sHold, { type: "GATE_OPENED" });
  assert.equal(deriveGatePhase(sOpenedPremature), "LOCKED_HOLD");

  // Only VERIFYING -> UNLOCK_OK sets otpVerifySucceeded and enters UNLOCKING
  const sReady = lockGateReducer(sHold, { type: "SETTLE_DONE" });
  const sVerifying = lockGateReducer(sReady, { type: "SUBMIT" });
  const sUnlocked = lockGateReducer(sVerifying, {
    type: "UNLOCK_OK",
    redirectUrl: "/dashboard/pm",
  });
  assert.equal(sUnlocked.otpVerifySucceeded, true);
  assert.equal(deriveGatePhase(sUnlocked), "UNLOCKING");

  const sRedirect = lockGateReducer(sUnlocked, { type: "GATE_OPENED" });
  assert.equal(deriveGatePhase(sRedirect), "REDIRECTING");
});

test("filterMapStatesForSession enforces PM=all 8 states and SPM/ME=assigned state only", () => {
  const allRows = ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"].map((code) => ({
    stateCode: code,
    stateName: code,
    screened: 100,
    pendingFollowUp: 10,
    diagnosedTotal: 5,
  }));

  const pmNodes = filterMapStatesForSession(allRows, {
    user: { role: "PM", states: ["*"], isApproved: true },
  });
  assert.equal(pmNodes.length, 8);

  const spmGjNodes = filterMapStatesForSession(allRows, {
    user: { role: "SPM", states: ["GJ"], isApproved: true },
  });
  assert.deepEqual(
    spmGjNodes.map((n) => n.code),
    ["GJ"]
  );

  const unauthNodes = filterMapStatesForSession(allRows, null);
  assert.equal(unauthNodes.length, 0);

  // Read-only viewer fails closed with 403 on write mutations
  const viewerWrite = evaluateAuthorizedScope(
    {
      user: { role: "ME", states: ["GJ"], isApproved: true, canWriteSheets: false },
    },
    { state: "GJ", requireWrite: true }
  );
  assert.equal(viewerWrite.ok, false);
  if (!viewerWrite.ok) assert.equal(viewerWrite.status, 403);
});

test("computeObjectCoverRect handles 16:9, wide-short, tall-narrow, and ultrawide viewports", () => {
  const exact = computeObjectCoverRect(1280, 720, 1280, 720);
  assert.equal(exact.left, 0);
  assert.equal(exact.top, 0);
  assert.equal(exact.width, 1280);
  assert.equal(exact.height, 720);
  assert.equal(exact.scale, 1);

  const wideShort = computeObjectCoverRect(1280, 612, 1280, 720);
  assert.equal(wideShort.left, 0);
  assert.equal(wideShort.top, -54);
  assert.equal(wideShort.width, 1280);
  assert.equal(wideShort.height, 720);

  const tallNarrow = computeObjectCoverRect(390, 844, 1280, 720);
  assert.ok(tallNarrow.top === 0);
  assert.ok(tallNarrow.left < 0);
  assert.ok(tallNarrow.width > 390);
  assert.equal(Math.round(tallNarrow.height), 844);

  const ultrawide = computeObjectCoverRect(2560, 900, 1280, 720);
  assert.equal(ultrawide.left, 0);
  assert.equal(ultrawide.width, 2560);
  assert.equal(ultrawide.height, 1440);
  assert.equal(ultrawide.top, -270);
});

test("computeKeypadAnchorTransform maps raw [0..1] plate coordinates accurately and clamps safely", () => {
  const cover = computeObjectCoverRect(1280, 720, 1280, 720);
  const start = sampleRawLockPlate(0);
  const mid = sampleRawLockPlate(3.5);
  const end = sampleRawLockPlate(6.917);

  const tfStart = computeKeypadAnchorTransform(start, cover);
  const tfMid = computeKeypadAnchorTransform(mid, cover);
  const tfEnd = computeKeypadAnchorTransform(end, cover);

  assert.ok(tfStart.scale > 0.15 && tfStart.scale < 0.25);
  assert.ok(tfMid.scale > tfStart.scale && tfMid.scale < tfEnd.scale);
  assert.ok(Math.abs(tfEnd.scale - 1.0) < 0.01);

  assert.equal(Math.round(tfEnd.anchorBox.centerX), Math.round(end.cx * 1280));
  assert.equal(Math.round(tfEnd.anchorBox.centerY), Math.round(end.cy * 720));
  assert.equal(Math.round(tfEnd.xPx + KEYPAD_BASE_WIDTH / 2), Math.round(tfEnd.anchorBox.centerX));
  assert.equal(Math.round(tfEnd.yPx + KEYPAD_BASE_HEIGHT / 2), Math.round(tfEnd.anchorBox.centerY));

  // Clamping safety out-of-range
  assert.deepEqual(sampleRawLockPlate(-5), start);
  assert.deepEqual(sampleRawLockPlate(99), end);
});
