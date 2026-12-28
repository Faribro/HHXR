import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  runDeployCli,
  scanForSecrets,
  validateTargetManifest,
} from "../scripts/apps-script/deploy-sheets.mjs";

test("deploy-sheets.mjs --verify-only validates real repo templates and manifest cleanly", async () => {
  const logs: string[] = [];
  const res = await runDeployCli(["--verify-only"], {
    cwd: process.cwd(),
    logger: {
      log: (m: string) => logs.push(m),
      error: (m: string) => logs.push(m),
    },
  });
  assert.equal(res.exitCode, 0);
  assert.equal(res.mode, "verify-only");
  assert.ok((res.count || 0) >= 7);
});

test("validateTargetManifest rejects forbidden OAuth scopes and non-V8 runtime", () => {
  const errors = validateTargetManifest({
    config: {
      allowedScopesByTemplate: {
        "sheet-sync": ["https://www.googleapis.com/auth/spreadsheets.currentonly"],
      },
      forbiddenScopePatterns: ["https://www.googleapis.com/auth/drive$"],
    },
    target: { id: "t1", template: "sheet-sync" },
    files: [
      {
        name: "appsscript",
        type: "JSON",
        source: JSON.stringify({
          runtimeVersion: "DEPRECATED_ES5",
          oauthScopes: ["https://www.googleapis.com/auth/drive"],
        }),
      },
    ],
  });

  assert.ok(errors.some((e: string) => e.includes("runtimeVersion")));
  assert.ok(errors.some((e: string) => e.includes("forbidden OAuth scope")));
});

test("scanForSecrets detects hardcoded private keys and API keys", () => {
  const fakeKey = "-----BEGIN RSA" + " PRIVATE KEY-----\nabc";
  const hits = scanForSecrets([
    { name: "Code", type: "SERVER_JS", source: `const k = "${fakeKey}";` },
  ]);
  assert.ok(hits.length >= 1);
});

test("deploy-sheets.mjs --dry-run --state UP reports safe dry-run with zero mutations", async () => {
  const logs: string[] = [];
  const res = await runDeployCli(["--dry-run", "--state", "UP"], {
    cwd: path.resolve(process.cwd()),
    env: {},
    logger: {
      log: (m: string) => logs.push(m),
      error: (m: string) => logs.push(m),
    },
  });
  assert.equal(res.exitCode, 0);
  assert.equal(res.mode, "dry-run");
  assert.ok(logs.join("\n").includes("DRY_RUN_SKIPPED_NO_CREDS"));
});
