"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createNoise2D } from "simplex-noise";
import { subscribeLiquidCell } from "./liquidClock";
import { type AquariumRuntimeRef } from "../AquariumFishOverlay";
import {
  computeStrataLayout,
  formatStageLabel,
  hashDateSeed,
  hexToRgba,
  type DayLiquidCounts,
  type LiquidStageKey,
} from "./liquidMath";

interface LiquidCellCanvasProps {
  cellId: string;
  day: DayLiquidCounts;
  pointerRef: React.MutableRefObject<{
    active: boolean;
    normX: number;
    velY: number;
    pulse: number;
  }>;
  headerContent?: React.ReactNode;
  reserveHeaderPx?: number;
  weightMaxCap?: number;
  customLabels?: Partial<Record<LiquidStageKey, string>>;
  aquariumRuntime?: AquariumRuntimeRef;
  aquariumCellKey?: string;
}

interface WaveBoundary {
  restY: number;
  heights: Float32Array;
  velocities: Float32Array;
  speedMul: number;
  dirSign: number;
  ampPx: number;
  seedOffset: number;
}

interface Bubble {
  x: number; // 0..1 normalized
  y: number; // 0..1 within bottom stratum
  r: number;
  speed: number;
  seed: number;
}

const NODE_COUNT = 30;
const TENSION = 42;
const SPREAD = 0.24;
const DAMPING = 2.8;

function makePrng(seed: number): () => number {
  let s = Math.floor(seed * 2147483647) || 1337;
  return () => {
    s = (Math.imul(s, 48271) % 2147483647) >>> 0;
    return s / 2147483647;
  };
}

export function LiquidCellCanvas({
  cellId,
  day,
  pointerRef,
  headerContent,
  reserveHeaderPx = 28,
  weightMaxCap = 400,
  customLabels,
  aquariumRuntime,
  aquariumCellKey,
}: LiquidCellCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isVisible, setIsVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  const seed = useMemo(() => hashDateSeed(cellId), [cellId]);
  const noise2D = useMemo(() => createNoise2D(makePrng(seed)), [seed]);

  const layout = useMemo(
    () =>
      computeStrataLayout(day, size.h || 168, {
        reserveHeaderPx,
        weightMaxCap,
      }),
    [day, reserveHeaderPx, size.h, weightMaxCap]
  );

  // Detect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  // Track cell size with ResizeObserver
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pause animation for offscreen cells
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        setIsVisible(entries.some((e) => e.isIntersecting));
      },
      { rootMargin: "80px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w <= 0 || size.h <= 0 || layout.strata.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = size.w;
    const H = size.h;
    const strata = layout.strata;

    // One spring-mass wave boundary at the top of each stratum
    const boundaries: WaveBoundary[] = strata.map((s, idx) => ({
      restY: s.topY,
      heights: new Float32Array(NODE_COUNT),
      velocities: new Float32Array(NODE_COUNT),
      speedMul: idx === 0 ? 0.55 : 0.72 + (idx % 2) * 0.14,
      dirSign: idx % 2 === 0 ? 1 : -1,
      ampPx: idx === 0 ? 2.6 : 2.2,
      seedOffset: seed * 31 + idx * 7.3,
    }));

    // Wobbling micro-bubbles inside the bottom stratum
    const rng = makePrng(seed + 0.17);
    const bubbleCount = 3 + Math.floor(rng() * 4);
    const bubbles: Bubble[] = Array.from({ length: bubbleCount }, (_, i) => ({
      x: 0.12 + rng() * 0.76,
      y: rng(),
      r: 1.4 + rng() * 2.1,
      speed: 0.16 + rng() * 0.22,
      seed: i * 11.7 + seed * 19,
    }));

    const sampleY = (b: WaveBoundary, i: number, t: number): number => {
      const u = i / (NODE_COUNT - 1);
      const xPx = u * W;
      // Gentle ambient simplex-noise swell + spring displacement
      const n = noise2D(u * 2.6 + t * 0.34 * b.speedMul * b.dirSign, b.seedOffset);
      const n2 = noise2D(u * 5.2 - t * 0.2 * b.speedMul, b.seedOffset + 4.1) * 0.35;
      // Capillary meniscus curve-up within outer 7px of glass walls
      let wallLift = 0;
      if (xPx < 7) {
        wallLift = -2.4 * Math.pow(1 - xPx / 7, 2);
      } else if (xPx > W - 7) {
        wallLift = -2.4 * Math.pow(1 - (W - xPx) / 7, 2);
      }
      return b.restY + (n + n2) * b.ampPx + b.heights[i] + wallLift;
    };

    const traceWave = (pts: number[]) => {
      const step = W / (NODE_COUNT - 1);
      ctx.moveTo(0, pts[0]);
      for (let i = 0; i < NODE_COUNT - 1; i++) {
        const x1 = i * step;
        const y1 = pts[i];
        const x2 = (i + 1) * step;
        const y2 = pts[i + 1];
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5;
        ctx.quadraticCurveTo(x1, y1, mx, my);
      }
      ctx.lineTo(W, pts[NODE_COUNT - 1]);
    };

    const renderFrame = (timeSec: number, dt: number, allowPhysics: boolean) => {
      // 1. Step spring-mass shallow-water physics + pointer wake
      if (allowPhysics) {
        const ptr = pointerRef.current;
        if (ptr.active || ptr.pulse > 0.01) {
          const hitIdx = Math.max(
            1,
            Math.min(NODE_COUNT - 2, Math.round(ptr.normX * (NODE_COUNT - 1)))
          );
          const impulse = ptr.pulse > 0.01 ? 18 * ptr.pulse : ptr.velY * 22;
          if (Math.abs(impulse) > 0.05) {
            boundaries.forEach((b, bIdx) => {
              const falloff = Math.max(0.25, 1 - bIdx * 0.22);
              for (let k = -2; k <= 2; k++) {
                const idx = hitIdx + k;
                if (idx >= 1 && idx < NODE_COUNT - 1) {
                  b.velocities[idx] += impulse * falloff * (1 - Math.abs(k) * 0.3);
                }
              }
            });
          }
          ptr.velY *= 0.6;
          ptr.pulse *= 0.72;
        }

        for (const b of boundaries) {
          for (let i = 1; i < NODE_COUNT - 1; i++) {
            const acc = -TENSION * b.heights[i] - DAMPING * b.velocities[i];
            b.velocities[i] += acc * dt;
            b.heights[i] += b.velocities[i] * dt;
          }
          // Neighbor wave propagation
          for (let pass = 0; pass < 2; pass++) {
            for (let i = 1; i < NODE_COUNT - 1; i++) {
              const leftD = SPREAD * (b.heights[i] - b.heights[i - 1]);
              const rightD = SPREAD * (b.heights[i] - b.heights[i + 1]);
              b.velocities[i - 1] += leftD;
              b.velocities[i + 1] += rightD;
            }
          }
          // Pin ends softly
          b.heights[0] = 0;
          b.heights[NODE_COUNT - 1] = 0;
        }

        // Advance bubbles
        for (const bub of bubbles) {
          bub.y -= bub.speed * dt;
          if (bub.y < 0.08) {
            bub.y = 0.96;
            bub.x = 0.12 + ((bub.x + 0.37) % 0.76);
          }
        }
      }

      // 2. Clear crystal-clear tank background
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, W, H);

      // Compute sampled wave points
      const sampled = boundaries.map((b) => {
        const arr = new Array<number>(NODE_COUNT);
        for (let i = 0; i < NODE_COUNT; i++) {
          arr[i] = sampleY(b, i, timeSec);
        }
        return arr;
      });

      // 3. Draw each translucent water stratum from bottom up? No, top-to-bottom clipped cleanly
      for (let sIdx = 0; sIdx < strata.length; sIdx++) {
        const s = strata[sIdx];
        const pal = s.palette;
        const alpha = pal.minAlpha + (pal.maxAlpha - pal.minAlpha) * s.weight;
        const topPts = sampled[sIdx];
        const botPts = sIdx < strata.length - 1 ? sampled[sIdx + 1] : null;

        ctx.save();
        ctx.beginPath();
        traceWave(topPts);
        if (botPts) {
          const step = W / (NODE_COUNT - 1);
          for (let i = NODE_COUNT - 1; i >= 0; i--) {
            ctx.lineTo(i * step, botPts[i]);
          }
        } else {
          ctx.lineTo(W, H);
          ctx.lineTo(0, H);
        }
        ctx.closePath();

        // Vertical depth gradient scaled by optical weight
        const grad = ctx.createLinearGradient(0, s.topY, 0, s.bottomY);
        grad.addColorStop(0, hexToRgba(pal.topHex, Math.max(0.45, alpha - 0.1)));
        grad.addColorStop(0.45, hexToRgba(pal.midHex, alpha));
        grad.addColorStop(1, hexToRgba(pal.botHex, Math.min(0.96, alpha + 0.06)));
        ctx.fillStyle = grad;
        ctx.fill();

        // Clip inside stratum for caustics & micro-bubbles
        ctx.clip();

        // Subtle drifting caustic light rays on topmost and bottom strata
        if (s.isTopmost || s.isBottom) {
          const rayCount = s.isTopmost ? 3 : 2;
          for (let r = 0; r < rayCount; r++) {
            const drift =
              noise2D(timeSec * 0.16 + r * 3.1, seed * 17 + sIdx) * W * 0.12;
            const rx = W * (0.2 + r * 0.3) + drift;
            const rw = 16 + r * 7;
            const rayGrad = ctx.createLinearGradient(rx, s.topY, rx - 18, s.bottomY);
            const rayAlpha = (0.07 + s.weight * 0.06) * (s.isTopmost ? 1 : 0.75);
            rayGrad.addColorStop(0, `rgba(255,255,255,${rayAlpha.toFixed(3)})`);
            rayGrad.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = rayGrad;
            ctx.beginPath();
            ctx.moveTo(rx, s.topY);
            ctx.lineTo(rx + rw, s.topY);
            ctx.lineTo(rx + rw - 24, s.bottomY);
            ctx.lineTo(rx - 24, s.bottomY);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Wobbling micro-bubbles inside the bottom stratum
        if (s.isBottom) {
          for (const bub of bubbles) {
            const sway = noise2D(timeSec * 0.9, bub.seed) * 3.5;
            const bx = bub.x * W + sway;
            const by = s.topY + bub.y * Math.max(12, s.heightPx - 6);
            ctx.beginPath();
            ctx.arc(bx, by, bub.r, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(255,255,255,0.22)";
            ctx.fill();
            ctx.strokeStyle = "rgba(255,255,255,0.68)";
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }

        ctx.restore();

        // 4. Double-stroke specular meniscus rim along boundary
        ctx.save();
        ctx.beginPath();
        traceWave(topPts);
        ctx.strokeStyle = hexToRgba(pal.rimShadowHex, 0.38);
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.beginPath();
        traceWave(topPts);
        ctx.strokeStyle = s.isTopmost
          ? "rgba(255,255,255,0.88)"
          : "rgba(255,255,255,0.74)";
        ctx.lineWidth = s.isTopmost ? 1.5 : 1.2;
        ctx.stroke();
        ctx.restore();

        // 5. Buoyant dot-free label GPU transform (zero React re-renders per frame)
        const el = labelRefs.current[sIdx];
        if (el) {
          const midIdx = Math.floor(NODE_COUNT / 2);
          const waveDelta = topPts[midIdx] - bRestY(boundaries[sIdx]);
          const slope =
            (topPts[Math.min(NODE_COUNT - 1, midIdx + 2)] -
              topPts[Math.max(0, midIdx - 2)]) /
            4;
          const bobY = Math.max(-1.6, Math.min(1.6, waveDelta * 0.45));
          const tiltDeg = Math.max(-0.4, Math.min(0.4, slope * 0.14));
          el.style.transform = `translate3d(0, ${bobY.toFixed(2)}px, 0) rotate(${tiltDeg.toFixed(2)}deg)`;
        }
      }

      // 6. Subtle glass vessel wall bevel reflections
      ctx.save();
      const leftRefl = ctx.createLinearGradient(0, 0, 5, 0);
      leftRefl.addColorStop(0, "rgba(255,255,255,0.45)");
      leftRefl.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = leftRefl;
      ctx.fillRect(0, 0, 5, H);

      const rightRefl = ctx.createLinearGradient(W, 0, W - 5, 0);
      rightRefl.addColorStop(0, "rgba(255,255,255,0.38)");
      rightRefl.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = rightRefl;
      ctx.fillRect(W - 5, 0, 5, H);

      // Thin bright top air-gap lip
      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0.5, 0.5);
      ctx.lineTo(W - 0.5, 0.5);
      ctx.stroke();
      ctx.restore();
    };

    const bRestY = (b: WaveBoundary) => b.restY;

    // Draw initial crisp frame immediately
    renderFrame(seed * 10, 0.016, false);

    if (reducedMotion || !isVisible) {
      return;
    }

    return subscribeLiquidCell(cellId, (timeSec, dt) => {
      renderFrame(timeSec + seed * 10, dt, true);
    });
  }, [aquariumCellKey, aquariumRuntime, cellId, isVisible, layout, noise2D, pointerRef, reducedMotion, seed, size.h, size.w]);

  const isCompact = size.w > 0 && size.w < 135;

  const bandsJson = useMemo(() => {
    if (layout.strata.length === 0) return undefined;
    return JSON.stringify(
      layout.strata.map((s) => ({
        layer: s.key,
        topY: Math.round(s.topY),
        bottomY: Math.round(s.bottomY),
      }))
    );
  }, [layout.strata]);

  return (
    <div
      ref={hostRef}
      data-bands={bandsJson}
      className="absolute inset-0 overflow-hidden bg-white"
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="block w-full h-full pointer-events-none"
      />

      {/* Optional Top Header Content (z-20 stays razor-sharp above submerged z-10 clownfish) */}
      {headerContent && (
        <div className="pointer-events-none absolute top-0 left-0 right-0 z-20 px-2.5 pt-2.5">
          {headerContent}
        </div>
      )}

      {/* Buoyant Dot-Free Text Overlay (z-20 stays razor-sharp above submerged z-10 clownfish) */}
      <div className="pointer-events-none absolute inset-0 z-20">
        {layout.strata.map((s, idx) => {
          const fontSize = 11 + s.weight * 1.4;
          const fontWeight = s.weight > 0.65 ? 700 : s.weight > 0.35 ? 600 : 500;
          const text = customLabels?.[s.key] ?? formatStageLabel(s.key, s.count, isCompact);
          return (
            <div
              key={s.key}
              ref={(node) => {
                labelRefs.current[idx] = node;
              }}
              style={{
                top: `${Math.round(s.labelTopY - 8)}px`,
                color: s.palette.textHex,
                fontSize: `${fontSize.toFixed(1)}px`,
                fontWeight,
              }}
              className="absolute left-3 right-3 leading-none whitespace-nowrap truncate tabular-nums will-change-transform tracking-[-0.01em]"
            >
              {text}
            </div>
          );
        })}
      </div>
    </div>
  );
}
