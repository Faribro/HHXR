import test from "node:test";
import assert from "node:assert/strict";
import {
  computeOpticalWeight,
  computeStrataLayout,
  formatStageLabel,
  hashDateSeed,
} from "../components/hhxr/liquid/liquidMath.ts";

test("computeStrataLayout allocates equal 1/1/1/1 balanced and sums to 96% tank height", () => {
  const res = computeStrataLayout(
    { screened: 1, referred: 1, diagnosed: 1, tbInitiated: 1, artInitiated: 0 },
    168
  );
  assert.equal(res.strata.length, 4);
  const sum = res.strata.reduce((acc, s) => acc + s.heightPx, 0);
  assert.ok(Math.abs(sum - 168 * 0.96) < 0.01, `expected sum ~161.28, got ${sum}`);
  // Topmost gets headerSpace + band, all lower bands meet minBandPx=22
  assert.ok(res.strata[0].heightPx >= 50);
  for (let i = 1; i < res.strata.length; i++) {
    assert.ok(res.strata[i].heightPx >= 22);
  }
});

test("computeStrataLayout enforces readable 22px floors on skewed 378/97/1/1 high-volume days", () => {
  const res = computeStrataLayout(
    { screened: 378, referred: 97, diagnosed: 1, tbInitiated: 1, artInitiated: 0 },
    168
  );
  assert.equal(res.strata.length, 4);
  const sum = res.strata.reduce((acc, s) => acc + s.heightPx, 0);
  assert.ok(Math.abs(sum - 168 * 0.96) < 0.01);
  assert.ok(res.strata[0].heightPx > res.strata[1].heightPx);
  assert.ok(res.strata[1].heightPx > res.strata[2].heightPx);
  assert.ok(res.strata[2].heightPx >= 22);
  assert.ok(res.strata[3].heightPx >= 22);
});

test("computeStrataLayout omits zero-count stages (2-stage 75/8/0/0 and 5-stage with ART)", () => {
  const twoStage = computeStrataLayout(
    { screened: 75, referred: 8, diagnosed: 0, tbInitiated: 0, artInitiated: 0 },
    168
  );
  assert.deepEqual(
    twoStage.strata.map((s) => s.key),
    ["screened", "referred"]
  );
  assert.ok(twoStage.strata[0].heightPx > twoStage.strata[1].heightPx);

  const fiveStage = computeStrataLayout(
    { screened: 120, referred: 30, diagnosed: 4, tbInitiated: 3, artInitiated: 1 },
    168
  );
  assert.equal(fiveStage.strata.length, 5);
  assert.equal(fiveStage.strata[4].key, "artTx");
  for (const s of fiveStage.strata.slice(1)) {
    assert.ok(s.heightPx >= 22);
  }
});

test("computeStrataLayout handles follow-up-only (0/0/1/1) and empty dry days", () => {
  const followUp = computeStrataLayout(
    { screened: 0, referred: 0, diagnosed: 1, tbInitiated: 1, artInitiated: 0 },
    168
  );
  assert.deepEqual(
    followUp.strata.map((s) => s.key),
    ["diagnosed", "tbTx"]
  );
  assert.ok(followUp.strata[0].isTopmost);
  assert.ok(followUp.strata[0].heightPx >= 50);

  const dry = computeStrataLayout(
    { screened: 0, referred: 0, diagnosed: 0, tbInitiated: 0, artInitiated: 0 },
    168
  );
  assert.equal(dry.strata.length, 0);
  assert.equal(dry.liquidHeightPx, 0);
});

test("optical weight, deterministic seed, and dot-free label formatting", () => {
  assert.ok(computeOpticalWeight(1) > 0.1 && computeOpticalWeight(1) < 0.2);
  assert.ok(computeOpticalWeight(75) > 0.65 && computeOpticalWeight(75) < 0.8);
  assert.ok(computeOpticalWeight(378) > 0.95);
  assert.equal(hashDateSeed("2026-01-14"), hashDateSeed("2026-01-14"));
  assert.notEqual(hashDateSeed("2026-01-14"), hashDateSeed("2026-01-15"));
  assert.equal(formatStageLabel("screened", 378), "378 Screened");
  assert.equal(formatStageLabel("tbTx", 1, false), "1 TB Tx Initiated");
  assert.equal(formatStageLabel("tbTx", 1, true), "1 TB Tx");
});

test("computeStrataLayout reserveHeaderPx=0 month cards (Jan, Feb, Mar, dry)", () => {
  // Jan' 26: 1/1/1/1/0 (ART omitted, 4 balanced waves)
  const jan = computeStrataLayout(
    { screened: 1, referred: 1, diagnosed: 1, tbInitiated: 1, artInitiated: 0 },
    170,
    { reserveHeaderPx: 0, weightMaxCap: 5 }
  );
  assert.deepEqual(
    jan.strata.map((s) => s.key),
    ["screened", "referred", "diagnosed", "tbTx"]
  );
  const janSum = jan.strata.reduce((acc, s) => acc + s.heightPx, 0);
  assert.ok(Math.abs(janSum - 170 * 0.96) < 0.01);
  // With reserveHeaderPx=0, equal counts should produce equal heights
  assert.ok(Math.abs(jan.strata[0].heightPx - jan.strata[1].heightPx) < 0.01);
  assert.ok(jan.strata[0].labelTopY < jan.strata[1].labelTopY);

  // Feb' 26: 5/4/2/1/1 (5 weighted waves)
  const feb = computeStrataLayout(
    { screened: 5, referred: 4, diagnosed: 2, tbInitiated: 1, artInitiated: 1 },
    170,
    { reserveHeaderPx: 0, weightMaxCap: 5 }
  );
  assert.equal(feb.strata.length, 5);
  assert.ok(feb.strata[0].heightPx > feb.strata[1].heightPx);
  assert.ok(feb.strata[1].heightPx > feb.strata[2].heightPx);
  assert.equal(feb.strata[0].weight, 1);
  for (const s of feb.strata) {
    assert.ok(s.heightPx >= 22);
  }

  // Mar' 26: 1/1/1/0/0 (3 waves in tank; 0/1 ART ribbon rendered outside canvas)
  const mar = computeStrataLayout(
    { screened: 1, referred: 1, diagnosed: 1, tbInitiated: 0, artInitiated: 0 },
    144,
    { reserveHeaderPx: 0, weightMaxCap: 5 }
  );
  assert.deepEqual(
    mar.strata.map((s) => s.key),
    ["screened", "referred", "diagnosed"]
  );
  const marSum = mar.strata.reduce((acc, s) => acc + s.heightPx, 0);
  assert.ok(Math.abs(marSum - 144 * 0.96) < 0.01);

  // Dry month (Apr' 26): zero waves
  const dryMonth = computeStrataLayout(
    { screened: 0, referred: 0, diagnosed: 0, tbInitiated: 0, artInitiated: 0 },
    170,
    { reserveHeaderPx: 0, weightMaxCap: 5 }
  );
  assert.equal(dryMonth.strata.length, 0);
  assert.equal(dryMonth.liquidHeightPx, 0);
});

test("computeStrataLayout tight-square safeguard fits 5 stages cleanly in 139x139 cell", () => {
  const tight = computeStrataLayout(
    { screened: 4, referred: 3, diagnosed: 2, tbInitiated: 1, artInitiated: 1 },
    139
  );
  assert.equal(tight.strata.length, 5);
  const sum = tight.strata.reduce((acc, s) => acc + s.heightPx, 0);
  assert.ok(Math.abs(sum - 139 * 0.96) < 0.01);
  // Topmost floor = 24 + 19 = 43, lower bands >= 19
  assert.ok(tight.strata[0].heightPx >= 43 - 0.01);
  for (let i = 1; i < tight.strata.length; i++) {
    assert.ok(tight.strata[i].heightPx >= 19 - 0.01);
  }
});
