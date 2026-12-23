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
  referred: {
    roof: "linear-gradient(180deg, #FBBF24 0%, #D97706 50%, #92400E 100%)",
    shell: "linear-gradient(180deg, #D97706 0%, #92400E 100%)",
    border: "rgba(251, 191, 36, 0.45)",
    ring: "#FBBF24",
  },
  diagnosed: {
    roof: "linear-gradient(180deg, #F87171 0%, #DC2626 50%, #7F1D1D 100%)",
    shell: "linear-gradient(180deg, #DC2626 0%, #7F1D1D 100%)",
    border: "rgba(248, 113, 113, 0.45)",
    ring: "#F87171",
  },
  tbTx: {
    roof: "linear-gradient(180deg, #38BDF8 0%, #0EA5E9 50%, #075985 100%)",
    shell: "linear-gradient(180deg, #0EA5E9 0%, #075985 100%)",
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

function formatPct(num: number, den: number): string | null {
  if (den <= 0) return null;
  const val = Math.min(100, Math.round((num / den) * 100));
  return `${val}%`;
}

function SteamWheel({
  size = 28,
  spinning,
  wheelDuration,
  playState,
}: {
  size?: 28 | 38;
  spinning: boolean;
  wheelDuration: string;
  playState: "running" | "paused";
}) {
  const rimWidth = size === 38 ? 4.5 : 3.2;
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
      className={`pointer-events-none block shrink-0 drop-shadow-[0_2px_2px_rgba(0,0,0,0.65)] ${
        spinning ? styles.wheelSpin : ""
      }`}
    >
      {/* Golden-amber wheel body + heavy dark-steel tire */}
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="#F59E0B"
        stroke="#1C1917"
        strokeWidth={rimWidth}
      />
      {/* Metallic inner rim highlight */}
      <circle
        cx={center}
        cy={center}
        r={radius - rimWidth / 2 - 0.6}
        fill="none"
        stroke="#FDE68A"
        strokeWidth="0.8"
        opacity="0.7"
      />
      {/* Rotating dark steel spokes */}
      <line
        x1={center}
        y1={rimWidth}
        x2={center}
        y2={size - rimWidth}
        stroke="#451A03"
        strokeWidth={size === 38 ? "2.4" : "1.9"}
        opacity="0.6"
      />
      <line
        x1={rimWidth}
        y1={center}
        x2={size - rimWidth}
        y2={center}
        stroke="#451A03"
        strokeWidth={size === 38 ? "2.4" : "1.9"}
        opacity="0.6"
      />
      <line
        x1={size * 0.22}
        y1={size * 0.22}
        x2={size * 0.78}
        y2={size * 0.78}
        stroke="#451A03"
        strokeWidth={size === 38 ? "1.8" : "1.4"}
        opacity="0.45"
      />
      <line
        x1={size * 0.78}
        y1={size * 0.22}
        x2={size * 0.22}
        y2={size * 0.78}
        stroke="#451A03"
        strokeWidth={size === 38 ? "1.8" : "1.4"}
        opacity="0.45"
      />
      {/* Inner brass hub */}
      <circle
        cx={center}
        cy={center}
        r={size * 0.21}
        fill="#B45309"
        stroke="#78350F"
        strokeWidth="1.2"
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
      width="136"
      height="42"
      viewBox="0 0 136 42"
      fill="none"
      className="pointer-events-none absolute left-0 bottom-0 z-30 overflow-visible"
    >
      <g style={rodStyle} className={spinning ? styles.crankOrbit : ""}>
        {/* Primary horizontal bar: Wheel 1 (22, 28) -> Wheel 2 (58, 28) */}
        <line
          x1="22"
          y1="28"
          x2="58"
          y2="28"
          stroke="#F8FAFC"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        {/* Secondary angled drive bar: Wheel 2 (58, 28) -> Rear 38px Master Wheel (108, 23) */}
        <line
          x1="58"
          y1="28"
          x2="108"
          y2="23"
          stroke="#F8FAFC"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        {/* Bolted dark-steel crankpins */}
        <circle cx="22" cy="28" r="3.6" fill="#27272A" stroke="#FFFFFF" strokeWidth="1.2" />
        <circle cx="58" cy="28" r="4.6" fill="#27272A" stroke="#FFFFFF" strokeWidth="1.4" />
        <circle cx="108" cy="23" r="4" fill="#27272A" stroke="#FFFFFF" strokeWidth="1.3" />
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
      className="hidden md:flex pointer-events-none absolute -right-[18px] bottom-[26px] w-[18px] h-[12px] items-center justify-between z-20"
    >
      {/* Left chamfered steel buffer */}
      <div className="w-[5px] h-[10px] bg-gradient-to-r from-[#0F172A] to-[#475569] border-y border-r border-white/30 rounded-r-[1px]" />
      {/* Central steel drawbar */}
      <div
        className={`flex-1 h-[4px] border-y border-white/25 transition-colors ${
          hoveredHighlight ? "bg-amber-300" : "bg-[#111827]"
        }`}
      />
      {/* Right chamfered steel buffer */}
      <div className="w-[5px] h-[10px] bg-gradient-to-l from-[#0F172A] to-[#475569] border-y border-l border-white/30 rounded-l-[1px]" />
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
  const chugDuration = trainState === "dispatching" ? "0.28s" : "0.52s";
  const steamDuration = trainState === "dispatching" ? "1.05s" : "1.8s";
  const playState: "running" | "paused" = isAnimating ? "running" : "paused";

  const showMonthRef = subMode === "day_vs_month" && Boolean(monthKpis);

  const suspectedCount = kpis.referred;
  const documentedRef = kpis.documented;
  const pendingRef = Math.max(0, suspectedCount - documentedRef);
  const suspectedPct = formatPct(suspectedCount, kpis.screened);

  const tbPos = kpis.diagnosedTb;
  const hivPos = kpis.diagnosedHiv;
  const coInfected = computeCoInfected(kpis.diagnosedTotal, tbPos, hivPos);
  const tbTx = kpis.tbTreatmentInitiated;
  const artTx = kpis.artInitiated;
  const tbPct = formatPct(tbTx, tbPos);
  const artPct = formatPct(artTx, hivPos);

  const node1Sub =
    screenedSubtext ||
    (showMonthRef && monthKpis
      ? `Month: ${fmt(monthKpis.screened)} Screened`
      : `${fmt(kpis.readyInDrive)} Records Ready`);

  const diagTooltip =
    coInfected > 0
      ? `${fmt(kpis.diagnosedTotal)} unique diagnosed clients (${fmt(tbPos)} TB+, ${fmt(hivPos)} HIV+, ${fmt(coInfected)} co-infected)`
      : `${fmt(kpis.diagnosedTotal)} unique diagnosed clients (${fmt(tbPos)} TB+, ${fmt(hivPos)} HIV+)`;

  const renderBody = (key: TrainStageKey) => {
    switch (key) {
      case "screened":
        return (
          <>
            <div className="text-[12.5px] font-semibold text-slate-600 leading-tight truncate">
              {screenedLabel}
            </div>
            <div className="text-[28px] font-bold text-[#0F172A] tabular-nums leading-none my-1">
              {fmt(kpis.screened)}
            </div>
            <div className="text-[11.5px] font-medium text-slate-500 tabular-nums truncate">
              {node1Sub}
            </div>
          </>
        );
      case "referred":
        return (
          <>
            <div className="text-[12.5px] font-semibold text-slate-600 leading-tight">
              Suspected
            </div>
            <div className="flex items-baseline gap-2 my-1">
              <span className="text-[28px] font-bold text-[#0F172A] tabular-nums leading-none">
                {fmt(suspectedCount)}
              </span>
              {suspectedPct ? (
                <span className="text-[14px] font-bold text-[#B45309] tabular-nums">
                  {suspectedPct}
                </span>
              ) : (
                <span className="text-[13px] font-semibold text-[#64748B]">N/A</span>
              )}
            </div>
            <div className="text-[11.5px] font-medium text-slate-500 tabular-nums truncate">
              {suspectedCount === 0
                ? "No Suspected Cases"
                : `${fmt(documentedRef)} Referred • ${fmt(pendingRef)} Pending`}
            </div>
          </>
        );
      case "diagnosed":
        return (
          <>
            <div className="text-[12.5px] font-semibold text-slate-600 leading-tight">
              Diagnosed
            </div>
            <div className="text-[28px] font-bold text-[#0F172A] tabular-nums leading-none my-1">
              {fmt(kpis.diagnosedTotal)}
            </div>
            <div
              title={diagTooltip}
              className="text-[11.5px] font-medium text-slate-500 tabular-nums truncate"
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
            <div className="text-[12.5px] font-semibold text-slate-600 leading-tight">
              TB Treatment
            </div>
            <div className="flex items-baseline gap-1.5 my-1 flex-wrap">
              <span className="text-[28px] font-bold text-[#0F172A] tabular-nums leading-none">
                {fmt(tbTx)}
              </span>
              <span className="text-[15px] font-medium text-slate-400 tabular-nums">
                / {fmt(tbPos)}
              </span>
              {tbPct ? (
                <span className="text-[14px] font-bold text-[#0284C7] tabular-nums ml-0.5">
                  {tbPct}
                </span>
              ) : (
                <span className="text-[13px] font-semibold text-[#64748B] ml-0.5">
                  N/A
                </span>
              )}
            </div>
            <div className="text-[11.5px] font-medium text-slate-500 tabular-nums truncate">
              {tbPos === 0 ? "No TB+ Cases" : `${fmt(kpis.tbPending)} Pending Initiation`}
            </div>
          </>
        );
      case "artTx":
        return (
          <>
            <div className="text-[12.5px] font-semibold text-slate-600 leading-tight">
              ART Initiated
            </div>
            <div className="flex items-baseline gap-1.5 my-1 flex-wrap">
              <span className="text-[28px] font-bold text-[#0F172A] tabular-nums leading-none">
                {fmt(artTx)}
              </span>
              <span className="text-[15px] font-medium text-slate-400 tabular-nums">
                / {fmt(hivPos)}
              </span>
              {artPct ? (
                <span className="text-[14px] font-bold text-[#15803D] tabular-nums ml-0.5">
                  {artPct}
                </span>
              ) : (
                <span className="text-[13px] font-semibold text-[#64748B] ml-0.5">
                  N/A
                </span>
              )}
            </div>
            <div className="text-[11.5px] font-medium text-slate-500 tabular-nums truncate">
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
      case "referred":
        return `Stage ${specBadge}: Suspected, ${fmt(suspectedCount)}`;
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

        {/* Train Convoy Assembly Resting Directly on Top of the Viaduct */}
        <div className="relative z-10 overflow-x-auto lg:overflow-visible px-4 lg:px-7 pt-[40px] pb-[16px]">
          <div className="md:min-w-[1040px] lg:min-w-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[1.34fr_1fr_1fr_1fr_1fr] gap-4 md:gap-[18px] items-end">
              {TRAIN_STAGE_SPECS.map((spec, idx) => {
                const isLead = idx === 0;
                const isSelected = selectedStage === spec.key;
                const isDimmed = Boolean(selectedStage) && !isSelected;
                const livery = STAGE_LIVERY[spec.key];
                const couplerKey = TRAIN_COUPLER_KEYS[idx];

                const chugStyle = {
                  "--chug-duration": chugDuration,
                  "--chug-delay": `${idx * 0.09}s`,
                  "--play-state": playState,
                } as React.CSSProperties;

                const roofStyle = {
                  background: livery.roof,
                  "--chug-duration": chugDuration,
                  "--roof-delay": `${idx * 0.09 + 0.08}s`,
                  "--play-state": playState,
                } as React.CSSProperties;

                return (
                  <div
                    key={spec.key}
                    data-testid={`cascade-carriage-${spec.badge}`}
                    data-stage-index={spec.index}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className={`relative flex flex-col justify-end transition-opacity duration-200 ${
                      isDimmed ? "opacity-65 hover:opacity-100" : "opacity-100"
                    }`}
                  >
                    <motion.div
                      animate={
                        trainState === "dispatching"
                          ? { y: [0, -3, 0], x: [0, -2, 0] }
                          : { y: 0, x: 0 }
                      }
                      transition={
                        trainState === "dispatching"
                          ? {
                              type: "spring",
                              stiffness: 360,
                              damping: 22,
                              delay: idx * 0.075,
                            }
                          : { duration: 0.2 }
                      }
                      className="relative flex items-end"
                    >
                      {/* Lead Locomotive Front Boiler Nose + Smokestack + Steam (01 Only, md+) */}
                      {isLead && (
                        <div
                          data-testid="locomotive-boiler"
                          aria-hidden="true"
                          style={chugStyle}
                          className={`hidden md:block relative w-[74px] shrink-0 h-[76px] mb-[20px] rounded-l-[10px] z-10 ${styles.boilerMetal} ${
                            isAnimating ? styles.carriageChug : ""
                          }`}
                        >
                          {/* Subtle Brass Boiler Bands */}
                          <span className="absolute inset-y-1 left-[26px] w-[2px] bg-amber-400/30" />
                          <span className="absolute inset-y-1 left-[52px] w-[2px] bg-amber-400/30" />

                          {/* Stepped Two-Tier Front Smokebox Nose */}
                          <div
                            className={`absolute -left-[9px] top-1/2 -translate-y-1/2 w-[9px] h-[68%] rounded-l-[5px] border-r-0 ${styles.boilerMetal}`}
                          />
                          <div
                            className={`absolute -left-[14px] top-1/2 -translate-y-1/2 w-[6px] h-[38%] rounded-l-[3px] border-r-0 ${styles.boilerMetal}`}
                          />

                          {/* Warm Glowing Locomotive Headlamp + Left Beam (Morning / Evening / Night) */}
                          {phasePalette.showHeadlamp && (
                            <>
                              <span
                                className={`absolute -left-[15px] top-[14px] w-[5px] h-[9px] rounded-l-full bg-[#FEF08A] ${
                                  trainState === "dispatching"
                                    ? "shadow-[0_0_16px_4px_rgba(254,240,138,0.95)]"
                                    : "shadow-[0_0_10px_2px_rgba(254,240,138,0.7)]"
                                }`}
                              />
                              <span
                                className={`absolute -left-[52px] -top-[4px] w-[38px] h-[44px] ${styles.headlampBeam} ${
                                  trainState === "dispatching" ? "opacity-100" : "opacity-65"
                                }`}
                              />
                            </>
                          )}

                          {/* Tall Flared Crimson/Gold Smokestack */}
                          <div className="absolute left-[22px] -top-[30px] w-[18px] h-[30px] flex flex-col items-center">
                            {/* Billowing Multi-Puff Steam Plume */}
                            {showSteam && (
                              <div className="absolute -top-[16px] left-1/2 -translate-x-1/2 w-[24px] h-[24px] pointer-events-none">
                                {[0, 1, 2, 3].map((puffIdx) => (
                                  <span
                                    key={`steam-${puffIdx}`}
                                    style={
                                      {
                                        "--steam-duration": steamDuration,
                                        "--steam-delay": `${puffIdx * (trainState === "dispatching" ? 0.26 : 0.45)}s`,
                                        "--play-state": playState,
                                      } as React.CSSProperties
                                    }
                                    className={`absolute inset-0 ${styles.steamPuff}`}
                                  />
                                ))}
                              </div>
                            )}
                            {/* Flared Amber Chimney Crown */}
                            <div
                              style={chugStyle}
                              className={`w-[30px] h-[10px] -mt-[1px] shrink-0 ${styles.chimneyCrown} ${
                                isAnimating ? styles.chimneyBob : ""
                              }`}
                            />
                            {/* Tapered Crimson Stack Barrel */}
                            <div className={`w-[17px] flex-1 ${styles.chimneyBarrel}`} />
                          </div>
                        </div>
                      )}

                      {/* Sculpted Carriage Body (Roof Canopy + Metallic Shell + Bright White KPI Window) */}
                      <div
                        style={chugStyle}
                        className={`relative flex-1 min-w-0 mb-0 md:mb-[20px] z-20 ${
                          isAnimating ? styles.carriageChug : ""
                        }`}
                      >
                        {/* Curved Overhanging 3D Roof Canopy */}
                        <div
                          aria-hidden="true"
                          style={roofStyle}
                          className={`hidden md:block pointer-events-none absolute -top-[11px] -inset-x-[4px] h-[12px] shadow-md ${styles.roofCanopy}`}
                        />

                        {/* Metallic Coach Livery Shell */}
                        <button
                          type="button"
                          onClick={onSelectStage ? () => onSelectStage(spec.key) : undefined}
                          aria-pressed={isSelected}
                          aria-label={getAriaLabel(spec.badge, spec.key)}
                          style={{
                            background: livery.shell,
                            borderColor: isSelected ? "#FFFFFF" : livery.border,
                            boxShadow: isSelected
                              ? `0 0 0 2px #FFFFFF, 0 0 20px 2px ${livery.ring}`
                              : "0 8px 18px -6px rgba(0,0,0,0.65)",
                          }}
                          className={`group relative w-full text-left p-[5px] pb-[7px] rounded-b-[7px] rounded-t-[4px] md:rounded-t-[2px] border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                            onSelectStage ? "cursor-pointer hover:brightness-105" : "cursor-default"
                          }`}
                        >
                          {/* Illuminated Crisp White KPI Window Bay */}
                          <div className="relative bg-white rounded-[5px] px-3 py-2.5 min-h-[112px] flex flex-col justify-between shadow-[inset_0_2px_5px_rgba(15,23,42,0.14)]">
                            {/* Top Row: Stage Number Pill + Active Filter Dot */}
                            <div className="flex items-center justify-between mb-1">
                              <span
                                style={{
                                  backgroundColor: spec.bandColor,
                                  color: spec.badgeTextColor,
                                }}
                                className="inline-flex items-center justify-center w-[22px] h-[22px] rounded-full text-[10.5px] font-bold tabular-nums shadow-sm"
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
                            <div>{renderBody(spec.key)}</div>
                          </div>

                          {/* Dark Steel Undercarriage Chassis Skirt */}
                          <span
                            aria-hidden="true"
                            className="hidden md:block pointer-events-none absolute inset-x-[2px] -bottom-[2px] h-[4px] rounded-b bg-[#0F172A] border-t border-white/15"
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

                    {/* Undercarriage Wheel Bay — All Wheels Sit Flush (bottom: 0) on the White Bridge Rail */}
                    <div
                      aria-hidden="true"
                      className="hidden md:block pointer-events-none absolute inset-x-0 bottom-0 h-[20px] z-20"
                    >
                      {isLead ? (
                        <>
                          {/* Boiler Front Drive Wheel 1 (28px, center x=22) */}
                          <div className="absolute left-[8px] bottom-0 z-20">
                            <SteamWheel
                              size={28}
                              spinning={isAnimating}
                              wheelDuration={wheelDuration}
                              playState={playState}
                            />
                          </div>
                          {/* Boiler Mid Drive Wheel 2 (28px, center x=58) */}
                          <div className="absolute left-[44px] bottom-0 z-20">
                            <SteamWheel
                              size={28}
                              spinning={isAnimating}
                              wheelDuration={wheelDuration}
                              playState={playState}
                            />
                          </div>
                          {/* Cab Master Oversized Drive Wheel 3 (38px, center x=108) */}
                          <div className="absolute left-[89px] bottom-0 z-20">
                            <SteamWheel
                              size={38}
                              spinning={isAnimating}
                              wheelDuration={wheelDuration}
                              playState={playState}
                            />
                          </div>
                          {/* Cab Rear Support Wheel (28px) */}
                          <div className="absolute right-[24px] bottom-0 z-20">
                            <SteamWheel
                              size={28}
                              spinning={isAnimating}
                              wheelDuration={wheelDuration}
                              playState={playState}
                            />
                          </div>
                          {/* Articulated White Connecting Rods Bolted to Wheels 1-2-3 */}
                          <LocomotiveConnectingRods
                            spinning={isAnimating}
                            wheelDuration={wheelDuration}
                            playState={playState}
                          />
                        </>
                      ) : (
                        <>
                          {/* Coach Dual Bogie Wheels (28px each) */}
                          <div className="absolute left-[18%] bottom-0 z-20">
                            <SteamWheel
                              size={28}
                              spinning={isAnimating}
                              wheelDuration={wheelDuration}
                              playState={playState}
                            />
                          </div>
                          <div className="absolute right-[18%] bottom-0 z-20">
                            <SteamWheel
                              size={28}
                              spinning={isAnimating}
                              wheelDuration={wheelDuration}
                              playState={playState}
                            />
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

        {/* Full-Width Steel X-Truss Viaduct Bridge (16px Tall, Top Rail Touches Wheel Bottoms) */}
        <div
          data-testid="viaduct-bridge"
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-[16px] overflow-hidden z-20 ${styles.viaductBridge}`}
        >
          <div
            style={trussStyle}
            className={`absolute inset-y-0 left-0 -right-[12px] ${styles.trussLattice} ${
              isAnimating ? styles.trussMoving : ""
            }`}
          />
        </div>
      </div>
    </MotionConfig>
  );
}
