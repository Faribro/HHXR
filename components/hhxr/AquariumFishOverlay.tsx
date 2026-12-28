"use client";

import React, { useEffect, useRef } from "react";
import {
  FISH_RENDER_LENGTH_PX,
  createInitialFishState,
  resolveWaterLayerTint,
  stepAquariumFish,
  type AquariumFishState,
  type AquariumGridCell,
  type AquariumPointerInput,
  type WaterLayerBand,
} from "@/lib/aquariumFishPhysics";

/** Live shared runtime metadata (kept for backward compatibility with calendar grid). */
export interface AquariumRuntime {
  enabled: boolean;
  reducedMotion: boolean;
  cells: AquariumGridCell[];
  cellRectByKey: Map<string, { x: number; y: number; width: number; height: number }>;
  fish: AquariumFishState | null;
  scratchCanvas: HTMLCanvasElement | null;
  scratchCtx: CanvasRenderingContext2D | null;
}

export type AquariumRuntimeRef = React.MutableRefObject<AquariumRuntime>;

export function createAquariumRuntime(enabled = true): AquariumRuntime {
  return {
    enabled,
    reducedMotion: false,
    cells: [],
    cellRectByKey: new Map(),
    fish: null,
    scratchCanvas: null,
    scratchCtx: null,
  };
}

const SCRATCH_W = 112;
const SCRATCH_H = 74;
const SCRATCH_DPR = 2;

/**
 * Draws the plump comic-inked clownfish onto the small reusable offscreen canvas,
 * then applies the dynamic `source-atop` underwater tint glaze scaled by `tintStrength`
 * (`0` = glossy untinted open-air leap, `1` = full submerged water-layer tint).
 */
function renderTintedClownfishSprite(
  scratchCtx: CanvasRenderingContext2D,
  fish: AquariumFishState,
  tintColor: string,
  sheenColor: string | null,
  tintStrength: number
) {
  scratchCtx.setTransform(SCRATCH_DPR, 0, 0, SCRATCH_DPR, 0, 0);
  scratchCtx.clearRect(0, 0, SCRATCH_W, SCRATCH_H);

  const cx = SCRATCH_W * 0.52;
  const cy = SCRATCH_H * 0.52;
  const wag = Math.sin(fish.swimPhase) * 0.22;
  const pecScull = Math.sin(fish.swimPhase * 1.1 + 0.9) * 0.26;
  const ink = "#0F172A";

  scratchCtx.save();
  scratchCtx.translate(cx, cy);
  scratchCtx.lineJoin = "round";
  scratchCtx.lineCap = "round";

  // 1. Tail (caudal) fin — rounded orange paddle with fin rays & ink rim
  scratchCtx.save();
  scratchCtx.translate(-22, 1);
  scratchCtx.rotate(wag);
  scratchCtx.beginPath();
  scratchCtx.moveTo(2, -5);
  scratchCtx.bezierCurveTo(-10, -18, -24, -14, -22, 0);
  scratchCtx.bezierCurveTo(-24, 14, -10, 18, 2, 5);
  scratchCtx.closePath();
  const tailGrad = scratchCtx.createLinearGradient(-22, -12, 2, 12);
  tailGrad.addColorStop(0, "#FB923C");
  tailGrad.addColorStop(1, "#EA580C");
  scratchCtx.fillStyle = tailGrad;
  scratchCtx.fill();
  scratchCtx.strokeStyle = "rgba(15, 23, 42, 0.35)";
  scratchCtx.lineWidth = 1.1;
  scratchCtx.beginPath();
  scratchCtx.moveTo(-2, -2);
  scratchCtx.lineTo(-16, -7);
  scratchCtx.moveTo(-2, 0);
  scratchCtx.lineTo(-18, 0);
  scratchCtx.moveTo(-2, 2);
  scratchCtx.lineTo(-16, 7);
  scratchCtx.stroke();
  scratchCtx.strokeStyle = ink;
  scratchCtx.lineWidth = 2.6;
  scratchCtx.beginPath();
  scratchCtx.moveTo(2, -5);
  scratchCtx.bezierCurveTo(-10, -18, -24, -14, -22, 0);
  scratchCtx.bezierCurveTo(-24, 14, -10, 18, 2, 5);
  scratchCtx.closePath();
  scratchCtx.stroke();
  scratchCtx.restore();

  // 2. Dorsal (top) fin
  scratchCtx.beginPath();
  scratchCtx.moveTo(-14, -12);
  scratchCtx.quadraticCurveTo(-8, -29, 4, -24);
  scratchCtx.quadraticCurveTo(12, -21, 12, -12);
  scratchCtx.closePath();
  scratchCtx.fillStyle = "#F97316";
  scratchCtx.fill();
  scratchCtx.strokeStyle = "rgba(15, 23, 42, 0.32)";
  scratchCtx.lineWidth = 1.1;
  scratchCtx.beginPath();
  scratchCtx.moveTo(-6, -13);
  scratchCtx.lineTo(-4, -23);
  scratchCtx.moveTo(1, -13);
  scratchCtx.lineTo(3, -22);
  scratchCtx.stroke();
  scratchCtx.strokeStyle = ink;
  scratchCtx.lineWidth = 2.5;
  scratchCtx.beginPath();
  scratchCtx.moveTo(-14, -12);
  scratchCtx.quadraticCurveTo(-8, -29, 4, -24);
  scratchCtx.quadraticCurveTo(12, -21, 12, -12);
  scratchCtx.closePath();
  scratchCtx.stroke();

  // 3. Anal (bottom) fin
  scratchCtx.beginPath();
  scratchCtx.moveTo(-12, 12);
  scratchCtx.quadraticCurveTo(-8, 24, 2, 20);
  scratchCtx.quadraticCurveTo(6, 18, 5, 12);
  scratchCtx.closePath();
  scratchCtx.fillStyle = "#EA580C";
  scratchCtx.fill();
  scratchCtx.strokeStyle = ink;
  scratchCtx.lineWidth = 2.4;
  scratchCtx.stroke();

  // 4. Plump main body + 3 crisp white vertical clownfish bands clipped inside body
  const traceBody = () => {
    scratchCtx.beginPath();
    scratchCtx.moveTo(-24, 1);
    scratchCtx.bezierCurveTo(-18, -19, 14, -21, 25, -2);
    scratchCtx.bezierCurveTo(28, 3, 25, 10, 17, 13);
    scratchCtx.bezierCurveTo(4, 19, -18, 17, -24, 1);
    scratchCtx.closePath();
  };

  scratchCtx.save();
  traceBody();
  const bodyGrad = scratchCtx.createLinearGradient(0, -18, 0, 18);
  bodyGrad.addColorStop(0, "#FB923C");
  bodyGrad.addColorStop(0.55, "#F97316");
  bodyGrad.addColorStop(1, "#EA580C");
  scratchCtx.fillStyle = bodyGrad;
  scratchCtx.fill();
  scratchCtx.clip();

  const drawStripe = (xLeftTop: number, wTop: number, curveMid: number) => {
    scratchCtx.beginPath();
    scratchCtx.moveTo(xLeftTop, -24);
    scratchCtx.quadraticCurveTo(xLeftTop + curveMid, 0, xLeftTop - 1, 24);
    scratchCtx.lineTo(xLeftTop + wTop - 1, 24);
    scratchCtx.quadraticCurveTo(xLeftTop + wTop + curveMid, 0, xLeftTop + wTop, -24);
    scratchCtx.closePath();
    scratchCtx.fillStyle = "#FFFFFF";
    scratchCtx.fill();
    scratchCtx.strokeStyle = ink;
    scratchCtx.lineWidth = 2.3;
    scratchCtx.stroke();
  };

  drawStripe(-19, 5.5, -2.5);
  drawStripe(-4, 9.5, 4);
  drawStripe(10, 6.2, -2);

  // Subtle glossy specular back highlight (brighter when airborne in open light)
  scratchCtx.fillStyle =
    tintStrength < 0.1 ? "rgba(255,255,255,0.42)" : "rgba(255,255,255,0.22)";
  scratchCtx.beginPath();
  scratchCtx.ellipse(2, -9, 17, 5, -0.05, 0, Math.PI * 2);
  scratchCtx.fill();
  scratchCtx.restore();

  // Bold comic outer body ink stroke
  traceBody();
  scratchCtx.strokeStyle = ink;
  scratchCtx.lineWidth = 2.8;
  scratchCtx.stroke();

  // 5. Sculling side pectoral fin
  scratchCtx.save();
  scratchCtx.translate(4, 5);
  scratchCtx.rotate(-0.35 + pecScull);
  scratchCtx.beginPath();
  scratchCtx.ellipse(-5, 3, 8.5, 5.2, 0.35, 0, Math.PI * 2);
  scratchCtx.fillStyle = "#FB923C";
  scratchCtx.fill();
  scratchCtx.strokeStyle = ink;
  scratchCtx.lineWidth = 2.2;
  scratchCtx.stroke();
  scratchCtx.restore();

  // 6. Expressive comic eye + pupil tracking cursor vector
  const eyeX = 16.5;
  const eyeY = -3.2;
  scratchCtx.beginPath();
  scratchCtx.arc(eyeX, eyeY, 5.4, 0, Math.PI * 2);
  scratchCtx.fillStyle = "#FFFFFF";
  scratchCtx.fill();
  scratchCtx.strokeStyle = ink;
  scratchCtx.lineWidth = 2.0;
  scratchCtx.stroke();

  const px = eyeX + fish.eyeDirX * 1.8;
  const py = eyeY + fish.eyeDirY * 1.5;
  scratchCtx.beginPath();
  scratchCtx.arc(px, py, 2.7, 0, Math.PI * 2);
  scratchCtx.fillStyle = ink;
  scratchCtx.fill();

  scratchCtx.beginPath();
  scratchCtx.arc(px + 0.9, py - 1.1, 1.05, 0, Math.PI * 2);
  scratchCtx.fillStyle = "#FFFFFF";
  scratchCtx.fill();

  // 7. Happy curved comic smile
  scratchCtx.beginPath();
  scratchCtx.moveTo(24.5, 3.5);
  scratchCtx.quadraticCurveTo(21, 7.2, 16.8, 5.2);
  scratchCtx.strokeStyle = ink;
  scratchCtx.lineWidth = 1.9;
  scratchCtx.stroke();

  scratchCtx.restore();

  // 8. Dynamic `source-atop` underwater tint glaze — skipped cleanly when airborne
  if (tintStrength > 0.01) {
    scratchCtx.save();
    scratchCtx.globalCompositeOperation = "source-atop";
    scratchCtx.globalAlpha = Math.max(0, Math.min(1, tintStrength));
    scratchCtx.fillStyle = tintColor;
    scratchCtx.fillRect(0, 0, SCRATCH_W, SCRATCH_H);

    if (sheenColor) {
      const sheen = scratchCtx.createLinearGradient(0, 0, 0, SCRATCH_H * 0.65);
      sheen.addColorStop(0, sheenColor);
      sheen.addColorStop(1, "rgba(147, 197, 253, 0)");
      scratchCtx.fillStyle = sheen;
      scratchCtx.fillRect(0, 0, SCRATCH_W, SCRATCH_H * 0.65);
    }
    scratchCtx.restore();
  }

  scratchCtx.globalCompositeOperation = "source-over";
}

export interface AquariumFishOverlayProps {
  gridRef: React.RefObject<HTMLDivElement | null>;
  runtimeRef: AquariumRuntimeRef;
  enabled: boolean;
  monthKey: string;
}

/**
 * Unified Dual-Layer Clownfish Controller (single physics state, single rAF tick):
 * - Submerged Canvas (`z-10`): clipped strictly to the interior water rects of wet cells
 *   (inset `2px` inside black grid dividers, strictly below each cell's `waterlineY`,
 *   behind crisp `z-20` clinical text and day numbers).
 * - Airborne Canvas (`z-30`): unclipped full-grid surface used during `LEAPING` or while
 *   splash droplets / surface ripples remain active (`0` draw calls when submerged).
 */
export function AquariumFishOverlay({
  gridRef,
  runtimeRef,
  enabled,
  monthKey,
}: AquariumFishOverlayProps) {
  const submergedCanvasRef = useRef<HTMLCanvasElement>(null);
  const airborneCanvasRef = useRef<HTMLCanvasElement>(null);
  const pointerRef = useRef<AquariumPointerInput>({
    active: false,
    x: 0,
    y: 0,
    lastMoveTimeSec: -999,
  });
  const timeSecRef = useRef(0);
  const debugRef = useRef<HTMLDivElement>(null);
  const wasAirborneDirtyRef = useRef(false);

  useEffect(() => {
    const rt = runtimeRef.current;
    rt.enabled = enabled;
    if (typeof document !== "undefined" && !rt.scratchCanvas) {
      const c = document.createElement("canvas");
      c.width = SCRATCH_W * SCRATCH_DPR;
      c.height = SCRATCH_H * SCRATCH_DPR;
      rt.scratchCanvas = c;
      rt.scratchCtx = c.getContext("2d");
    }
  }, [enabled, runtimeRef]);

  useEffect(() => {
    const gridEl = gridRef.current;
    const subCanvas = submergedCanvasRef.current;
    const airCanvas = airborneCanvasRef.current;
    if (!gridEl || !subCanvas || !airCanvas) return;

    const subCtx = subCanvas.getContext("2d");
    const airCtx = airCanvas.getContext("2d");
    if (!subCtx || !airCtx) return;

    const rt = runtimeRef.current;
    if (!rt.scratchCanvas) {
      const c = document.createElement("canvas");
      c.width = SCRATCH_W * SCRATCH_DPR;
      c.height = SCRATCH_H * SCRATCH_DPR;
      rt.scratchCanvas = c;
      rt.scratchCtx = c.getContext("2d");
    }

    let gridW = 0;
    let gridH = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const syncCells = () => {
      const gr = gridEl.getBoundingClientRect();
      if (gr.width <= 0 || gr.height <= 0) return;

      gridW = Math.round(gr.width);
      gridH = Math.round(gr.height);

      // Sync BOTH canvases explicitly to backing pixels
      if (subCanvas.width !== Math.round(gridW * dpr) || subCanvas.height !== Math.round(gridH * dpr)) {
        subCanvas.width = Math.round(gridW * dpr);
        subCanvas.height = Math.round(gridH * dpr);
      }
      if (airCanvas.width !== Math.round(gridW * dpr) || airCanvas.height !== Math.round(gridH * dpr)) {
        airCanvas.width = Math.round(gridW * dpr);
        airCanvas.height = Math.round(gridH * dpr);
      }
      subCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      airCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const nodes = gridEl.querySelectorAll<HTMLElement>("[data-aquarium-cell]");
      const nextCells: AquariumGridCell[] = [];
      const nextMap = new Map<string, { x: number; y: number; width: number; height: number }>();

      nodes.forEach((node) => {
        const key = node.dataset.aquariumCell || "";
        if (!key) return;
        const nr = node.getBoundingClientRect();
        const x = nr.left - gr.left;
        const y = nr.top - gr.top;
        const width = nr.width;
        const height = nr.height;
        const isWet = node.dataset.isWet === "true";
        const row = Number(node.dataset.row || "0");
        const col = Number(node.dataset.col || "0");
        let bands: WaterLayerBand[] = [];
        // Generous default waterline fallback so fish is ALWAYS clipped inside water even before child data-bands mounts
        let waterlineY = isWet ? y + Math.max(24, height * 0.16) : y + height;

        const bandHost = node.dataset.bands
          ? node
          : node.querySelector<HTMLElement>("[data-bands]");
        const bandsStr = bandHost?.dataset.bands;
        if (isWet && bandsStr && bandHost) {
          try {
            const br = bandHost.getBoundingClientRect();
            const bandOffsetY = br.top - gr.top;
            const parsed = JSON.parse(bandsStr) as Array<{
              layer: WaterLayerBand["layer"];
              topY: number;
              bottomY: number;
            }>;
            if (parsed.length > 0) {
              bands = parsed.map((b) => ({
                layer: b.layer,
                topY: bandOffsetY + b.topY,
                bottomY: bandOffsetY + b.bottomY,
              }));
              waterlineY = bands[0].topY;
            }
          } catch {
            // fallback gracefully
          }
        }

        nextMap.set(key, { x, y, width, height });
        nextCells.push({ key, row, col, x, y, width, height, waterlineY, isWet, bands });
      });

      rt.cells = nextCells;
      rt.cellRectByKey = nextMap;

      if (!rt.fish || !nextCells.some((c) => c.key === rt.fish?.currentCellKey && c.isWet)) {
        rt.fish = createInitialFishState(nextCells);
      }
    };

    const drawSubmergedLayer = (fish: AquariumFishState) => {
      subCtx.clearRect(0, 0, gridW, gridH);
      if (!rt.enabled || rt.cells.length === 0) return;

      const isAirborne = fish.mode === "LEAPING";

      // Compound interior water clip mask across ALL wet cells (inset 2px inside crisp black grid borders)
      subCtx.save();
      subCtx.beginPath();
      let wetCount = 0;
      for (const cell of rt.cells) {
        if (!cell.isWet) continue;
        wetCount += 1;
        const inset = 2;
        const top = Math.max(cell.y + inset, cell.waterlineY);
        const h = Math.max(0, cell.y + cell.height - top - inset);
        if (h > 2) {
          subCtx.rect(cell.x + inset, top, Math.max(0, cell.width - inset * 2), h);
        }
      }
      if (wetCount === 0) {
        subCtx.restore();
        return;
      }
      subCtx.clip();

      // 1. Concentric underwater hover ripples
      for (const rp of fish.ripples) {
        subCtx.beginPath();
        subCtx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        subCtx.strokeStyle = `rgba(255, 255, 255, ${(rp.alpha * 0.65).toFixed(3)})`;
        subCtx.lineWidth = 1.4;
        subCtx.stroke();
      }

      // 2. Delicate rising bubble trail
      for (const b of fish.bubbles) {
        subCtx.beginPath();
        subCtx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        subCtx.fillStyle = `rgba(255, 255, 255, ${(b.alpha * 0.32).toFixed(3)})`;
        subCtx.fill();
        subCtx.strokeStyle = `rgba(255, 255, 255, ${(b.alpha * 0.85).toFixed(3)})`;
        subCtx.lineWidth = 0.8;
        subCtx.stroke();
      }

      // 3. Water-tinted submerged comic clownfish (skipped during LEAPING so never double-drawn)
      if (!isAirborne && rt.scratchCanvas && rt.scratchCtx) {
        const activeCell = rt.cells.find((c) => c.key === fish.currentCellKey);
        const tintSpec = resolveWaterLayerTint(fish.y, activeCell?.bands ?? []);
        renderTintedClownfishSprite(
          rt.scratchCtx,
          fish,
          tintSpec.tint,
          tintSpec.sheen,
          fish.waterTintStrength
        );

        const drawW = FISH_RENDER_LENGTH_PX;
        const drawH = (FISH_RENDER_LENGTH_PX * SCRATCH_H) / SCRATCH_W;

        // Soft submerged shadow 6px beneath body
        subCtx.save();
        subCtx.translate(fish.x, fish.y + 6);
        subCtx.scale(Math.abs(fish.facing) * 0.8 + 0.2, 0.35);
        subCtx.beginPath();
        subCtx.arc(0, 0, drawW * 0.38, 0, Math.PI * 2);
        subCtx.fillStyle = `rgba(4, 18, 46, ${(0.24 * fish.opacity).toFixed(3)})`;
        subCtx.fill();
        subCtx.restore();

        // Blit tinted comic clownfish at 0.90 underwater alpha
        subCtx.save();
        subCtx.globalAlpha = Math.max(0.05, Math.min(0.92, fish.opacity));
        subCtx.translate(fish.x, fish.y);
        subCtx.scale(
          fish.facing >= 0 ? Math.max(0.08, fish.facing) : Math.min(-0.08, fish.facing),
          1
        );
        subCtx.rotate(fish.pitchRad * (fish.facing >= 0 ? 1 : -1));
        subCtx.drawImage(rt.scratchCanvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
        subCtx.restore();
      }

      subCtx.restore();
    };

    const drawAirborneLayer = (fish: AquariumFishState) => {
      const hasAirborneContent =
        fish.mode === "LEAPING" ||
        fish.splashDroplets.length > 0 ||
        fish.surfaceRipples.length > 0;

      if (!hasAirborneContent) {
        if (wasAirborneDirtyRef.current) {
          airCtx.clearRect(0, 0, gridW, gridH);
          wasAirborneDirtyRef.current = false;
        }
        return;
      }

      wasAirborneDirtyRef.current = true;
      airCtx.clearRect(0, 0, gridW, gridH);

      // 1. Launch / splash-down surface ripples
      for (const rp of fish.surfaceRipples) {
        airCtx.save();
        airCtx.beginPath();
        airCtx.ellipse(rp.x, rp.y, rp.radius, rp.radius * 0.48, 0, 0, Math.PI * 2);
        airCtx.strokeStyle = `rgba(125, 211, 252, ${(rp.alpha * 0.9).toFixed(3)})`;
        airCtx.lineWidth = 2.0;
        airCtx.stroke();
        airCtx.beginPath();
        airCtx.ellipse(rp.x, rp.y, rp.radius * 0.72, rp.radius * 0.34, 0, 0, Math.PI * 2);
        airCtx.strokeStyle = `rgba(255, 255, 255, ${(rp.alpha * 0.95).toFixed(3)})`;
        airCtx.lineWidth = 1.4;
        airCtx.stroke();
        airCtx.restore();
      }

      // 2. Detached elliptical drop shadow floating on flat surface during LEAPING
      if (fish.mode === "LEAPING") {
        const shadowScale = 0.85 + 0.35 * fish.arcZ;
        const shadowAlpha = 0.22 * (1 - 0.35 * fish.arcZ);
        airCtx.save();
        airCtx.translate(fish.groundX, fish.groundY + 12);
        airCtx.beginPath();
        airCtx.ellipse(
          0,
          0,
          FISH_RENDER_LENGTH_PX * 0.42 * shadowScale,
          7 * shadowScale,
          0,
          0,
          Math.PI * 2
        );
        airCtx.fillStyle = `rgba(15, 23, 42, ${shadowAlpha.toFixed(3)})`;
        airCtx.fill();
        airCtx.restore();
      }

      // 3. Ballistic sparkling water droplets
      for (const dr of fish.splashDroplets) {
        airCtx.save();
        airCtx.globalAlpha = dr.alpha;
        airCtx.beginPath();
        airCtx.arc(dr.x, dr.y, dr.r, 0, Math.PI * 2);
        airCtx.fillStyle = dr.color;
        airCtx.fill();
        airCtx.strokeStyle = "rgba(14, 165, 233, 0.55)";
        airCtx.lineWidth = 0.75;
        airCtx.stroke();
        airCtx.restore();
      }

      // 4. Glossy untinted airborne comic clownfish with 3D scale swell & dynamic arc pitch
      if (fish.mode === "LEAPING" && rt.scratchCanvas && rt.scratchCtx) {
        renderTintedClownfishSprite(
          rt.scratchCtx,
          fish,
          "rgba(0,0,0,0)",
          null,
          0
        );

        const drawW = FISH_RENDER_LENGTH_PX * fish.leapScale;
        const drawH = (drawW * SCRATCH_H) / SCRATCH_W;

        airCtx.save();
        airCtx.globalAlpha = 1;
        airCtx.translate(fish.x, fish.y);
        airCtx.scale(fish.facing >= 0 ? 1 : -1, 1);
        airCtx.rotate(fish.pitchRad * (fish.facing >= 0 ? 1 : -1));
        airCtx.drawImage(rt.scratchCanvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
        airCtx.restore();
      }
    };

    const updateDebugAttrs = (fish: AquariumFishState) => {
      if (!debugRef.current) return;
      debugRef.current.dataset.fishCell = fish.currentCellKey || "";
      debugRef.current.dataset.fishLayer = fish.currentLayer;
      debugRef.current.dataset.fishMode = fish.mode;
      debugRef.current.dataset.fishArcZ = fish.arcZ.toFixed(2);
      debugRef.current.dataset.fishScale = fish.leapScale.toFixed(2);
      debugRef.current.dataset.fishX = String(Math.round(fish.x));
      debugRef.current.dataset.fishY = String(Math.round(fish.y));
      debugRef.current.dataset.subW = String(subCanvas.width);
      debugRef.current.dataset.airW = String(airCanvas.width);
    };

    // Immediate measure & first paint so fish is ALWAYS visible on frame 1
    syncCells();
    if (rt.fish && rt.cells.length > 0) {
      drawSubmergedLayer(rt.fish);
      updateDebugAttrs(rt.fish);
    }

    // Re-sync after child LiquidCellCanvas effects populate exact `data-bands`
    const syncTimer = window.setTimeout(() => {
      syncCells();
      if (rt.fish && rt.cells.length > 0) {
        drawSubmergedLayer(rt.fish);
        updateDebugAttrs(rt.fish);
      }
    }, 120);

    const ro = new ResizeObserver(syncCells);
    ro.observe(gridEl);

    const onPointerMove = (e: PointerEvent) => {
      const gr = gridEl.getBoundingClientRect();
      pointerRef.current.active = true;
      pointerRef.current.x = e.clientX - gr.left;
      pointerRef.current.y = e.clientY - gr.top;
      pointerRef.current.lastMoveTimeSec = timeSecRef.current;
    };
    const onPointerLeave = () => {
      pointerRef.current.active = false;
    };
    gridEl.addEventListener("pointermove", onPointerMove, { passive: true });
    gridEl.addEventListener("pointerleave", onPointerLeave, { passive: true });

    // Default visible = true so initial draw is never gated out before IO callback fires
    let isVisible = true;
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          isVisible = entries.some((e) => e.isIntersecting);
        },
        { rootMargin: "120px" }
      );
      io.observe(gridEl);
    }

    let isTabVisible = typeof document !== "undefined" ? !document.hidden : true;
    const onVisibility = () => {
      isTabVisible = !document.hidden;
    };
    document.addEventListener("visibilitychange", onVisibility);

    let rafId = 0;
    let lastTs = 0;
    const tick = (ts: number) => {
      rafId = requestAnimationFrame(tick);
      if (!rt.enabled || !isVisible || !isTabVisible) {
        lastTs = ts;
        return;
      }
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      timeSecRef.current += dt;

      if (rt.fish && rt.cells.length > 0) {
        stepAquariumFish(rt.fish, rt.cells, pointerRef.current, dt, timeSecRef.current);
        drawSubmergedLayer(rt.fish);
        drawAirborneLayer(rt.fish);
        updateDebugAttrs(rt.fish);
      }
    };

    if (enabled) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      window.clearTimeout(syncTimer);
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      io?.disconnect();
      gridEl.removeEventListener("pointermove", onPointerMove);
      gridEl.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, gridRef, monthKey, runtimeRef]);

  return (
    <>
      {/* Submerged Clipped Layer (z-10, strictly inside wet cells behind z-20 clinical text) */}
      <canvas
        ref={submergedCanvasRef}
        aria-hidden="true"
        data-testid="aquarium-submerged-canvas"
        className="pointer-events-none absolute inset-0 z-10 block w-full h-full"
      />

      {/* Airborne Unclipped Leap Layer (z-30, over dry white boxes 11, 8, 22) */}
      <div
        ref={debugRef}
        aria-hidden="true"
        data-testid="aquarium-fish-overlay"
        data-aquarium-enabled={enabled ? "true" : "false"}
        data-fish-size={String(FISH_RENDER_LENGTH_PX)}
        className="pointer-events-none absolute inset-0 z-30 overflow-visible"
      >
        <canvas
          ref={airborneCanvasRef}
          aria-hidden="true"
          data-testid="aquarium-airborne-canvas"
          className="pointer-events-none block w-full h-full"
        />
      </div>
    </>
  );
}
