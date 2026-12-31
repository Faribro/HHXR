import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  classifyGoogleFetchError,
  googleApiFetch,
  isRetryableGoogleError,
  parseRetryAfterMs,
} from "../lib/googleAuth.ts";
import { reconcilePartnerEncounterMath } from "../lib/vision/driveIndex.ts";
import {
  resolveVisionCrawlState,
  STALE_INDEXING_TIMEOUT_MS,
} from "../lib/visionDriveSync.ts";
import type { VisionIndexStore } from "../lib/visionDriveIndex.ts";

test("Pass 64D.1: googleApiFetch retries HTTP 429 & transient 'fetch failed' network drops with backoff", async () => {
  // Classify error codes accurately
  assert.equal(classifyGoogleFetchError(new Error("Google API error 429 quota")), "QUOTA_429");
  assert.equal(classifyGoogleFetchError(new Error("request aborted timeout")), "TIMEOUT");
  assert.equal(classifyGoogleFetchError(new SyntaxError("Unexpected token")), "PARSE_ERROR");
  assert.equal(classifyGoogleFetchError(new TypeError("fetch failed")), "DISCOVERY_FAILED");

  // Retryable check MUST include 'fetch failed' (exact live Cloud Run MP/JK/MH bug!)
  assert.equal(isRetryableGoogleError(new TypeError("fetch failed")), true);
  assert.equal(isRetryableGoogleError(new Error("429 Too Many Requests")), true);
  assert.equal(isRetryableGoogleError(new Error("HTTP 404 Not Found")), false);

  // Retry-After parsing
  assert.equal(parseRetryAfterMs("3"), 3000);
  assert.equal(parseRetryAfterMs("999"), 15000); // capped
  assert.equal(parseRetryAfterMs(""), null);

  // Mock: attempt 1 throws 'fetch failed', attempt 2 returns HTTP 429, attempt 3 returns 200 real MP rows
  let calls = 0;
  const mockFetch: typeof fetch = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("fetch failed");
    if (calls === 2) {
      return new Response("quota exceeded", {
        status: 429,
        headers: { "retry-after": "0" },
      });
    }
    return new Response(JSON.stringify({ state: "MP", screened: 42150 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const data = await googleApiFetch<{ state: string; screened: number }>(
    "https://sheets.googleapis.com/v4/spreadsheets/mock/values/A1:B2",
    {},
    { fetchFn: mockFetch, tokenOverride: "tok", baseBackoffMs: 10, maxRetries: 3 }
  );
  assert.equal(calls, 3);
  assert.equal(data.state, "MP");
  assert.equal(data.screened, 42150);
});

test("Pass 64D.1b: sheetsEngine never silently hides failures behind fake 0s & PmConsolidatedClient renders Unavailable badge", () => {
  const engineSrc = fs.readFileSync(
    path.join(process.cwd(), "lib", "sheetsEngine.ts"),
    "utf8"
  );
  assert.match(engineSrc, /resolveStateSyncFallback/);
  assert.match(engineSrc, /isRetryableGoogleError\(err\)/);
  assert.match(engineSrc, /event:\s*"hhxr_state_sync_failed"/);
  assert.match(engineSrc, /stale:\s*true/);
  assert.match(engineSrc, /errorCode,/);

  const clientSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "hhxr", "PmConsolidatedClient.tsx"),
    "utf8"
  );
  assert.match(clientSrc, /row\.status === "error" && rowM\.screened === 0/);
  assert.match(clientSrc, /Unavailable &mdash; live sheet fetch failed/);
  assert.match(clientSrc, /STALE/);
});

test("Pass 64D.2: AKROSS Encounter vs File math enforces strict conducted - ready === missing invariant & zero 50/50 fabrication", () => {
  // Exact real numbers from user screenshot: 94,386 conducted, 82,240 readyInDrive, 23,027 missingEncounters
  const reconciled = reconcilePartnerEncounterMath({
    conducted: 94_386,
    readyInDrive: 82_240,
    missingEncounters: 23_027,
    missingDcmFiles: 20_056,
    missingPdfFiles: 18_356,
    indexedDcmFiles: null,
    indexedPdfFiles: null,
  });

  // Strict invariant ALWAYS holds: 94,386 - 71,359 === 23,027!
  assert.equal(
    reconciled.conductedEncounters - reconciled.readyEncounters,
    reconciled.missingEncounters
  );
  assert.equal(reconciled.readyEncounters, 71_359);
  assert.equal(reconciled.totalMissingFiles, 38_412);
  // NEVER fabricates Math.floor(82240 / 2) = 41,120!
  assert.equal(reconciled.availableDcmFiles, null);
  assert.equal(reconciled.availablePdfFiles, null);

  // When real Drive index counts exist, preserve exact distinct counts
  const indexed = reconcilePartnerEncounterMath({
    conducted: 94_386,
    readyInDrive: 82_240,
    missingEncounters: 23_027,
    missingDcmFiles: 20_056,
    missingPdfFiles: 18_356,
    indexedDcmFiles: 40_999,
    indexedPdfFiles: 41_241,
  });
  assert.equal(indexed.availableDcmFiles, 40_999);
  assert.equal(indexed.availablePdfFiles, 41_241);

  // MissingFilesCard uses ENCOUNTERS unit label and computes complete = conducted - missing
  const cardSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "vision", "MissingFilesCard.tsx"),
    "utf8"
  );
  assert.match(cardSrc, /ENCOUNTERS/);
  assert.match(cardSrc, /totalConducted - totalMissing/);
  assert.match(cardSrc, /missing files \(/);
});

test("Pass 64D.3 & 64D.4: DAVO indexing never spins forever & TelemetryCard never shows fake 76% alongside 0 B / 0 Nodes", () => {
  const store: VisionIndexStore = {
    index: null,
    loadedFromDisk: false,
    inFlightSync: null,
    bootMs: 0,
    progress: {
      phase: "scanning",
      pagesFetched: 1,
      nodesFetched: 0,
      keptNodes: 0,
      http403Count: 0,
      http429Count: 0,
      elapsedMs: 30_000,
      startedAtMs: 1_000,
    },
  };

  // Fresh scan stays indexing
  const active = resolveVisionCrawlState(store, 5_000);
  assert.equal(active.crawlState, "indexing");

  // Stalled scan beyond STALE_INDEXING_TIMEOUT_MS transitions cleanly to error (never stuck forever!)
  const stalled = resolveVisionCrawlState(store, 1_000 + STALE_INDEXING_TIMEOUT_MS + 1_000);
  assert.equal(stalled.crawlState, "error");
  assert.match(stalled.crawlError || "", /Retry Index/i);

  // TelemetryCard MUST NOT derive its donut ring from Tracker Sheets syncPercent
  const telSrc = fs.readFileSync(
    path.join(process.cwd(), "components", "vision", "TelemetryCard.tsx"),
    "utf8"
  );
  assert.doesNotMatch(telSrc, /gaugePercent\s*=\s*Number\.isFinite\(syncPercent\)/);
  assert.match(telSrc, /hasQuotaPct/);
  assert.match(telSrc, /Awaiting Drive file index/);

  // driveIndex.ts MUST NOT fabricate Math.floor(b.ready / 2) anywhere
  const idxSrc = fs.readFileSync(
    path.join(process.cwd(), "lib", "vision", "driveIndex.ts"),
    "utf8"
  );
  assert.doesNotMatch(idxSrc, /Math\.floor\(b\.ready\s*\/\s*2\)/);
});
