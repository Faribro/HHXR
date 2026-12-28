"use client";

import React, { useEffect, useState } from "react";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import type { CascadeKpis } from "@/types/hhxr";
import { computeCoInfected } from "@/lib/monthNav";
import {
  TRAIN_COUPLER_KEYS,
  TRAIN_STAGE_SPECS,
  deriveTrainState,
  shouldShowSteam,
  type TrainStageKey,
} from "./cascadeTrainModel";
import { ClosedSettingsBackdrop } from "./ClosedSettingsBackdrop";
import {
  IST_PHASE_PALETTES,
  getIstDayPhase,
  type IstDayPhase,
} from "./istDayPhase";
import styles from "./CascadeKpiStrip.module.css";

export type CascadeStageFilter = TrainStageKey;

interface CascadeKpiStripProps {
  kpis: CascadeKpis;
  screenedLabel?: string;
  screenedSubtext?: string;
  subMode?: "default" | "day_vs_month";
  monthKpis?: CascadeKpis;
  selectedStage?: CascadeStageFilter | null;
  onSelectStage?: (stage: CascadeStageFilter) => void;
}

const STAGE_LIVERY: Record<
  TrainStageKey,
  { roof: string; shell: string; border: string; ring: string }
> = {
  screened: {
    roof: "linear-gradient(180deg, #3B82F6 0%, #1E3A8A 50%, #172554 100%)",
    shell: "linear-gradient(180deg, #1E3A8A 0%, #172554 100%)",
    border: "rgba(96, 165, 250, 0.4)",
    ring: "#60A5FA",
  },
  suspected: {
    roof: "linear-gradient(180deg, #FBBF24 0%, #D97706 50%, #92400E 100%)",
    shell: "linear-gradient(180deg, #D97706 0%, #92400E 100%)",
    border: "rgba(251, 191, 36, 0.45)",
    ring: "#FBBF24",
  },
  referred: {
    roof: "linear-gradient(180deg, #A78BFA 0%, #7C3AED 50%, #5B21B6 100%)",
    shell: "linear-gradient(180deg, #6D28D9 0%, #4C1D95 100%)",
    border: "rgba(196, 181, 253, 0.48)",
    ring: "#A78BFA",
  },
  diagnosed: {
    roof: "linear-gradient(180deg, #F87171 0%, #DC2626 50%, #7F1D1D 100%)",
    shell: "linear-gradient(180deg, #DC2626 0%, #7F1D1D 100%)",
    border: "rgba(248, 113, 113, 0.45)",
    ring: "#F87171",
  },
  tbTx: {
    roof: "linear-gradient(180deg, #38BDF8 0%, #0284C7 50%, #075985 100%)",
    shell: "linear-gradient(180deg, #0284C7 0%, #075985 100%)",
    border: "rgba(56, 189, 248, 0.45)",
    ring: "#38BDF8",
  },
  artTx: {
    roof: "linear-gradient(180deg, #4ADE80 0%, #16A34A 50%, #14532D 100%)",
    shell: "linear-gradient(180deg, #16A34A 0%, #14532D 100%)",
    border: "rgba(74, 222, 128, 0.45)",
    ring: "#4ADE80",
  },
};

function fmt(n: number): string {
  return n.toLocaleString("en-IN");
}

function formatPct(num: number, den: number, oneDecimalUnderTen = false): string | null {
  if (den <= 0) return null;
  const raw = Math.min(100, (num / den) * 100);
  if (oneDecimalUnderTen && raw > 0 && raw < 10) {
    return `${raw.toFixed(1)}%`;
  }
  return `${Math.round(raw)}%`;
}

function SteamWheel({
  size = 20,
  spinning,
  wheelDuration,
  playState,
}: {
  size?: 20 | 28;
  spinning: boolean;
  wheelDuration: string;
  playState: "running" | "paused";
}) {
  const rimWidth = size === 28 ? 3.4 : 2.5;
  const radius = size / 2 - rimWidth / 2;
  const center = size / 2;
  const wheelStyle = {
    "--wheel-duration": wheelDuration,
    "--play-state": playState,
  } as React.CSSProperties;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      style={wheelStyle}
      className={`pointer-events-none block shrink-0 drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)] ${
        spinning ? styles.wheelSpin : ""
      }`}
    >
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="#F59E0B"
        stroke="#1C1917"
        strokeWidth={rimWidth}
      />
      <circle
        cx={center}
        cy={center}
        r={radius - rimWidth / 2 - 0.5}
        fill="none"
        stroke="#FDE68A"
        strokeWidth="0.7"
        opacity="0.7"
      />
      <line
        x1={center}
        y1={rimWidth}
        x2={center}
        y2={size - rimWidth}
        stroke="#451A03"
        strokeWidth={size === 28 ? "1.9" : "1.4"}
        opacity="0.6"
      />
      <line
        x1={rimWidth}
        y1={center}
        x2={size - rimWidth}
        y2={center}
        stroke="#451A03"
        strokeWidth={size === 28 ? "1.9" : "1.4"}
        opacity="0.6"
      />
      <line
        x1={size * 0.22}
        y1={size * 0.22}
        x2={size * 0.78}
        y2={size * 0.78}
        stroke="#451A03"
        strokeWidth="1.2"
        opacity="0.45"
      />
      <line
        x1={size * 0.78}
        y1={size * 0.22}
        x2={size * 0.22}
        y2={size * 0.78}
        stroke="#451A03"
        strokeWidth="1.2"
        opacity="0.45"
      />
      <circle
        cx={center}
        cy={center}
        r={size * 0.21}
        fill="#B45309"
        stroke="#78350F"
        strokeWidth="1"
      />
      <circle cx={center} cy={center} r={size * 0.08} fill="#FCD34D" />
    </svg>
  );
}

function LocomotiveConnectingRods({
  spinning,
  wheelDuration,
  playState,
}: {
  spinning: boolean;
  wheelDuration: string;
  playState: "running" | "paused";
}) {
  const rodStyle = {
    "--wheel-duration": wheelDuration,
    "--play-state": playState,
  } as React.CSSProperties;

  return (
    <svg
      data-testid="locomotive-rods"
      aria-hidden="true"
      width="98"
      height="30"
      viewBox="0 0 98 30"
      fill="none"
      className="pointer-events-none absolute left-0 bottom-0 z-30 overflow-visible"
    >
      <g style={rodStyle} className={spinning ? styles.crankOrbit : ""}>
        <line
          x1="16"
          y1="20"
          x2="42"
          y2="20"
          stroke="#F8FAFC"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <line
          x1="42"
          y1="20"
          x2="78"
          y2="16"
          stroke="#F8FAFC"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle cx="16" cy="20" r="2.6" fill="#27272A" stroke="#FFFFFF" strokeWidth="1" />
        <circle cx="42" cy="20" r="3.4" fill="#27272A" stroke="#FFFFFF" strokeWidth="1.2" />
        <circle cx="78" cy="16" r="2.9" fill="#27272A" stroke="#FFFFFF" strokeWidth="1.1" />
      </g>
    </svg>
  );
}

function BufferCoupler({
  testId,
  isDispatching,
  hoveredHighlight,
  delaySec,
}: {
  testId: string;
  isDispatching: boolean;
  hoveredHighlight: boolean;
  delaySec: number;
}) {
  const pulseStyle = {
    "--coupler-delay": `${delaySec}s`,
  } as React.CSSProperties;

  return (
    <div
      data-testid={testId}
      aria-hidden="true"
      className="hidden md:flex pointer-events-none absolute -right-[10px] bottom-[20px] w-[10px] h-[9px] items-center justify-between z-20"
    >
      <div className="w-[3px] h-[8px] bg-gradient-to-r from-[#0F172A] to-[#475569] border-y border-r border-white/30 rounded-r-[1px]" />
      <div
        className={`flex-1 h-[3px] border-y border-white/25 transition-colors ${
          hoveredHighlight ? "bg-amber-300" : "bg-[#111827]"
        }`}
      />
      <div className="w-[3px] h-[8px] bg-gradient-to-l from-[#0F172A] to-[#475569] border-y border-l border-white/30 rounded-l-[1px]" />
      {isDispatching && (
        <span
          style={pulseStyle}
          className={`absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px] bg-amber-300 shadow-[0_0_8px_#FBBF24] ${styles.couplerGlow}`}
        />
      )}
    </div>
  );
}

export function CascadeKpiStrip({
  kpis,
  screenedLabel = "Total Screened",
  screenedSubtext,
  subMode = "default",
  monthKpis,
  selectedStage = null,
  onSelectStage,
}: CascadeKpiStripProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [dayPhase, setDayPhase] = useState<IstDayPhase>("day");

  useEffect(() => {
    setDayPhase(getIstDayPhase());
    const interval = setInterval(() => {
      setDayPhase(getIstDayPhase());
    }, 60_000);
    return () => {
      clearInterval(interval);
    };
  }, []);

  const phasePalette = IST_PHASE_PALETTES[dayPhase];

  const trainState = deriveTrainState({
    screened: kpis.screened,
    userPaused: false,
    isDispatching: false,
    reducedMotion: prefersReducedMotion,
  });

  const showSteam = shouldShowSteam(trainState, kpis.screened);
  const isAnimating = trainState === "idle" || trainState === "dispatching";
  const wheelDuration = trainState === "dispatching" ? "0.95s" : "2.2s";
  const trussDuration = trainState === "dispatching" ? "0.24s" : "0.58s";
  const steamDuration = trainState === "dispatching" ? "1.05s" : "1.8s";
  const playState: "running" | "paused" = isAnimating ? "running" : "paused";

  const showMonthRef = subMode === "day_vs_month" && Boolean(monthKpis);

  const suspectedCount = kpis.referred;
  const documentedRef = kpis.documented;
  const pendingRef = Math.max(0, suspectedCount - documentedRef);
  const suspectedPct = formatPct(suspectedCount, kpis.screened);
  const referredPct = formatPct(documentedRef, suspectedCount, true);

  const tbPos = kpis.diagnosedTb;
  const hivPos = kpis.diagnosedHiv;
  const coInfected = computeCoInfected(kpis.diagnosedTotal, tbPos, hivPos);
  const tbOnly = Math.max(0, tbPos - coInfected);
  const hivOnly = Math.max(0, hivPos - coInfected);
  const tbTx = kpis.tbTreatmentInitiated;
  const artTx = kpis.artInitiated;
  const tbPct = formatPct(tbTx, tbPos);
  const artPct = formatPct(artTx, hivPos);

  const node1Sub =
    screenedSubtext ||
    (showMonthRef && monthKpis
      ? `Month: ${fmt(monthKpis.screened)} Screened`
      : `${fmt(kpis.readyInDrive)} Records Ready`);

  const diagTooltip = `${fmt(kpis.diagnosedTotal)} unique diagnosed · ${fmt(tbOnly)} TB-only · ${fmt(coInfected)} TB-HIV · ${fmt(hivOnly)} HIV-only`;

  const renderBody = (key: TrainStageKey) => {
    switch (key) {
      case "screened":
        return (
          <>
            <div className="text-[11px] xl:text-[12px] font-semibold text-slate-600 leading-tight whitespace-nowrap truncate">
              {screenedLabel}
            </div>
            <div className="text-[17px] xl:text-[20px] font-extrabold text-[#0F172A] tabular-nums leading-none my-1">
              {fmt(kpis.screened)}
            </div>
            <div className="text-[9.5px] xl:text-[10.5px] font-medium text-slate-500 tabular-nums whitespace-nowrap truncate">
              {node1Sub}
            </div>
          </>
        );
      case "suspected":
        return (
          <>
            <div className="text-[11px] xl:text-[12px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
              Suspected
            </div>
            <div className="flex items-baseline gap-1.5 my-1 whitespace-nowrap">
              <span className="text-[17px] xl:text-[20px] font-extrabold text-[#0F172A] tabular-nums leading-none">
                {fmt(suspectedCount)}
              </span>
              {suspectedPct ? (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#B45309] tabular-nums whitespace-nowrap">
                  {suspectedPct}
                </span>
              ) : (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#64748B]">
                  N/A
                </span>
              )}
            </div>
            <div className="text-[9.5px] xl:text-[10.5px] font-medium text-slate-500 tabular-nums whitespace-nowrap truncate">
              {suspectedCount === 0
                ? "No Suspected Cases"
                : `${fmt(pendingRef)} Pending Referral`}
            </div>
          </>
        );
      case "referred":
        return (
          <>
            <div className="text-[11px] xl:text-[12px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
              Referred
            </div>
            <div className="flex items-baseline gap-1 my-1 whitespace-nowrap">
              <span className="text-[17px] xl:text-[20px] font-extrabold text-[#0F172A] tabular-nums leading-none">
                {fmt(documentedRef)}
              </span>
              <span className="text-[10px] xl:text-[11px] font-medium text-slate-400 tabular-nums whitespace-nowrap">
                / {fmt(suspectedCount)}
              </span>
              {referredPct ? (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#6D28D9] tabular-nums whitespace-nowrap">
                  {referredPct}
                </span>
              ) : (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#64748B]">
                  N/A
                </span>
              )}
            </div>
            <div className="text-[9.5px] xl:text-[10.5px] font-medium text-slate-500 tabular-nums whitespace-nowrap truncate">
              From Suspected Pool
            </div>
          </>
        );
      case "diagnosed":
        return (
          <>
            <div className="text-[11px] xl:text-[12px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
              Diagnosed
            </div>
            <div className="text-[17px] xl:text-[20px] font-extrabold text-[#0F172A] tabular-nums leading-none my-1">
              {fmt(kpis.diagnosedTotal)}
            </div>
            <div
              title={diagTooltip}
              className="text-[9.5px] xl:text-[10.5px] font-medium text-slate-500 tabular-nums whitespace-nowrap truncate"
            >
              <span className="text-[#B91C1C] font-semibold">{fmt(tbPos)} TB+</span>
              {" • "}
              <span>{fmt(hivPos)} HIV+</span>
              {coInfected > 0 && (
                <>
                  {" • "}
                  <span className="text-[#64748B]">{fmt(coInfected)} Co-inf.</span>
                </>
              )}
            </div>
          </>
        );
      case "tbTx":
        return (
          <>
            <div className="text-[11px] xl:text-[12px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
              TB Treatment
            </div>
            <div className="flex items-baseline gap-1 my-1 whitespace-nowrap">
              <span className="text-[17px] xl:text-[20px] font-extrabold text-[#0F172A] tabular-nums leading-none">
                {fmt(tbTx)}
              </span>
              <span className="text-[10px] xl:text-[11px] font-medium text-slate-400 tabular-nums whitespace-nowrap">
                / {fmt(tbPos)}
              </span>
              {tbPct ? (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#0284C7] tabular-nums whitespace-nowrap">
                  {tbPct}
                </span>
              ) : (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#64748B]">
                  N/A
                </span>
              )}
            </div>
            <div className="text-[9.5px] xl:text-[10.5px] font-medium text-slate-500 tabular-nums whitespace-nowrap truncate">
              {tbPos === 0 ? "No TB+ Cases" : `${fmt(kpis.tbPending)} Pending Initiation`}
            </div>
          </>
        );
      case "artTx":
        return (
          <>
            <div className="text-[11px] xl:text-[12px] font-semibold text-slate-600 leading-tight whitespace-nowrap">
              ART Initiated
            </div>
            <div className="flex items-baseline gap-1 my-1 whitespace-nowrap">
              <span className="text-[17px] xl:text-[20px] font-extrabold text-[#0F172A] tabular-nums leading-none">
                {fmt(artTx)}
              </span>
              <span className="text-[10px] xl:text-[11px] font-medium text-slate-400 tabular-nums whitespace-nowrap">
                / {fmt(hivPos)}
              </span>
              {artPct ? (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                  {artPct}
                </span>
              ) : (
                <span className="text-[10px] xl:text-[11px] font-semibold text-[#64748B]">
                  N/A
                </span>
              )}
            </div>
            <div className="text-[9.5px] xl:text-[10.5px] font-medium text-slate-500 tabular-nums whitespace-nowrap truncate">
              {hivPos === 0 ? "No HIV+ Cases" : `${fmt(kpis.artPending)} Pending Initiation`}
            </div>
          </>
        );
    }
  };

  const getAriaLabel = (specBadge: string, key: TrainStageKey) => {
    switch (key) {
      case "screened":
        return `Stage ${specBadge}: ${screenedLabel}, ${fmt(kpis.screened)}`;
      case "suspected":
        return `Stage ${specBadge}: Suspected, ${fmt(suspectedCount)}`;
      case "referred":
        return `Stage ${specBadge}: Referred, ${fmt(documentedRef)} of ${fmt(suspectedCount)}`;
      case "diagnosed":
        return `Stage ${specBadge}: Diagnosed, ${fmt(kpis.diagnosedTotal)}`;
      case "tbTx":
        return `Stage ${specBadge}: TB Treatment, ${fmt(tbTx)} of ${fmt(tbPos)}`;
      case "artTx":
        return `Stage ${specBadge}: ART Initiated, ${fmt(artTx)} of ${fmt(hivPos)}`;
    }
  };

  const trussStyle = {
    "--truss-duration": trussDuration,
    "--play-state": playState,
  } as React.CSSProperties;

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-testid="cascade-train-banner"
        data-train-state={trainState}
        data-steam-active={showSteam ? "true" : "false"}
        data-day-phase={dayPhase}
        style={{ background: phasePalette.skyGradient }}
        className={`relative w-full rounded-2xl overflow-hidden transition-[background] duration-700 print-avoid-break ${styles.stage}`}
      >
        {/* Infinite Rightward Parallax "Prisons & Other Closed Settings" Horizon Backdrop */}
        <ClosedSettingsBackdrop
          phase={dayPhase}
          isAnimating={isAnimating}
          playState={playState}
        />

        {/* Minified Level 6-Car Convoy Assembly Resting Flush (z-20) on the Grounded Rail */}
        <div className="relative z-20 overflow-x-auto lg:overflow-visible px-3 lg:px-5 pt-[44px] pb-[24px]">
          <div className="min-w-[1060px] lg:min-w-0">
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1.28fr 1fr 1fr 1fr 1fr 1fr",
                columnGap: 10,
                alignItems: "end",
              }}
            >
              {TRAIN_STAGE_SPECS.map((spec, idx) => {
                const isLead = idx === 0;
                const isSelected = selectedStage === spec.key;
                const isDimmed = Boolean(selectedStage) && !isSelected;
                const livery = STAGE_LIVERY[spec.key];
                const couplerKey = TRAIN_COUPLER_KEYS[idx];

                return (
                  <div
                    key={spec.key}
                    data-testid={`cascade-carriage-${spec.badge}`}
                    data-stage-index={spec.index}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className={`relative flex flex-col justify-end min-w-[164px] lg:min-w-0 transition-opacity duration-200 ${
                      isDimmed ? "opacity-65 hover:opacity-100" : "opacity-100"
                    }`}
                  >
                    <motion.div
                      animate={
                        trainState === "dispatching"
                          ? { y: [0, -2, 0] }
                          : { y: 0 }
                      }
                      transition={
                        trainState === "dispatching"
                          ? { type: "spring", stiffness: 360, damping: 22, delay: idx * 0.06 }
                          : { duration: 0.2 }
                      }
                      className="relative flex items-end"
                    >
                      {/* Compact Lead Locomotive Boiler + Smokestack + Steam (01 Only) */}
                      {isLead && (
                        <div
                          data-testid="locomotive-boiler"
                          aria-hidden="true"
                          className={`hidden md:block relative w-[52px] shrink-0 h-[56px] mb-[14px] rounded-l-[8px] z-10 ${styles.boilerMetal}`}
                        >
                          <span className="absolute inset-y-1 left-[18px] w-[1.5px] bg-amber-400/30" />
                          <span className="absolute inset-y-1 left-[36px] w-[1.5px] bg-amber-400/30" />

                          {/* Front Smokebox Nose */}
                          <div
                            className={`absolute -left-[6px] top-1/2 -translate-y-1/2 w-[6px] h-[68%] rounded-l-[4px] border-r-0 ${styles.boilerMetal}`}
                          />
                          <div
                            className={`absolute -left-[10px] top-1/2 -translate-y-1/2 w-[4px] h-[38%] rounded-l-[2px] border-r-0 ${styles.boilerMetal}`}
                          />

                          {/* Warm Glowing Locomotive Headlamp */}
                          {phasePalette.showHeadlamp && (
                            <>
                              <span
                                className="absolute -left-[11px] top-[10px] w-[4px] h-[7px] rounded-l-full bg-[#FEF08A] shadow-[0_0_8px_2px_rgba(254,240,138,0.7)]"
                              />
                              <span
                                className={`absolute -left-[38px] -top-[2px] w-[28px] h-[32px] ${styles.headlampBeam} opacity-65`}
                              />
                            </>
                          )}

                          {/* Compact Crimson/Gold Smokestack */}
                          <div className="absolute left-[14px] -top-[22px] w-[14px] h-[22px] flex flex-col items-center">
                            {showSteam && (
                              <div className="absolute -top-[12px] left-1/2 -translate-x-1/2 w-[18px] h-[18px] pointer-events-none">
                                {[0, 1, 2, 3].map((puffIdx) => (
                                  <span
                                    key={`steam-${puffIdx}`}
                                    style={
                                      {
                                        "--steam-duration": steamDuration,
                                        "--steam-delay": `${puffIdx * 0.45}s`,
                                        "--play-state": playState,
                                      } as React.CSSProperties
                                    }
                                    className={`absolute inset-0 ${styles.steamPuff}`}
                                  />
                                ))}
                              </div>
                            )}
                            <div className={`w-[22px] h-[7px] shrink-0 ${styles.chimneyCrown}`} />
                            <div className={`w-[12px] flex-1 ${styles.chimneyBarrel}`} />
                          </div>
                        </div>
                      )}

                      {/* Level Sculpted Carriage Body (Exact Identical Height Across All 6 Cars) */}
                      <div className="relative flex-1 min-w-0 mb-[14px] z-20">
                        {/* Curved Overhanging 3D Roof Canopy */}
                        <div
                          aria-hidden="true"
                          style={{ background: livery.roof }}
                          className="hidden md:block pointer-events-none absolute -top-[8px] -inset-x-[3px] h-[9px] rounded-t-[50%] shadow-sm"
                        />

                        {/* Metallic Coach Livery Shell */}
                        <button
                          type="button"
                          onClick={onSelectStage ? () => onSelectStage(spec.key) : undefined}
                          aria-pressed={isSelected}
                          aria-label={getAriaLabel(spec.badge, spec.key)}
                          title={spec.key === "diagnosed" ? diagTooltip : undefined}
                          style={{
                            background: livery.shell,
                            borderColor: isSelected ? "#FFFFFF" : livery.border,
                            boxShadow: isSelected
                              ? `0 0 0 2px #FFFFFF, 0 0 16px 2px ${livery.ring}`
                              : "0 6px 14px -5px rgba(0,0,0,0.65)",
                          }}
                          className={`group relative w-full text-left p-[4px] pb-[6px] rounded-b-[6px] rounded-t-[2px] border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                            onSelectStage ? "cursor-pointer hover:brightness-105" : "cursor-default"
                          }`}
                        >
                          {/* Crisp White KPI Window Bay (Fixed Level Height for Wide Landscape Proportions) */}
                          {spec.key === "diagnosed" ? (
                            <div
                              data-testid="car-04-double-deck"
                              className="relative bg-white rounded-[6px] h-[88px] xl:h-[96px] flex flex-col shadow-[inset_0_2px_4px_rgba(15,23,42,0.14)] overflow-hidden"
                            >
                              {/* Top Deck — TB Compartment (~54%) */}
                              <div className="flex-[54] bg-white px-2.5 py-1 xl:px-3 xl:py-1.5 flex flex-col justify-between min-h-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    style={{
                                      backgroundColor: spec.bandColor,
                                      color: spec.badgeTextColor,
                                    }}
                                    className="inline-flex items-center justify-center w-[17px] h-[17px] xl:w-[19px] xl:h-[19px] rounded-full text-[9px] xl:text-[10px] font-bold tabular-nums shadow-sm shrink-0"
                                  >
                                    {spec.badge}
                                  </span>
                                  <span className="text-[11px] xl:text-[11.5px] font-semibold text-[#334155] whitespace-nowrap leading-none">
                                    TB Diagnosed
                                  </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
                                  <span className="text-[17px] xl:text-[20px] font-extrabold tracking-tight tabular-nums text-[#0F172A] leading-none">
                                    {fmt(tbPos)}
                                  </span>
                                  <span className="text-[9.5px] xl:text-[10px] font-medium text-[#64748B] whitespace-nowrap tabular-nums leading-none">
                                    {fmt(tbOnly)} TB-only
                                  </span>
                                </div>
                              </div>

                              {/* Bottom Deck — HIV Compartment (~46%) */}
                              <div
                                className="flex-[46] px-2.5 py-1 xl:px-3 xl:py-1.5 flex flex-col justify-between min-h-0"
                                style={{
                                  backgroundColor: "#FDF2F8",
                                  borderTop: "1.5px solid #E11D48",
                                  borderLeft: "3.5px solid #9D174D",
                                }}
                              >
                                <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
                                  <div className="flex items-baseline gap-1.5">
                                    <span className="text-[10px] xl:text-[10.5px] font-bold text-[#9D174D] whitespace-nowrap leading-none">
                                      HIV+
                                    </span>
                                    <span className="text-[15px] xl:text-[17px] font-extrabold tabular-nums text-[#831843] leading-none">
                                      {fmt(hivPos)}
                                    </span>
                                  </div>
                                  <span className="text-[9.5px] xl:text-[10px] font-medium text-[#9D174D]/80 whitespace-nowrap tabular-nums leading-none">
                                    {fmt(hivOnly)} HIV-only
                                  </span>
                                </div>
                                <span
                                  className="inline-flex w-fit items-center rounded-full px-1.5 py-[1px] text-[9px] xl:text-[9.5px] font-semibold text-[#831843] leading-tight whitespace-nowrap tabular-nums"
                                  style={{
                                    backgroundColor: "rgba(255, 255, 255, 0.85)",
                                    border: "1px solid #F472B6",
                                  }}
                                >
                                  {hivPos > 0
                                    ? `↳ ${fmt(coInfected)} of ${fmt(hivPos)} have TB-HIV`
                                    : "↳ 0 TB-HIV co-infected"}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="relative bg-white rounded-[4px] px-2.5 py-2 xl:px-3 xl:py-2 h-[88px] xl:h-[96px] flex flex-col justify-between shadow-[inset_0_2px_4px_rgba(15,23,42,0.14)] overflow-hidden">
                              {/* Top Row: Stage Number Pill + Active Dot */}
                              <div className="flex items-center justify-between">
                                <span
                                  style={{
                                    backgroundColor: spec.bandColor,
                                    color: spec.badgeTextColor,
                                  }}
                                  className="inline-flex items-center justify-center w-[18px] h-[18px] xl:w-[20px] xl:h-[20px] rounded-full text-[9.5px] xl:text-[10px] font-bold tabular-nums shadow-sm"
                                >
                                  {spec.badge}
                                </span>
                                {isSelected && (
                                  <span
                                    aria-hidden="true"
                                    style={{ backgroundColor: spec.bandColor }}
                                    className="w-2 h-2 rounded-full ring-2 ring-slate-200"
                                  />
                                )}
                              </div>

                              {/* KPI Metric Content */}
                              <div className="min-w-0">{renderBody(spec.key)}</div>
                            </div>
                          )}

                          {/* Dark Steel Undercarriage Chassis Skirt */}
                          <span
                            aria-hidden="true"
                            className="hidden md:block pointer-events-none absolute inset-x-[2px] -bottom-[2px] h-[3px] rounded-b bg-[#0F172A] border-t border-white/15"
                          />
                        </button>
                      </div>
                    </motion.div>

                    {/* Heavy Mechanical Buffer Coupler Between Adjacent Cars */}
                    {couplerKey && (
                      <BufferCoupler
                        testId={`cascade-coupler-${couplerKey}`}
                        isDispatching={trainState === "dispatching"}
                        hoveredHighlight={hoveredIdx === idx || hoveredIdx === idx + 1}
                        delaySec={idx * 0.14}
                      />
                    )}

                    {/* Compact Undercarriage Wheel Bay — All Wheels Sit Flush (0px float) on the Front Rail */}
                    <div
                      aria-hidden="true"
                      className="hidden md:block pointer-events-none absolute inset-x-0 bottom-0 h-[14px] z-20"
                    >
                      {isLead ? (
                        <>
                          <div className="absolute left-[6px] bottom-0 z-20">
                            <span className={`absolute left-1/2 -translate-x-1/2 -bottom-[1.5px] w-[18px] h-[4px] rounded-full ${styles.wheelContactShadow}`} />
                            <SteamWheel size={20} spinning={isAnimating} wheelDuration={wheelDuration} playState={playState} />
                          </div>
                          <div className="absolute left-[32px] bottom-0 z-20">
                            <span className={`absolute left-1/2 -translate-x-1/2 -bottom-[1.5px] w-[18px] h-[4px] rounded-full ${styles.wheelContactShadow}`} />
                            <SteamWheel size={20} spinning={isAnimating} wheelDuration={wheelDuration} playState={playState} />
                          </div>
                          <div className="absolute left-[64px] bottom-0 z-20">
                            <span className={`absolute left-1/2 -translate-x-1/2 -bottom-[1.5px] w-[24px] h-[5px] rounded-full ${styles.wheelContactShadow}`} />
                            <SteamWheel size={28} spinning={isAnimating} wheelDuration={wheelDuration} playState={playState} />
                          </div>
                          <div className="absolute right-[18px] bottom-0 z-20">
                            <span className={`absolute left-1/2 -translate-x-1/2 -bottom-[1.5px] w-[18px] h-[4px] rounded-full ${styles.wheelContactShadow}`} />
                            <SteamWheel size={20} spinning={isAnimating} wheelDuration={wheelDuration} playState={playState} />
                          </div>
                          <LocomotiveConnectingRods
                            spinning={isAnimating}
                            wheelDuration={wheelDuration}
                            playState={playState}
                          />
                        </>
                      ) : (
                        <>
                          <div className="absolute left-[18%] bottom-0 z-20">
                            <span className={`absolute left-1/2 -translate-x-1/2 -bottom-[1.5px] w-[18px] h-[4px] rounded-full ${styles.wheelContactShadow}`} />
                            <SteamWheel size={20} spinning={isAnimating} wheelDuration={wheelDuration} playState={playState} />
                          </div>
                          <div className="absolute right-[18%] bottom-0 z-20">
                            <span className={`absolute left-1/2 -translate-x-1/2 -bottom-[1.5px] w-[18px] h-[4px] rounded-full ${styles.wheelContactShadow}`} />
                            <SteamWheel size={20} spinning={isAnimating} wheelDuration={wheelDuration} playState={playState} />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3-Layer Real Grounded Railway Track (Ballast + Timber Sleepers + Twin Steel Rails) */}
        <div
          data-testid="grounded-railway-track"
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[34px] overflow-hidden z-10 ${styles.groundedTrack}`}
        >
          <svg
            width="100%"
            height="34"
            className={`absolute top-0 left-0 w-[calc(100%+48px)] h-[34px] ${
              isAnimating ? styles.trackScrolling : ""
            }`}
            style={trussStyle}
          >
            <defs>
              <pattern
                id="hhxr-ballast-pattern"
                width="48"
                height="24"
                patternUnits="userSpaceOnUse"
              >
                <rect x="2" y="10" width="4.5" height="3" rx="1" fill="#475569" opacity="0.72" />
                <rect x="11" y="15" width="5.5" height="3.2" rx="1" fill="#64748B" opacity="0.6" />
                <rect x="20" y="12" width="3.5" height="2.4" rx="0.6" fill="#0B1120" opacity="0.75" />
                <rect x="28" y="17" width="5.5" height="3" rx="1" fill="#475569" opacity="0.68" />
                <rect x="37" y="12" width="4.5" height="2.8" rx="1" fill="#64748B" opacity="0.55" />
                <rect x="6" y="19" width="4.5" height="2.8" rx="1" fill="#0B1120" opacity="0.7" />
                <rect x="17" y="19" width="4" height="2.5" rx="0.6" fill="#475569" opacity="0.65" />
                <rect x="42" y="18" width="4.5" height="3" rx="1" fill="#64748B" opacity="0.58" />
              </pattern>

              <pattern
                id="hhxr-sleeper-pattern"
                width="24"
                height="24"
                patternUnits="userSpaceOnUse"
              >
                <polygon points="4,18 17,18 20,21 1,21" fill="#1B100D" />
                <polygon points="5,13 16,13 19,18 2,18" fill="#3E2723" />
                <polygon points="6,5 15,5 17,13 4,13" fill="#6D4C41" />
                <rect x="7" y="8.5" width="7" height="2.2" fill="#94A3B8" />
                <circle cx="8.5" cy="9.6" r="0.7" fill="#F1F5F9" />
                <circle cx="12.5" cy="9.6" r="0.7" fill="#F1F5F9" />
              </pattern>
            </defs>

            <rect x="0" y="0" width="100%" height="34" fill="url(#hhxr-ballast-pattern)" />
            <rect x="0" y="5" width="100%" height="24" fill="url(#hhxr-sleeper-pattern)" />
          </svg>

          {/* Subtle Rear Steel Rail */}
          <div className={`absolute inset-x-0 bottom-[24px] h-[2px] opacity-60 ${styles.rearRail}`} />

          {/* Primary Load-Bearing Front Brushed-Steel Rail (top surface at bottom: 24px -> 0px wheel float) */}
          <div className={`absolute inset-x-0 bottom-[18px] h-[6px] ${styles.frontRail}`} />
        </div>
      </div>
    </MotionConfig>
  );
}
