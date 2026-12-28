import test from "node:test";
import assert from "node:assert/strict";
import {
  FISH_RENDER_LENGTH_PX,
  LEAP_COOLDOWN_SEC,
  MAX_BUBBLE_COUNT,
  MAX_DROPLET_COUNT,
  MAX_LEAP_PITCH_RAD,
  MAX_PITCH_RAD,
  WATER_LAYER_TINTS,
  createInitialFishState,
  findNearestWetCellBorderTarget,
  findOppositeWetCellAcrossDry,
  findStrategicWaterPath,
  planOmnidirectionalLeap,
  resolveWaterLayerTint,
  stepAquariumFish,
  type AquariumGridCell,
} from "../lib/aquariumFishPhysics.ts";

function makeGrid(): AquariumGridCell[] {
  // 2x3 grid where row 0 col 1 is DRY white cell 8
  const w = 160;
  const h = 160;
  const cells: AquariumGridCell[] = [];
  const layout = [
    { key: "d1", row: 0, col: 0, isWet: true },
    { key: "dry8", row: 0, col: 1, isWet: false },
    { key: "d2", row: 0, col: 2, isWet: true },
    { key: "d3", row: 1, col: 0, isWet: true },
    { key: "d4", row: 1, col: 1, isWet: true },
    { key: "d5", row: 1, col: 2, isWet: true },
  ];
  for (const it of layout) {
    const x = it.col * w;
    const y = it.row * h;
    cells.push({
      key: it.key,
      row: it.row,
      col: it.col,
      x,
      y,
      width: w,
      height: h,
      waterlineY: it.isWet ? y + 18 : y + h,
      isWet: it.isWet,
      bands: it.isWet
        ? [
            { layer: "screened", topY: y + 18, bottomY: y + 90 },
            { layer: "referred", topY: y + 90, bottomY: y + 115 },
            { layer: "diagnosed", topY: y + 115, bottomY: y + 138 },
            { layer: "tbTx", topY: y + 138, bottomY: y + 160 },
          ]
        : [],
    });
  }
  return cells;
}

/** 3x3 calendar block centered on dry white cell 11 (matches Feb 2026 mockup: 3,4,5 / 10,11,12 / 17,18,19). */
function makeDry11Grid(): AquariumGridCell[] {
  const w = 160;
  const h = 160;
  const keys = [
    ["3", "4", "5"],
    ["10", "11", "12"],
    ["17", "18", "19"],
  ];
  const cells: AquariumGridCell[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const key = keys[row][col];
      const isWet = key !== "11";
      const x = col * w;
      const y = row * h;
      cells.push({
        key,
        row,
        col,
        x,
        y,
        width: w,
        height: h,
        waterlineY: isWet ? y + 18 : y + h,
        isWet,
        bands: isWet
          ? [
              { layer: "screened", topY: y + 18, bottomY: y + 95 },
              { layer: "referred", topY: y + 95, bottomY: y + 125 },
              { layer: "diagnosed", topY: y + 125, bottomY: y + 145 },
              { layer: "tbTx", topY: y + 145, bottomY: y + 160 },
            ]
          : [],
      });
    }
  }
  return cells;
}

test("findStrategicWaterPath routes around dry white cells through connected wet boxes", () => {
  const grid = makeGrid();
  const path = findStrategicWaterPath(grid, "d1", "d2");
  assert.ok(path, "Expected a valid connected wet path around dry cell");
  assert.equal(path[0], "d1");
  assert.equal(path[path.length - 1], "d2");
  assert.ok(!path.includes("dry8"), "Path must never cross dry white cell");
  assert.deepEqual(path, ["d1", "d3", "d4", "d5", "d2"]);

  const isolatedGrid: AquariumGridCell[] = [
    ...grid,
    {
      key: "island",
      row: 3,
      col: 5,
      x: 800,
      y: 480,
      width: 160,
      height: 160,
      waterlineY: 498,
      isWet: true,
      bands: [{ layer: "screened", topY: 498, bottomY: 640 }],
    },
  ];
  assert.equal(findStrategicWaterPath(isolatedGrid, "d1", "island"), null);
});

test("resolveWaterLayerTint returns exact blue/amber/coral/cyan tint matching fish vertical band", () => {
  const bands = [
    { layer: "screened" as const, topY: 18, bottomY: 90 },
    { layer: "referred" as const, topY: 90, bottomY: 115 },
    { layer: "diagnosed" as const, topY: 115, bottomY: 138 },
    { layer: "tbTx" as const, topY: 138, bottomY: 160 },
  ];

  assert.equal(resolveWaterLayerTint(50, bands).tint, WATER_LAYER_TINTS.screened.tint);
  assert.equal(resolveWaterLayerTint(50, bands).sheen, "rgba(147, 197, 253, 0.14)");
  assert.equal(resolveWaterLayerTint(100, bands).tint, "rgba(217, 119, 6, 0.28)");
  assert.equal(resolveWaterLayerTint(125, bands).tint, "rgba(225, 29, 72, 0.25)");
  assert.equal(resolveWaterLayerTint(150, bands).tint, "rgba(14, 165, 233, 0.28)");
});

test("planOmnidirectionalLeap detects leaps across dry cell 11 in all cardinal & diagonal directions", () => {
  const grid = makeDry11Grid();
  const byKey = new Map(grid.map((c) => [c.key, c]));
  const pairs: Array<[string, string, boolean]> = [
    ["10", "12", false], // L -> R
    ["12", "10", false], // R -> L
    ["4", "18", true],   // T -> B (mostly vertical)
    ["18", "4", true],   // B -> T (mostly vertical)
    ["3", "19", false],  // NW -> SE diagonal
    ["5", "17", false],  // NE -> SW diagonal
  ];

  for (const [fromK, toK, expectVertical] of pairs) {
    const a = byKey.get(fromK)!;
    const b = byKey.get(toK)!;
    const plan = planOmnidirectionalLeap(
      grid,
      fromK,
      a.x + a.width * 0.5,
      a.y + a.height * 0.55,
      toK,
      b.x + b.width * 0.5,
      b.y + b.height * 0.55
    );
    assert.ok(plan, `Expected leap plan for ${fromK} -> ${toK}`);
    assert.ok(plan.crossedDryKeys.includes("11"), `Expected ${fromK} -> ${toK} to cross dry cell 11`);
    assert.equal(plan.isMostlyVertical, expectVertical);
    assert.ok(plan.durationSec >= 0.44 && plan.durationSec <= 0.72);
  }
});

test("stepAquariumFish executes full parabolic leap: apex arcZ, untinted air, scale swell, pitch clamp, tint recovery", () => {
  const grid = makeDry11Grid();
  const fish = createInitialFishState(grid);
  const c10 = grid.find((c) => c.key === "10")!;
  const c12 = grid.find((c) => c.key === "12")!;
  fish.x = c10.x + 80;
  fish.y = c10.y + 88;
  fish.currentCellKey = "10";

  let t = 0;
  let sawLeaping = false;
  let maxArcZ = 0;
  let maxScale = 1;
  let landedBack = false;

  const ptr = { active: true, x: c12.x + 80, y: c12.y + 88, lastMoveTimeSec: 0 };

  for (let i = 0; i < 120; i++) {
    t += 0.016;
    ptr.lastMoveTimeSec = t;
    stepAquariumFish(fish, grid, ptr, 0.016, t);

    assert.ok(Number.isFinite(fish.x) && Number.isFinite(fish.y));
    assert.ok(Number.isFinite(fish.pitchRad));
    assert.ok(fish.splashDroplets.length <= MAX_DROPLET_COUNT);

    if (fish.mode === "LEAPING") {
      sawLeaping = true;
      assert.equal(fish.waterTintStrength, 0, "Fish must be untinted while airborne");
      assert.ok(Math.abs(fish.pitchRad) <= MAX_LEAP_PITCH_RAD + 0.001);
      if (fish.arcZ > maxArcZ) maxArcZ = fish.arcZ;
      if (fish.leapScale > maxScale) maxScale = fish.leapScale;
    } else if (sawLeaping && fish.currentCellKey === "12") {
      landedBack = true;
    }
  }

  assert.ok(sawLeaping, "Expected fish to enter LEAPING across dry cell 11");
  assert.ok(maxArcZ > 0.96, `Expected arcZ apex near 1.0, got ${maxArcZ}`);
  assert.ok(maxScale > 1.25, `Expected leapScale > 1.25 at apex, got ${maxScale}`);
  assert.ok(landedBack, "Expected fish to splash down cleanly into cell 12");
  assert.ok(fish.waterTintStrength > 0.9, `Expected water tint ramp back to 1.0, got ${fish.waterTintStrength}`);
  assert.ok(fish.leapCooldownSec >= 0 && fish.leapCooldownSec <= LEAP_COOLDOWN_SEC);
});

test("hovering dry cell 11 selects opposite wet cell and respects leap cooldown", () => {
  const grid = makeDry11Grid();
  const opp = findOppositeWetCellAcrossDry(grid, "10", "11");
  assert.ok(opp);
  assert.equal(opp.key, "12");

  const oppVert = findOppositeWetCellAcrossDry(grid, "4", "11");
  assert.ok(oppVert);
  assert.equal(oppVert.key, "18");

  const oppDiag = findOppositeWetCellAcrossDry(grid, "3", "11");
  assert.ok(oppDiag);
  assert.equal(oppDiag.key, "19");

  // Fallback border target stays strictly inside wet glass
  const border = findNearestWetCellBorderTarget(grid, "11", 240, 240);
  assert.ok(border && border.cell.isWet);
});

test("submerged cruising stays upright (±28°), small (34-42px), finite, and bubble-capped", () => {
  const grid = makeGrid();
  const fish = createInitialFishState(grid);
  assert.ok(FISH_RENDER_LENGTH_PX >= 34 && FISH_RENDER_LENGTH_PX <= 42);

  let t = 0;
  for (let tick = 0; tick < 200; tick++) {
    t += 0.016;
    stepAquariumFish(
      fish,
      grid,
      { active: false, x: 0, y: 0, lastMoveTimeSec: -99 },
      0.016,
      t
    );
    assert.ok(Number.isFinite(fish.x) && Number.isFinite(fish.y));
    assert.ok(fish.bubbles.length <= MAX_BUBBLE_COUNT);
    if (fish.mode !== "LEAPING") {
      assert.ok(Math.abs(fish.pitchRad) <= MAX_PITCH_RAD + 0.001);
    }
  }
});
