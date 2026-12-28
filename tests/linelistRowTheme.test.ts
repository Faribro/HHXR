import test from "node:test";
import assert from "node:assert/strict";
import {
  computeInmateThemeCounts,
  resolveInmateRowTheme,
} from "../lib/linelistRowTheme.ts";

test("resolveInmateRowTheme maps all 5 clinical states to exact Light Comic-Swiss colors", () => {
  const normal = resolveInmateRowTheme({ cxrResult: "Normal" });
  assert.equal(normal.key, "NORMAL");
  assert.ok(normal.rowBgClass.includes("#ECFDF5"));
  assert.equal(normal.filledSegments, 1);

  const suspected = resolveInmateRowTheme({ isSuspected: true, cxrResult: "Suspected TB" });
  assert.equal(suspected.key, "SUSPECTED");
  assert.ok(suspected.rowBgClass.includes("#FEF9C3"));
  assert.equal(suspected.filledSegments, 2);

  const referred = resolveInmateRowTheme({
    isSuspected: true,
    referredDate: "2026-04-10",
  });
  assert.equal(referred.key, "REFERRED");
  assert.ok(referred.rowBgClass.includes("#E0F2FE"));
  assert.equal(referred.filledSegments, 3);

  const diagnosed = resolveInmateRowTheme({
    isSuspected: true,
    referredDate: "2026-04-10",
    isTbPositive: true,
    tbTxInitiated: false,
  });
  assert.equal(diagnosed.key, "DIAGNOSED");
  assert.ok(diagnosed.rowBgClass.includes("#FFE4E6"));
  assert.equal(diagnosed.filledSegments, 4);

  const tbTxDone = resolveInmateRowTheme({
    isTbPositive: true,
    tbTxInitiated: true,
  });
  assert.equal(tbTxDone.key, "TX_INITIATED");
  assert.ok(tbTxDone.rowBgClass.includes("#DCFCE7"));
  assert.equal(tbTxDone.filledSegments, 5);

  const hivOnlyArtDone = resolveInmateRowTheme({
    isHivPositive: true,
    artInitiated: true,
  });
  assert.equal(hivOnlyArtDone.key, "TX_INITIATED");
  assert.ok(hivOnlyArtDone.rowBgClass.includes("#DCFCE7"));
});

test("clinical safety edge case: TB+ & HIV+ with TB Tx initiated but ART pending stays DIAGNOSED (light red)", () => {
  const coInfectedPendingArt = resolveInmateRowTheme({
    isTbPositive: true,
    isHivPositive: true,
    tbTxInitiated: true,
    artInitiated: false,
  });
  assert.equal(coInfectedPendingArt.key, "DIAGNOSED");
  assert.ok(coInfectedPendingArt.rowBgClass.includes("#FFE4E6"));

  const coInfectedBothDone = resolveInmateRowTheme({
    isTbPositive: true,
    isHivPositive: true,
    tbTxInitiated: true,
    artInitiated: true,
  });
  assert.equal(coInfectedBothDone.key, "TX_INITIATED");
  assert.ok(coInfectedBothDone.rowBgClass.includes("#DCFCE7"));
});

test("computeInmateThemeCounts buckets sum strictly to ALL", () => {
  const sample = [
    { cxrResult: "Normal" },
    { cxrResult: "Normal" },
    { isSuspected: true, cxrResult: "Suspected TB" },
    { isSuspected: true, referredDate: "2026-04-10" },
    { isSuspected: true, referredDate: "2026-04-10", isTbPositive: true, tbTxInitiated: false },
    { isTbPositive: true, tbTxInitiated: true },
    { isHivPositive: true, artInitiated: true },
    { isTbPositive: true, isHivPositive: true, tbTxInitiated: true, artInitiated: false },
  ];
  const counts = computeInmateThemeCounts(sample);
  assert.equal(counts.ALL, sample.length);
  assert.equal(counts.NORMAL, 2);
  assert.equal(counts.SUSPECTED, 1);
  assert.equal(counts.REFERRED, 1);
  assert.equal(counts.DIAGNOSED, 2);
  assert.equal(counts.TX_INITIATED, 2);
  assert.equal(
    counts.NORMAL + counts.SUSPECTED + counts.REFERRED + counts.DIAGNOSED + counts.TX_INITIATED,
    counts.ALL
  );
});
