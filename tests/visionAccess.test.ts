import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Session } from "next-auth";
import { evaluatePmSession } from "../lib/pmSessionPolicy.ts";

function makeSession(role: "PM" | "SPM" | "ME", states: string[] = ["MP"]): Session {
  return {
    expires: "2099-01-01T00:00:00.000Z",
    user: {
      id: `user-${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@allianceindia.org`,
      name: `${role} User`,
      role,
      states,
      isApproved: true,
    },
  };
}

test("evaluatePmSession allows PM and blocks unauthenticated, SPM, and ME", () => {
  const unauth = evaluatePmSession(null);
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.status, 401);

  const spm = evaluatePmSession(makeSession("SPM", ["MH"]));
  assert.equal(spm.ok, false);
  if (!spm.ok) assert.equal(spm.status, 403);

  const me = evaluatePmSession(makeSession("ME", ["MP"]));
  assert.equal(me.ok, false);
  if (!me.ok) assert.equal(me.status, 403);

  const pm = evaluatePmSession(makeSession("PM", ["*"]));
  assert.equal(pm.ok, true);
});

test("TopHeader gates Medical Files button + AnimatedVisionEye strictly behind isPmUser (no green dot)", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "components", "hhxr", "TopHeader.tsx"),
    "utf8"
  );
  assert.match(src, /const\s+isPmUser\s*=\s*canShowMedicalFilesButton\(effectiveRole\)/);
  assert.match(src, /\{isPmUser\s*&&\s*\([\s\S]*?href="\/vision"[\s\S]*?<AnimatedVisionEye[\s\S]*?>Medical Files<\/span>/);
  assert.match(src, /data-testid="top-header-vision-btn"/);
  assert.match(src, /aria-current=\{isVisionActive\s*\?\s*"page"\s*:\s*undefined\}/);
  assert.doesNotMatch(src, />VISION<\/span>/);
  assert.doesNotMatch(src, /bg-\[#10B981\]|bg-\[#34D399\]/);

  const eyeCss = fs.readFileSync(
    path.join(process.cwd(), "components", "hhxr", "AnimatedVisionEye.module.css"),
    "utf8"
  );
  assert.match(eyeCss, /@keyframes\s+visionEyeBlink/);
  assert.match(eyeCss, /@keyframes\s+visionEyeLook/);
  assert.match(eyeCss, /@keyframes\s+visionShineLook/);
  assert.match(eyeCss, /prefers-reduced-motion:\s*reduce/);
});

test("Every /api/vision route handler enforces requirePmSession() server-side", () => {
  const apiRoot = path.join(process.cwd(), "app", "api", "vision");
  const routeFiles: string[] = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.ts") routeFiles.push(full);
    }
  };
  walk(apiRoot);

  assert.ok(routeFiles.length >= 12, `Expected >= 12 Vision API routes, found ${routeFiles.length}`);

  for (const file of routeFiles) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(process.cwd(), file);
    assert.match(content, /requirePmSession\(/, `Missing requirePmSession() in ${rel}`);
    const handlers = [...content.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|DELETE|PATCH|HEAD)\b/g)];
    assert.ok(handlers.length > 0, `No HTTP handlers found in ${rel}`);
    const guards = [...content.matchAll(/const\s+__pmGuard\s*=\s*await\s+requirePmSession\(\)/g)];
    assert.equal(
      guards.length,
      handlers.length,
      `Every handler in ${rel} must call requirePmSession() (found ${guards.length}/${handlers.length})`
    );
  }
});

test("middleware.ts protects /vision and /api/vision/* routes", () => {
  const mw = fs.readFileSync(path.join(process.cwd(), "middleware.ts"), "utf8");
  assert.match(mw, /"\/vision"/);
  assert.match(mw, /"\/vision\/:path\*"/);
  assert.match(mw, /"\/api\/vision\/:path\*"/);
  assert.match(mw, /status:\s*403/);
  assert.match(mw, /status:\s*401/);
});
