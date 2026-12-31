import assert from "node:assert/strict";
import test from "node:test";
import {
  canShowMedicalFilesButton,
  createSessionProbeTracker,
  resolveEffectiveHeaderRole,
} from "../lib/auth/headerSessionGuard.ts";

test("Pass 64C: Medical Files header button strictly hidden for unauth / SPM / ME and shown immediately for PM", () => {
  // Unauthenticated hides Medical Files
  assert.equal(
    canShowMedicalFilesButton(
      resolveEffectiveHeaderRole({ sessionRole: null, probedRole: null, serverRole: null })
    ),
    false
  );

  // SPM / ME strictly hide Medical Files
  assert.equal(
    canShowMedicalFilesButton(
      resolveEffectiveHeaderRole({ sessionRole: "SPM", probedRole: null, serverRole: null })
    ),
    false
  );
  assert.equal(
    canShowMedicalFilesButton(
      resolveEffectiveHeaderRole({ sessionRole: "ME", probedRole: "PM", serverRole: "PM" })
    ),
    false
  );

  // Immediate post-login transition: stale SessionProvider (null) falls back to fresh probedRole or serverRole PM
  assert.equal(
    canShowMedicalFilesButton(
      resolveEffectiveHeaderRole({ sessionRole: null, probedRole: "PM", serverRole: null })
    ),
    true
  );
  assert.equal(
    canShowMedicalFilesButton(
      resolveEffectiveHeaderRole({ sessionRole: null, probedRole: null, serverRole: "PM" })
    ),
    true
  );
});

test("Pass 64C: Stale in-flight pre-login 401 CANNOT overwrite newer authenticated 200 PM session", () => {
  const tracker = createSessionProbeTracker(null);

  // Request 1 starts BEFORE OTP verify (will return 401 slowly)
  const reqPreLogin = tracker.begin();
  assert.equal(reqPreLogin.isCurrent(), true);

  // Request 2 starts AFTER OTP verify (returns 200 PM quickly)
  const reqPostLogin = tracker.begin();
  assert.equal(reqPreLogin.isCurrent(), false, "Pre-login ticket must be superseded");
  assert.equal(reqPostLogin.isCurrent(), true);

  const postCommit = tracker.commit(reqPostLogin.seq, {
    status: 200,
    role: "PM",
    email: "pm@allianceindia.org",
  });
  assert.equal(postCommit.applied, true);
  assert.equal(postCommit.role, "PM");

  // Stale 401 finally arrives — MUST be dropped!
  const staleCommit = tracker.commit(reqPreLogin.seq, {
    status: 401,
    role: null,
    email: null,
  });
  assert.equal(staleCommit.applied, false);
  assert.equal(tracker.getCurrentRole(), "PM");
  assert.equal(canShowMedicalFilesButton(tracker.getCurrentRole()), true);

  // A subsequent fresh 401 (e.g., actual sign-out / expired cookie) DOES clear role
  const reqLogout = tracker.begin();
  const logoutCommit = tracker.commit(reqLogout.seq, {
    status: 401,
    role: null,
    email: null,
  });
  assert.equal(logoutCommit.applied, true);
  assert.equal(tracker.getCurrentRole(), null);
  assert.equal(canShowMedicalFilesButton(tracker.getCurrentRole()), false);
});
