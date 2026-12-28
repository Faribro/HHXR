/**
 * Pure, zero-DOM steering, BFS wet-cell pathfinding, 360° airborne leap planning,
 * ballistic splash droplet physics, and dynamic water-layer tinting engine
 * for the submerged & leaping comic clownfish inside the liquid-fill calendar.
 */

export type AquariumWaterLayer =
  | "screened"
  | "referred"
  | "diagnosed"
  | "tbTx"
  | "artTx";

export interface WaterLayerBand {
  layer: AquariumWaterLayer;
  topY: number; // grid-space px
  bottomY: number; // grid-space px
}

export interface AquariumGridCell {
  key: string; // e.g. "2026-02-14"
  row: number;
  col: number;
  x: number; // grid-space left px
  y: number; // grid-space top px
  width: number;
  height: number;
  waterlineY: number; // grid-space top surface of liquid inside this cell
  isWet: boolean;
  bands: WaterLayerBand[];
}

export interface WaterLayerTintSpec {
  layer: AquariumWaterLayer;
  tint: string; // source-atop rgba glaze
  sheen: string | null; // optional top-back caustic sheen
}

export const WATER_LAYER_TINTS: Readonly<Record<AquariumWaterLayer, WaterLayerTintSpec>> = {
  screened: {
    layer: "screened",
    tint: "rgba(29, 78, 216, 0.32)",
    sheen: "rgba(147, 197, 253, 0.14)",
  },
  referred: {
    layer: "referred",
    tint: "rgba(217, 119, 6, 0.28)",
    sheen: null,
  },
  diagnosed: {
    layer: "diagnosed",
    tint: "rgba(225, 29, 72, 0.25)",
    sheen: null,
  },
  tbTx: {
    layer: "tbTx",
    tint: "rgba(14, 165, 233, 0.28)",
    sheen: null,
  },
  artTx: {
    layer: "artTx",
    tint: "rgba(22, 163, 74, 0.24)",
    sheen: null,
  },
};

export const MAX_PITCH_RAD = (28 * Math.PI) / 180; // ±28° submerged upright clamp
export const MAX_LEAP_PITCH_RAD = (42 * Math.PI) / 180; // ±42° airborne arc pitch clamp
export const MAX_BUBBLE_COUNT = 28;
export const MAX_DROPLET_COUNT = 24;
export const MAX_SURFACE_RIPPLE_COUNT = 8;
export const IDLE_CRUISE_AFTER_SEC = 2.5;
export const FISH_RENDER_LENGTH_PX = 38; // 34px..42px target range
export const PREPARE_LEAP_SEC = 0.11; // ~110ms sprint to launch rim
export const LEAP_COOLDOWN_SEC = 1.6; // prevents infinite loop-jumps on dry hover
export const REENTRY_TINT_FADE_SEC = 0.18; // 180ms water tint ramp-in after splashdown
export const DROPLET_GRAVITY_PX_S2 = 440;

export interface AquariumRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

export interface AquariumBubble {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface SplashDroplet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface LeapPlan {
  fromCellKey: string;
  toCellKey: string;
  launchX: number;
  launchY: number;
  landX: number;
  landY: number;
  distance: number;
  durationSec: number;
  isMostlyVertical: boolean;
  crossedDryKeys: string[];
}

export type FishBehaviorMode =
  | "IDLE_CRUISE"
  | "SWIM_TO_TARGET"
  | "ATTENTIVE_HOVER"
  | "PEER_AT_DRY"
  | "PREPARE_LEAP"
  | "LEAPING"
  | "ISLAND_DIVE";

export interface AquariumPointerInput {
  active: boolean;
  x: number; // grid-space px
  y: number; // grid-space px
  lastMoveTimeSec: number;
}

export interface AquariumFishState {
  x: number; // rendered visual X (includes bowX during LEAPING)
  y: number; // rendered visual Y (includes liftY during LEAPING)
  groundX: number; // flat ground-plane X beneath airborne fish
  groundY: number; // flat ground-plane Y beneath airborne fish
  bowX: number; // gentle horizontal parabolic bow for vertical jumps
  liftY: number; // upward screen lift during LEAPING (<= 0)
  arcZ: number; // 0 at water -> 1 at apex -> 0 at splashdown
  leapScale: number; // 1.0 submerged, up to 1.32..1.40 at leap apex
  waterTintStrength: number; // 0.0 airborne untinted -> 1.0 submerged water-tinted
  vx: number;
  vy: number;
  speed: number;
  pitchRad: number; // clamped strictly to ±28° submerged / ±42° airborne
  facing: number; // eased scaleX in [-1, 1]
  targetFacing: 1 | -1;
  swimPhase: number;
  eyeDirX: number; // -1..1 toward cursor
  eyeDirY: number; // -1..1 toward cursor
  opacity: number; // 0..0.90 submerged, 1.0 airborne
  currentCellKey: string | null;
  currentLayer: AquariumWaterLayer;
  mode: FishBehaviorMode;
  waypoints: Array<{ x: number; y: number; cellKey: string }>;
  targetKey: string | null;
  lastHoverCellKey: string | null;
  // Leap state
  activeLeap: LeapPlan | null;
  leapPrepareTimer: number;
  leapElapsedSec: number;
  leapTrailAccumSec: number;
  leapCooldownSec: number;
  // Island fallback state
  divePhase: "none" | "out" | "in";
  diveTargetPos: { x: number; y: number; cellKey: string } | null;
  cruiseTimerSec: number;
  bubbleAccumSec: number;
  ripples: AquariumRipple[];
  surfaceRipples: AquariumRipple[];
  bubbles: AquariumBubble[];
  splashDroplets: SplashDroplet[];
  rngState: number;
}

const DROPLET_COLORS = ["#E0F2FE", "#7DD3FC", "#FFFFFF"] as const;

function nextRand(state: AquariumFishState): number {
  state.rngState = (Math.imul(state.rngState, 1664525) + 1013904223) >>> 0;
  return state.rngState / 4294967296;
}

function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) * 0.5;
}

function cellBottom(c: AquariumGridCell): number {
  return c.y + c.height;
}

function findCellContaining(
  cells: readonly AquariumGridCell[],
  x: number,
  y: number
): AquariumGridCell | null {
  for (const c of cells) {
    if (x >= c.x && x <= c.x + c.width && y >= c.y && y <= c.y + c.height) {
      return c;
    }
  }
  return null;
}

/** Preferred swimming point inside a cell's spacious blue Screened band (or upper water). */
export function getPreferredSwimPoint(
  cell: AquariumGridCell
): { x: number; y: number } {
  const screenedBand = cell.bands.find((b) => b.layer === "screened");
  const padX = Math.min(28, cell.width * 0.22);
  const x = cell.x + cell.width * 0.52;
  if (screenedBand && screenedBand.bottomY - screenedBand.topY >= 24) {
    const y =
      screenedBand.topY +
      (screenedBand.bottomY - screenedBand.topY) * 0.56;
    return {
      x: clamp(x, cell.x + padX, cell.x + cell.width - padX),
      y: clamp(y, cell.waterlineY + 18, cellBottom(cell) - 18),
    };
  }
  const waterTop = cell.waterlineY + 16;
  const waterBot = Math.max(waterTop + 4, cellBottom(cell) - 16);
  return {
    x: clamp(x, cell.x + padX, cell.x + cell.width - padX),
    y: (waterTop + waterBot) * 0.5,
  };
}

/**
 * Resolves the exact dynamic water tint for whichever liquid band
 * a fish at vertical grid coordinate `y` currently occupies inside a cell.
 */
export function resolveWaterLayerTint(
  y: number,
  bands: readonly WaterLayerBand[]
): WaterLayerTintSpec {
  if (!bands || bands.length === 0) {
    return WATER_LAYER_TINTS.screened;
  }
  for (const band of bands) {
    if (y >= band.topY && y <= band.bottomY) {
      return WATER_LAYER_TINTS[band.layer] ?? WATER_LAYER_TINTS.screened;
    }
  }
  if (y < bands[0].topY) {
    return WATER_LAYER_TINTS[bands[0].layer] ?? WATER_LAYER_TINTS.screened;
  }
  const last = bands[bands.length - 1];
  return WATER_LAYER_TINTS[last.layer] ?? WATER_LAYER_TINTS.screened;
}

/**
 * 4-connected BFS pathfinding strictly across wet cells (`isWet === true`).
 * Routes cleanly around dry white calendar boxes (e.g. 8, 11, 22).
 */
export function findStrategicWaterPath(
  cells: readonly AquariumGridCell[],
  startKey: string,
  targetKey: string
): string[] | null {
  if (startKey === targetKey) {
    const c = cells.find((it) => it.key === startKey);
    return c && c.isWet ? [startKey] : null;
  }

  const byKey = new Map<string, AquariumGridCell>();
  const byCoord = new Map<string, AquariumGridCell>();
  for (const c of cells) {
    byKey.set(c.key, c);
    byCoord.set(`${c.row},${c.col}`, c);
  }

  const start = byKey.get(startKey);
  const target = byKey.get(targetKey);
  if (!start || !target || !start.isWet || !target.isWet) {
    return null;
  }

  const queue: string[] = [startKey];
  const visited = new Set<string>([startKey]);
  const parent = new Map<string, string>();
  const dirs = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ] as const;

  while (queue.length > 0) {
    const currKey = queue.shift()!;
    const curr = byKey.get(currKey)!;

    for (const [dr, dc] of dirs) {
      const nb = byCoord.get(`${curr.row + dr},${curr.col + dc}`);
      if (!nb || !nb.isWet || visited.has(nb.key)) continue;
      visited.add(nb.key);
      parent.set(nb.key, currKey);
      if (nb.key === targetKey) {
        const path: string[] = [targetKey];
        let step: string | undefined = currKey;
        while (step) {
          path.push(step);
          step = parent.get(step);
        }
        path.reverse();
        return path;
      }
      queue.push(nb.key);
    }
  }

  return null;
}

/**
 * 360° omnidirectional dry-box crossing detector.
 * Samples the straight line segment `fromPos -> toPos` every ~10px against cell rects.
 * Triggers a leap plan when the line crosses >= 1 dry white cell and is within
 * reasonable jump distance (`<= 2.75 * avgCellWidth`) OR connects an isolated wet island.
 */
export function planOmnidirectionalLeap(
  cells: readonly AquariumGridCell[],
  fromCellKey: string,
  fromX: number,
  fromY: number,
  toCellKey: string,
  toX?: number,
  toY?: number
): LeapPlan | null {
  if (fromCellKey === toCellKey || cells.length === 0) return null;
  const fromCell = cells.find((c) => c.key === fromCellKey);
  const toCell = cells.find((c) => c.key === toCellKey);
  if (!fromCell || !toCell || !fromCell.isWet || !toCell.isWet) return null;

  const targetPt =
    typeof toX === "number" && typeof toY === "number"
      ? { x: toX, y: toY }
      : getPreferredSwimPoint(toCell);

  const avgCellW =
    cells.reduce((sum, c) => sum + c.width, 0) / Math.max(1, cells.length);
  const directDist = Math.hypot(targetPt.x - fromX, targetPt.y - fromY);
  if (directDist < 10) return null;

  // Sample segment every ~10px to detect crossed dry white cells
  const samples = Math.max(6, Math.ceil(directDist / 10));
  const crossedDry = new Set<string>();
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const sx = fromX + (targetPt.x - fromX) * t;
    const sy = fromY + (targetPt.y - fromY) * t;
    const hit = findCellContaining(cells, sx, sy);
    if (hit && !hit.isWet) {
      crossedDry.add(hit.key);
    }
  }

  const isIsolated = findStrategicWaterPath(cells, fromCellKey, toCellKey) === null;
  // Cover 1-2 dry boxes horizontally, vertically, and diagonally (sqrt(2^2 + 2^2) = 2.83)
  const withinJumpRange = directDist <= avgCellW * 3.15;

  if (crossedDry.size === 0 && !isIsolated) return null;
  if (!withinJumpRange && !isIsolated) return null;

  // Direction unit vector from launch cell toward landing cell
  const dx = targetPt.x - fromX;
  const dy = targetPt.y - fromY;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;

  // Launch point inset 14px inside cell A's wet rim along vector toward B
  const rimInsetA = 14;
  const aCx = fromCell.x + fromCell.width * 0.5;
  const aCy = Math.max(
    fromCell.waterlineY + rimInsetA,
    fromCell.y + fromCell.height * 0.55
  );
  const tEdgeX =
    Math.abs(ux) > 1e-4
      ? ((ux > 0 ? fromCell.x + fromCell.width - rimInsetA : fromCell.x + rimInsetA) - aCx) / ux
      : Infinity;
  const tEdgeY =
    Math.abs(uy) > 1e-4
      ? ((uy > 0 ? cellBottom(fromCell) - rimInsetA : fromCell.waterlineY + rimInsetA) - aCy) / uy
      : Infinity;
  const tExit = Math.max(0, Math.min(tEdgeX, tEdgeY, Math.max(fromCell.width, fromCell.height) * 0.45));
  const launchX = clamp(
    aCx + ux * tExit,
    fromCell.x + rimInsetA,
    fromCell.x + fromCell.width - rimInsetA
  );
  const launchY = clamp(
    aCy + uy * tExit,
    fromCell.waterlineY + rimInsetA,
    Math.max(fromCell.waterlineY + rimInsetA, cellBottom(fromCell) - rimInsetA)
  );

  // Landing point inside cell B's wet area
  const rimInsetB = 18;
  const landX = clamp(
    targetPt.x,
    toCell.x + rimInsetB,
    toCell.x + toCell.width - rimInsetB
  );
  const landY = clamp(
    targetPt.y,
    toCell.waterlineY + rimInsetB,
    Math.max(toCell.waterlineY + rimInsetB, cellBottom(toCell) - rimInsetB)
  );

  const dist = Math.hypot(landX - launchX, landY - launchY);
  const durationSec = clamp(dist / 370, 0.44, 0.72);
  const isMostlyVertical = Math.abs(landX - launchX) < 0.35 * Math.abs(landY - launchY);

  return {
    fromCellKey,
    toCellKey,
    launchX,
    launchY,
    landX,
    landY,
    distance: dist,
    durationSec,
    isMostlyVertical,
    crossedDryKeys: Array.from(crossedDry),
  };
}

/**
 * When hovering directly over a dry white cell (e.g. 8, 11, 22), picks a valid
 * opposite wet cell across that dry box along the fish -> dry cell vector.
 */
export function findOppositeWetCellAcrossDry(
  cells: readonly AquariumGridCell[],
  fromCellKey: string,
  dryCellKey: string
): AquariumGridCell | null {
  const fromCell = cells.find((c) => c.key === fromCellKey);
  const dryCell = cells.find((c) => c.key === dryCellKey);
  if (!fromCell || !dryCell || dryCell.isWet) return null;

  const wetOthers = cells.filter((c) => c.isWet && c.key !== fromCellKey);
  if (wetOthers.length === 0) return null;

  const dr = dryCell.row - fromCell.row;
  const dc = dryCell.col - fromCell.col;
  const norm = Math.hypot(dr, dc) || 1;
  const ur = dr / norm;
  const uc = dc / norm;

  const dCx = dryCell.x + dryCell.width * 0.5;
  const dCy = dryCell.y + dryCell.height * 0.5;

  let best: AquariumGridCell | null = null;
  let bestScore = -Infinity;

  for (const w of wetOthers) {
    const wr = w.row - dryCell.row;
    const wc = w.col - dryCell.col;
    const wNorm = Math.hypot(wr, wc) || 1;
    // Dot product rewards cells strictly on the far side of the dry cell
    const alignment = (wr / wNorm) * ur + (wc / wNorm) * uc;
    const dist = Math.hypot(w.x + w.width * 0.5 - dCx, w.y + w.height * 0.5 - dCy);
    if (alignment < 0.25) continue;
    const score = alignment * 100 - dist * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = w;
    }
  }

  return best;
}

/**
 * Fallback when hovering a dry white cell with no opposite wet cell across it:
 * returns the nearest wet cell bordering the dry cell to peer curiously across the glass.
 */
export function findNearestWetCellBorderTarget(
  cells: readonly AquariumGridCell[],
  dryCellKey: string,
  pointerX: number,
  pointerY: number
): { cell: AquariumGridCell; x: number; y: number } | null {
  const dry = cells.find((c) => c.key === dryCellKey);
  const wetCells = cells.filter((c) => c.isWet);
  if (wetCells.length === 0) return null;

  const refX = dry ? dry.x + dry.width * 0.5 : pointerX;
  const refY = dry ? dry.y + dry.height * 0.5 : pointerY;

  let best = wetCells[0];
  let bestDist = Infinity;
  for (const w of wetCells) {
    const cx = w.x + w.width * 0.5;
    const cy = w.y + w.height * 0.5;
    const d = Math.hypot(cx - refX, cy - refY);
    if (d < bestDist) {
      bestDist = d;
      best = w;
    }
  }

  const inset = 22;
  const tx = clamp(refX, best.x + inset, best.x + best.width - inset);
  const ty = clamp(
    refY,
    Math.min(cellBottom(best) - inset, best.waterlineY + inset),
    cellBottom(best) - inset
  );
  return { cell: best, x: tx, y: ty };
}

export function createInitialFishState(
  cells: readonly AquariumGridCell[]
): AquariumFishState {
  const wetCells = cells.filter((c) => c.isWet);
  const startCell = wetCells[Math.floor(wetCells.length * 0.35)] ?? wetCells[0] ?? null;
  const pt = startCell ? getPreferredSwimPoint(startCell) : { x: 120, y: 120 };

  return {
    x: pt.x,
    y: pt.y,
    groundX: pt.x,
    groundY: pt.y,
    bowX: 0,
    liftY: 0,
    arcZ: 0,
    leapScale: 1,
    waterTintStrength: 1,
    vx: 14,
    vy: 0,
    speed: 14,
    pitchRad: 0,
    facing: 1,
    targetFacing: 1,
    swimPhase: 0,
    eyeDirX: 0.4,
    eyeDirY: 0,
    opacity: 0.9,
    currentCellKey: startCell?.key ?? null,
    currentLayer: startCell
      ? resolveWaterLayerTint(pt.y, startCell.bands).layer
      : "screened",
    mode: "IDLE_CRUISE",
    waypoints: [],
    targetKey: startCell?.key ?? null,
    lastHoverCellKey: null,
    activeLeap: null,
    leapPrepareTimer: 0,
    leapElapsedSec: 0,
    leapTrailAccumSec: 0,
    leapCooldownSec: 0,
    divePhase: "none",
    diveTargetPos: null,
    cruiseTimerSec: 0,
    bubbleAccumSec: 0,
    ripples: [],
    surfaceRipples: [],
    bubbles: [],
    splashDroplets: [],
    rngState: 0x517cc1b7,
  };
}

function pushRipple(state: AquariumFishState, x: number, y: number, maxR = 26) {
  if (state.ripples.length >= 6) state.ripples.shift();
  state.ripples.push({ x, y, radius: 3, maxRadius: maxR, alpha: 0.72 });
}

function pushSurfaceRipple(state: AquariumFishState, x: number, y: number, maxR = 34) {
  if (state.surfaceRipples.length >= MAX_SURFACE_RIPPLE_COUNT) {
    state.surfaceRipples.shift();
  }
  state.surfaceRipples.push({ x, y, radius: 4, maxRadius: maxR, alpha: 0.82 });
}

function pushBubble(
  state: AquariumFishState,
  x: number,
  y: number,
  rMin = 1.2,
  rMax = 2.6
) {
  if (state.bubbles.length >= MAX_BUBBLE_COUNT) {
    state.bubbles.shift();
  }
  const r = rMin + nextRand(state) * (rMax - rMin);
  state.bubbles.push({
    x,
    y,
    vx: (nextRand(state) - 0.5) * 8,
    vy: -(16 + nextRand(state) * 18),
    r,
    alpha: 0.75,
    life: 0,
    maxLife: 1.2 + nextRand(state) * 1.1,
  });
}

function spawnDropletBurst(
  state: AquariumFishState,
  x: number,
  y: number,
  count: number,
  baseVy: number,
  spreadVx: number
) {
  for (let i = 0; i < count; i++) {
    if (state.splashDroplets.length >= MAX_DROPLET_COUNT) {
      state.splashDroplets.shift();
    }
    const angleSpread = (nextRand(state) - 0.5) * 2;
    state.splashDroplets.push({
      x: x + angleSpread * 6,
      y: y + (nextRand(state) - 0.5) * 4,
      vx: angleSpread * spreadVx,
      vy: baseVy - nextRand(state) * 85,
      r: 1.8 + nextRand(state) * 2.2,
      color: DROPLET_COLORS[Math.floor(nextRand(state) * DROPLET_COLORS.length)],
      alpha: 0.96,
      life: 0,
      maxLife: 0.42 + nextRand(state) * 0.28,
    });
  }
}

function buildWaypointsFromPath(
  cells: readonly AquariumGridCell[],
  pathKeys: readonly string[],
  finalOverride?: { x: number; y: number }
): Array<{ x: number; y: number; cellKey: string }> {
  const byKey = new Map(cells.map((c) => [c.key, c]));
  const wps: Array<{ x: number; y: number; cellKey: string }> = [];
  for (let i = 1; i < pathKeys.length; i++) {
    const c = byKey.get(pathKeys[i]);
    if (!c) continue;
    const isLast = i === pathKeys.length - 1;
    const pt =
      isLast && finalOverride ? finalOverride : getPreferredSwimPoint(c);
    wps.push({ x: pt.x, y: pt.y, cellKey: c.key });
  }
  return wps;
}

function beginLeap(state: AquariumFishState, plan: LeapPlan) {
  state.activeLeap = plan;
  state.mode = "PREPARE_LEAP";
  state.leapPrepareTimer = PREPARE_LEAP_SEC;
  state.leapElapsedSec = 0;
  state.leapTrailAccumSec = 0;
  state.waypoints = [];
  state.targetKey = plan.toCellKey;
  const dx = plan.landX - plan.launchX;
  if (Math.abs(dx) >= 8) {
    state.targetFacing = dx >= 0 ? 1 : -1;
    state.facing = state.targetFacing;
  }
}

/**
 * Steps the `PREPARE_LEAP` and `LEAPING` parabolic 3D arc states.
 * Returns true if the fish is currently executing a leap sequence.
 */
export function stepLeapState(
  state: AquariumFishState,
  cells: readonly AquariumGridCell[],
  dt: number
): boolean {
  const plan = state.activeLeap;
  if (!plan) return false;

  if (state.mode === "PREPARE_LEAP") {
    state.leapPrepareTimer -= dt;
    // Accelerate briskly toward the launch rim with 1.8x tail wag
    const blend = Math.min(1, dt * 16);
    state.x += (plan.launchX - state.x) * blend;
    state.y += (plan.launchY - state.y) * blend;
    state.groundX = state.x;
    state.groundY = state.y;
    state.bowX = 0;
    state.liftY = 0;
    state.arcZ = 0;
    state.leapScale = 1;
    state.swimPhase += dt * 18 * 1.8;

    if (state.leapPrepareTimer <= 0) {
      state.mode = "LEAPING";
      state.leapElapsedSec = 0;
      state.waterTintStrength = 0;
      state.opacity = 1;
      pushSurfaceRipple(state, plan.launchX, plan.launchY, 32);
      pushSurfaceRipple(state, plan.launchX, plan.launchY, 46);
      spawnDropletBurst(state, plan.launchX, plan.launchY, 7, -110, 95);
    }
    return true;
  }

  if (state.mode === "LEAPING") {
    state.leapElapsedSec += dt;
    const t = clamp(state.leapElapsedSec / Math.max(0.1, plan.durationSec), 0, 1);
    const et = easeInOutSine(t);

    const groundX = plan.launchX + (plan.landX - plan.launchX) * et;
    const groundY = plan.launchY + (plan.landY - plan.launchY) * et;
    const arcZ = 4 * t * (1 - t); // 0 -> 1 at t=0.5 -> 0

    const maxLift = plan.isMostlyVertical
      ? 18
      : clamp(plan.distance * 0.25, 32, 66);
    const liftY = -arcZ * maxLift;
    const bowX = plan.isMostlyVertical
      ? (state.targetFacing >= 0 ? 1 : -1) * arcZ * 16
      : 0;

    state.groundX = groundX;
    state.groundY = groundY;
    state.bowX = bowX;
    state.liftY = liftY;
    state.arcZ = arcZ;
    state.x = groundX + bowX;
    state.y = groundY + liftY;
    state.leapScale = 1 + (plan.isMostlyVertical ? 0.4 : 0.32) * arcZ;
    state.waterTintStrength = 0; // untinted glossy orange & white in open air
    state.opacity = 1;

    // Upright dynamic arc pitch clamped strictly to ±42°
    const dx = plan.landX - plan.launchX;
    const dy = plan.landY - plan.launchY;
    if (Math.abs(dx) >= 8) {
      state.targetFacing = dx >= 0 ? 1 : -1;
      state.facing = state.targetFacing;
    }
    const dLiftDt = (-4 * (1 - 2 * t) * maxLift) / Math.max(0.1, plan.durationSec);
    const dGroundXDt = dx / Math.max(0.1, plan.durationSec);
    const dGroundYDt = dy / Math.max(0.1, plan.durationSec);
    const visualVy = dGroundYDt + dLiftDt;
    const rawPitch = Math.atan2(visualVy, Math.max(55, Math.abs(dGroundXDt)));
    state.pitchRad = clamp(rawPitch, -MAX_LEAP_PITCH_RAD, MAX_LEAP_PITCH_RAD);

    state.swimPhase += dt * 16;

    // Shed trailing droplet every ~65ms along the airborne arc
    state.leapTrailAccumSec += dt;
    if (state.leapTrailAccumSec >= 0.065) {
      state.leapTrailAccumSec = 0;
      spawnDropletBurst(state, state.x, state.y + 4, 1, -25, 36);
    }

    // Splash-down!
    if (t >= 1) {
      state.x = plan.landX;
      state.y = plan.landY;
      state.groundX = plan.landX;
      state.groundY = plan.landY;
      state.bowX = 0;
      state.liftY = 0;
      state.arcZ = 0;
      state.leapScale = 1;
      state.opacity = 0.9;
      state.waterTintStrength = 0; // smoothly ramps 0 -> 1 over 180ms
      state.currentCellKey = plan.toCellKey;
      state.leapCooldownSec = LEAP_COOLDOWN_SEC;
      state.activeLeap = null;
      state.mode = "ATTENTIVE_HOVER";
      const landed = cells.find((c) => c.key === plan.toCellKey);
      if (landed) {
        state.currentLayer = resolveWaterLayerTint(state.y, landed.bands).layer;
      }
      pushSurfaceRipple(state, plan.landX, plan.landY, 34);
      pushSurfaceRipple(state, plan.landX, plan.landY, 48);
      spawnDropletBurst(state, plan.landX, plan.landY, 8, -125, 115);
      for (let i = 0; i < 4; i++) {
        pushBubble(
          state,
          plan.landX + (nextRand(state) - 0.5) * 16,
          plan.landY + (nextRand(state) - 0.5) * 6
        );
      }
    }
    return true;
  }

  return false;
}

/**
 * Advances the clownfish simulation by `rawDt` seconds (clamped <= 0.05s).
 * Mutates `state` in place for zero-allocation 60fps performance inside `rAF`.
 */
export function stepAquariumFish(
  state: AquariumFishState,
  cells: readonly AquariumGridCell[],
  pointer: AquariumPointerInput,
  rawDt: number,
  timeSec: number
): AquariumFishState {
  const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0.016, 0.001, 0.05);
  const wetCells = cells.filter((c) => c.isWet);
  if (wetCells.length === 0) return state;

  // Always advance droplets, ripples & bubbles
  if (state.leapCooldownSec > 0) {
    state.leapCooldownSec = Math.max(0, state.leapCooldownSec - dt);
  }
  if (state.mode !== "LEAPING" && state.waterTintStrength < 1) {
    state.waterTintStrength = Math.min(
      1,
      state.waterTintStrength + dt / REENTRY_TINT_FADE_SEC
    );
  }
  for (let i = state.ripples.length - 1; i >= 0; i--) {
    const rp = state.ripples[i];
    rp.radius += dt * 36;
    rp.alpha = Math.max(0, 0.72 * (1 - rp.radius / rp.maxRadius));
    if (rp.radius >= rp.maxRadius) state.ripples.splice(i, 1);
  }
  for (let i = state.surfaceRipples.length - 1; i >= 0; i--) {
    const rp = state.surfaceRipples[i];
    rp.radius += dt * 44;
    rp.alpha = Math.max(0, 0.82 * (1 - rp.radius / rp.maxRadius));
    if (rp.radius >= rp.maxRadius) state.surfaceRipples.splice(i, 1);
  }
  for (let i = state.bubbles.length - 1; i >= 0; i--) {
    const b = state.bubbles[i];
    b.life += dt;
    b.x += b.vx * dt + Math.sin(timeSec * 5 + i) * 4 * dt;
    b.y += b.vy * dt;
    b.alpha = Math.max(0, 0.75 * (1 - b.life / b.maxLife));
    if (b.life >= b.maxLife) state.bubbles.splice(i, 1);
  }
  for (let i = state.splashDroplets.length - 1; i >= 0; i--) {
    const dr = state.splashDroplets[i];
    dr.life += dt;
    dr.vy += DROPLET_GRAVITY_PX_S2 * dt;
    dr.x += dr.vx * dt;
    dr.y += dr.vy * dt;
    dr.alpha = Math.max(0, 0.96 * (1 - dr.life / dr.maxLife));
    if (dr.life >= dr.maxLife) state.splashDroplets.splice(i, 1);
  }

  // Active leap takes priority over submerged steering
  if (state.mode === "PREPARE_LEAP" || state.mode === "LEAPING") {
    stepLeapState(state, cells, dt);
    return state;
  }

  // Ensure currentCellKey stays valid after month changes
  let currCell = state.currentCellKey
    ? cells.find((c) => c.key === state.currentCellKey && c.isWet) ?? null
    : null;
  if (!currCell) {
    currCell = findCellContaining(wetCells, state.x, state.y) ?? wetCells[0];
    const p = getPreferredSwimPoint(currCell);
    state.x = p.x;
    state.y = p.y;
    state.groundX = p.x;
    state.groundY = p.y;
    state.currentCellKey = currCell.key;
    state.waypoints = [];
  }

  // Graceful dive fallback (only used if leap is somehow unavailable)
  if (state.mode === "ISLAND_DIVE" && state.diveTargetPos) {
    if (state.divePhase === "out") {
      state.opacity = Math.max(0, state.opacity - dt * 3.2);
      state.y += dt * 18;
      if (state.opacity <= 0.02) {
        state.x = state.diveTargetPos.x;
        state.y = state.diveTargetPos.y;
        state.currentCellKey = state.diveTargetPos.cellKey;
        state.divePhase = "in";
        for (let i = 0; i < 4; i++) {
          pushBubble(
            state,
            state.x + (nextRand(state) - 0.5) * 18,
            state.y + (nextRand(state) - 0.5) * 8
          );
        }
      }
    } else if (state.divePhase === "in") {
      state.opacity = Math.min(0.9, state.opacity + dt * 3.0);
      if (state.opacity >= 0.89) {
        state.opacity = 0.9;
        state.divePhase = "none";
        state.mode = "ATTENTIVE_HOVER";
        state.diveTargetPos = null;
      }
    }
    state.swimPhase += dt * 9;
    return state;
  }

  const pointerFresh =
    pointer.active && timeSec - pointer.lastMoveTimeSec <= IDLE_CRUISE_AFTER_SEC;

  if (pointerFresh) {
    const hovered = findCellContaining(cells, pointer.x, pointer.y);
    if (hovered) {
      if (hovered.isWet) {
        const dxp = state.x - pointer.x;
        const dyp = state.y - pointer.y;
        const distp = Math.hypot(dxp, dyp) || 1;
        const standoff = 28;
        const safeTop = hovered.waterlineY + 18;
        const safeBot = Math.max(safeTop + 4, cellBottom(hovered) - 18);
        const goal = {
          x: clamp(
            pointer.x + (dxp / distp) * standoff,
            hovered.x + 22,
            hovered.x + hovered.width - 22
          ),
          y: clamp(pointer.y + (dyp / distp) * standoff, safeTop, safeBot),
        };

        if (state.lastHoverCellKey !== hovered.key) {
          state.lastHoverCellKey = hovered.key;
          pushRipple(state, pointer.x, Math.max(hovered.waterlineY + 4, pointer.y), 26);
          pushRipple(state, pointer.x, Math.max(hovered.waterlineY + 4, pointer.y), 40);

          // Try 360° leap directly across dry white boxes first!
          if (hovered.key !== currCell.key) {
            const leapPlan = planOmnidirectionalLeap(
              cells,
              currCell.key,
              state.x,
              state.y,
              hovered.key,
              goal.x,
              goal.y
            );
            if (leapPlan) {
              beginLeap(state, leapPlan);
              return state;
            }
          }

          const path = findStrategicWaterPath(cells, currCell.key, hovered.key);
          if (!path) {
            state.mode = "ISLAND_DIVE";
            state.divePhase = "out";
            state.diveTargetPos = {
              x: goal.x,
              y: goal.y,
              cellKey: hovered.key,
            };
            state.waypoints = [];
            return state;
          }
          state.waypoints =
            path.length === 1
              ? [{ x: goal.x, y: goal.y, cellKey: hovered.key }]
              : buildWaypointsFromPath(cells, path, goal);
          state.mode = "SWIM_TO_TARGET";
          state.targetKey = hovered.key;
        } else if (state.waypoints.length <= 1) {
          state.waypoints = [{ x: goal.x, y: goal.y, cellKey: hovered.key }];
          state.mode =
            Math.hypot(goal.x - state.x, goal.y - state.y) < 12
              ? "ATTENTIVE_HOVER"
              : "SWIM_TO_TARGET";
        }
      } else {
        // Hovered directly over a DRY white box (e.g. 11, 8, 22):
        // Jump across to an opposite wet cell if cooldown allows, else peer at glass!
        if (state.lastHoverCellKey !== hovered.key) {
          state.lastHoverCellKey = hovered.key;
          if (state.leapCooldownSec <= 0) {
            const opp = findOppositeWetCellAcrossDry(cells, currCell.key, hovered.key);
            if (opp) {
              const leapPlan = planOmnidirectionalLeap(
                cells,
                currCell.key,
                state.x,
                state.y,
                opp.key
              );
              if (leapPlan) {
                beginLeap(state, leapPlan);
                return state;
              }
            }
          }

          const border = findNearestWetCellBorderTarget(
            cells,
            hovered.key,
            pointer.x,
            pointer.y
          );
          if (border) {
            const path = findStrategicWaterPath(
              cells,
              currCell.key,
              border.cell.key
            );
            if (path) {
              state.waypoints =
                path.length === 1
                  ? [{ x: border.x, y: border.y, cellKey: border.cell.key }]
                  : buildWaypointsFromPath(cells, path, {
                      x: border.x,
                      y: border.y,
                    });
              state.mode = "PEER_AT_DRY";
              state.targetKey = border.cell.key;
            }
          }
        }
      }
    }
  } else {
    // Idle cruise across connected wet cells — ~25% playful leap across dry boxes
    state.lastHoverCellKey = null;
    state.cruiseTimerSec -= dt;
    if (state.waypoints.length === 0 || state.cruiseTimerSec <= 0) {
      state.mode = "IDLE_CRUISE";
      state.cruiseTimerSec = 4.2 + nextRand(state) * 3.0;
      const tryPlayfulLeap = state.leapCooldownSec <= 0 && nextRand(state) < 0.25;
      if (tryPlayfulLeap) {
        const leapCandidates: LeapPlan[] = [];
        for (const c of wetCells) {
          if (c.key === currCell.key) continue;
          const lp = planOmnidirectionalLeap(cells, currCell.key, state.x, state.y, c.key);
          if (lp && lp.crossedDryKeys.length > 0) leapCandidates.push(lp);
        }
        if (leapCandidates.length > 0) {
          const picked =
            leapCandidates[Math.floor(nextRand(state) * leapCandidates.length)];
          beginLeap(state, picked);
          return state;
        }
      }

      const candidate = wetCells[Math.floor(nextRand(state) * wetCells.length)];
      if (candidate && candidate.key !== currCell.key) {
        const path = findStrategicWaterPath(cells, currCell.key, candidate.key);
        if (path && path.length > 1) {
          state.waypoints = buildWaypointsFromPath(cells, path);
          state.targetKey = candidate.key;
        }
      }
    }
  }

  // Steer toward active waypoint
  let targetX = state.x;
  let targetY = state.y;
  let maxSpeed = state.mode === "IDLE_CRUISE" ? 42 : 108;

  if (state.waypoints.length > 0) {
    const wp = state.waypoints[0];
    targetX = wp.x;
    targetY = wp.y;
    const d = Math.hypot(targetX - state.x, targetY - state.y);
    if (d < 14 && state.waypoints.length > 1) {
      state.waypoints.shift();
    } else if (d < 8 && state.waypoints.length === 1) {
      if (state.mode === "SWIM_TO_TARGET") state.mode = "ATTENTIVE_HOVER";
      maxSpeed = 14;
    }
  }

  const dx = targetX - state.x;
  const dy = targetY - state.y;
  const dist = Math.hypot(dx, dy);

  let desiredVx = 0;
  let desiredVy = 0;
  if (dist > 2) {
    const arrive = dist < 44 ? Math.max(0.22, dist / 44) : 1;
    desiredVx = (dx / dist) * maxSpeed * arrive;
    desiredVy = (dy / dist) * maxSpeed * arrive;
  }

  desiredVy += Math.sin(timeSec * 2.2) * 5;

  const steerBlend = Math.min(1, dt * 4.5);
  state.vx += (desiredVx - state.vx) * steerBlend;
  state.vy += (desiredVy - state.vy) * steerBlend;

  state.x += state.vx * dt;
  state.y += state.vy * dt;
  state.groundX = state.x;
  state.groundY = state.y;
  state.bowX = 0;
  state.liftY = 0;
  state.arcZ = 0;
  state.leapScale = 1;
  state.speed = Math.hypot(state.vx, state.vy);

  // Keep strictly inside nearest wet cell
  const inside = findCellContaining(wetCells, state.x, state.y);
  if (inside) {
    state.currentCellKey = inside.key;
    state.y = clamp(
      state.y,
      inside.waterlineY + 14,
      Math.max(inside.waterlineY + 16, cellBottom(inside) - 14)
    );
    state.groundY = state.y;
    state.currentLayer = resolveWaterLayerTint(state.y, inside.bands).layer;
  } else {
    const fallback = currCell;
    state.x = clamp(state.x, fallback.x + 14, fallback.x + fallback.width - 14);
    state.y = clamp(
      state.y,
      fallback.waterlineY + 14,
      Math.max(fallback.waterlineY + 16, cellBottom(fallback) - 14)
    );
    state.groundX = state.x;
    state.groundY = state.y;
  }

  // Smooth horizontal flip (left vs right) — NEVER upside-down!
  if (pointerFresh && (state.mode === "ATTENTIVE_HOVER" || state.mode === "PEER_AT_DRY")) {
    const lookDx = pointer.x - state.x;
    if (Math.abs(lookDx) > 4) state.targetFacing = lookDx >= 0 ? 1 : -1;
  } else if (Math.abs(state.vx) > 5) {
    state.targetFacing = state.vx >= 0 ? 1 : -1;
  }
  state.facing += (state.targetFacing - state.facing) * Math.min(1, dt * 7.5);
  if (Math.abs(state.facing) < 0.08) {
    state.facing = state.targetFacing >= 0 ? 0.08 : -0.08;
  }

  // Upright clamped pitch (±28° submerged)
  const rawPitch =
    state.speed > 4
      ? Math.atan2(state.vy, Math.max(20, Math.abs(state.vx)))
      : 0;
  const clampedPitch = clamp(rawPitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);
  state.pitchRad += (clampedPitch - state.pitchRad) * Math.min(1, dt * 6);

  // Eye pupil subtly tracks cursor
  if (pointerFresh) {
    const ex = pointer.x - state.x;
    const ey = pointer.y - state.y;
    const ed = Math.hypot(ex, ey) || 1;
    state.eyeDirX += (clamp(ex / ed, -1, 1) * state.targetFacing - state.eyeDirX) * Math.min(1, dt * 8);
    state.eyeDirY += (clamp(ey / ed, -1, 1) - state.eyeDirY) * Math.min(1, dt * 8);
  } else {
    state.eyeDirX += (0.25 - state.eyeDirX) * Math.min(1, dt * 4);
    state.eyeDirY += (0 - state.eyeDirY) * Math.min(1, dt * 4);
  }

  // Tail-wag swim cycle coupled to speed
  state.swimPhase += dt * (6 + Math.min(10, state.speed * 0.09));

  // Emit delicate rising micro-bubbles behind tail
  state.bubbleAccumSec += dt;
  const bubbleInterval = state.speed > 38 ? 0.16 : 0.42;
  if (state.bubbleAccumSec >= bubbleInterval) {
    state.bubbleAccumSec = 0;
    const tailOffset = state.targetFacing >= 0 ? -18 : 18;
    pushBubble(state, state.x + tailOffset, state.y + (nextRand(state) - 0.5) * 6);
  }

  return state;
}
