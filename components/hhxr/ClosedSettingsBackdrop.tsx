"use client";

import React from "react";
import { IST_PHASE_PALETTES, type IstDayPhase, type IstPhasePalette } from "./istDayPhase";
import styles from "./CascadeKpiStrip.module.css";

interface ClosedSettingsBackdropProps {
  phase: IstDayPhase;
  isAnimating: boolean;
  playState: "running" | "paused";
}

const BARRACK_WINDOWS = [326, 352, 378, 404, 430, 456] as const;
const SHELTER_WINDOWS = [866, 890, 914] as const;
const REHAB_WINDOWS = [966, 994, 1022, 1050] as const;
const CLINIC_WINDOWS = [1106, 1168] as const;
// Evenly divides 1320px (step = 220px) for zero-seam infinite tiling
const WALL_LAMPS = [110, 330, 550, 770, 990, 1210] as const;
// Evenly divides 1320px (66 pickets * 20px = 1320px)
const PICKET_COUNT = 66;

function FarSkylineTile({ palette }: { palette: IstPhasePalette }) {
  return (
    <svg
      viewBox="0 0 1320 180"
      preserveAspectRatio="none"
      fill="none"
      className="block w-1/2 h-full shrink-0"
    >
      {/* Seamless start/end height y=124 at x=0 and x=1320 */}
      <path
        d="M0 124 H175 V96 H335 V112 H520 V102 H670 V118 H845 V94 H1035 V110 H1210 V124 H1320 V180 H0 Z"
        fill={palette.farSkylineFill}
        opacity="0.72"
      />
      {palette.showClouds && (
        <g opacity={palette.phase === "day" ? 0.36 : 0.22}>
          <ellipse cx="220" cy="40" rx="68" ry="11" fill="#FFFFFF" />
          <ellipse cx="262" cy="36" rx="44" ry="9" fill="#FFFFFF" />
          <ellipse cx="740" cy="34" rx="82" ry="12" fill="#FFFFFF" />
          <ellipse cx="794" cy="38" rx="48" ry="8" fill="#FFFFFF" />
          <ellipse cx="1140" cy="46" rx="58" ry="9" fill="#FFFFFF" />
        </g>
      )}
    </svg>
  );
}

function MidgroundCampusTile({
  palette,
  tileSuffix,
}: {
  palette: IstPhasePalette;
  tileSuffix: "a" | "b";
}) {
  const bldgGradId = `ocsBldg-${tileSuffix}`;
  const wallGradId = `ocsWall-${tileSuffix}`;

  return (
    <svg
      viewBox="0 0 1320 180"
      preserveAspectRatio="none"
      fill="none"
      className="block w-1/2 h-full shrink-0"
    >
      <defs>
        <linearGradient id={bldgGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.buildingTop} />
          <stop offset="100%" stopColor={palette.buildingBottom} />
        </linearGradient>
        <linearGradient id={wallGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.wallTop} />
          <stop offset="100%" stopColor={palette.wallBottom} />
        </linearGradient>
      </defs>

      {/* LEFT SECTOR: Correctional Facility — Corner Post, Arched Gatehouse & Barracks */}
      <g>
        <path
          d="M118 136 L123 64 H151 L156 136 Z"
          fill={`url(#${bldgGradId})`}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        <rect
          x="117"
          y="48"
          width="40"
          height="16"
          rx="1"
          fill={palette.buildingTop}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        <polygon
          points="111,48 137,34 163,48"
          fill={palette.buildingBottom}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        <rect
          x="123"
          y="53"
          width="7"
          height="7"
          rx="1"
          fill={palette.windowFill}
          opacity={palette.windowOpacityHigh}
        />
        <rect
          x="133.5"
          y="53"
          width="7"
          height="7"
          rx="1"
          fill={palette.windowFill}
          opacity={Math.min(1, palette.windowOpacityHigh + 0.14)}
        />
        <rect
          x="144"
          y="53"
          width="7"
          height="7"
          rx="1"
          fill={palette.windowFill}
          opacity={palette.windowOpacityHigh}
        />

        {/* Arched Institutional Main Gatehouse */}
        <path
          d="M196 180 V72 H214 V60 H284 V72 H302 V180 Z"
          fill={`url(#${bldgGradId})`}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        <rect x="210" y="56" width="78" height="5" fill={palette.buildingStroke} />
        <path
          d="M228 180 V122 A21 21 0 0 1 270 122 V180 Z"
          fill={palette.wallBottom}
          stroke={palette.wallCoping}
          strokeWidth="1.2"
        />
        <line x1="238" y1="106" x2="238" y2="180" stroke={palette.buildingStroke} strokeWidth="1.2" />
        <line x1="249" y1="101" x2="249" y2="180" stroke={palette.buildingStroke} strokeWidth="1.2" />
        <line x1="260" y1="106" x2="260" y2="180" stroke={palette.buildingStroke} strokeWidth="1.2" />
        <rect
          x="226"
          y="74"
          width="12"
          height="9"
          rx="1"
          fill={palette.windowFill}
          opacity={palette.windowOpacityLow}
        />
        <rect
          x="243"
          y="74"
          width="12"
          height="9"
          rx="1"
          fill={palette.windowFill}
          opacity={palette.windowOpacityHigh}
        />
        <rect
          x="260"
          y="74"
          width="12"
          height="9"
          rx="1"
          fill={palette.windowFill}
          opacity={palette.windowOpacityLow}
        />

        {/* Correctional Barracks Wing */}
        <rect
          x="312"
          y="88"
          width="166"
          height="92"
          fill={`url(#${bldgGradId})`}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        <rect x="308" y="84" width="174" height="5" fill={palette.buildingStroke} />
        {BARRACK_WINDOWS.map((wx, idx) => (
          <g key={`barrack-win-${tileSuffix}-${idx}`}>
            <rect
              x={wx}
              y="98"
              width="14"
              height="11"
              rx="1"
              fill={palette.windowFill}
              opacity={idx % 2 === 0 ? palette.windowOpacityHigh : palette.windowOpacityLow}
            />
            <line
              x1={wx + 7}
              y1="98"
              x2={wx + 7}
              y2="109"
              stroke={palette.buildingBottom}
              strokeWidth="1"
            />
          </g>
        ))}
      </g>

      {/* RIGHT SECTOR: Other Closed Settings (Shelter / Observation / Rehab) & Outreach Clinic */}
      <g>
        <path
          d="M846 180 V84 L896 62 L946 84 V180 Z"
          fill={`url(#${bldgGradId})`}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        {SHELTER_WINDOWS.map((wx, idx) => (
          <rect
            key={`shelter-win-${tileSuffix}-${idx}`}
            x={wx}
            y="94"
            width="12"
            height="14"
            rx="1.5"
            fill={palette.windowFill}
            opacity={palette.windowOpacityHigh}
          />
        ))}

        <rect
          x="946"
          y="92"
          width="130"
          height="88"
          fill={`url(#${bldgGradId})`}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        <rect x="942" y="88" width="138" height="5" fill={palette.buildingStroke} />
        {REHAB_WINDOWS.map((wx, idx) => (
          <rect
            key={`rehab-win-${tileSuffix}-${idx}`}
            x={wx}
            y="102"
            width="14"
            height="13"
            rx="1.5"
            fill={palette.windowFill}
            opacity={idx % 2 === 1 ? palette.windowOpacityHigh : palette.windowOpacityLow}
          />
        ))}

        {/* Outreach Health Screening Unit */}
        <rect
          x="1090"
          y="88"
          width="124"
          height="92"
          fill={`url(#${bldgGradId})`}
          stroke={palette.buildingStroke}
          strokeWidth="1"
        />
        <rect x="1086" y="84" width="132" height="5" fill="#16A34A" opacity="0.72" />
        <rect
          x="1137"
          y="62"
          width="30"
          height="22"
          rx="3"
          fill="#0F1F33"
          stroke="#34D399"
          strokeWidth="1"
        />
        <rect x="1149.5" y="66" width="5" height="14" rx="1" fill="#4ADE80" />
        <rect x="1145" y="70.5" width="14" height="5" rx="1" fill="#4ADE80" />
        {CLINIC_WINDOWS.map((wx, idx) => (
          <rect
            key={`clinic-win-${tileSuffix}-${idx}`}
            x={wx}
            y="102"
            width="26"
            height="13"
            rx="1.5"
            fill={palette.clinicWindowFill}
            opacity={palette.windowOpacityHigh}
          />
        ))}
      </g>

      {/* FOREGROUND CONTINUOUS PERIMETER COMPOUND WALL & ARCHITECTURAL PICKETS */}
      <g>
        <line
          x1="0"
          y1="124"
          x2="1320"
          y2="124"
          stroke={palette.picketStroke}
          strokeWidth="1"
          opacity="0.65"
        />
        {Array.from({ length: PICKET_COUNT }).map((_, idx) => {
          const x = idx * 20 + 10;
          return (
            <line
              key={`picket-${tileSuffix}-${idx}`}
              x1={x}
              y1="124"
              x2={x}
              y2="136"
              stroke={palette.picketStroke}
              strokeWidth="1"
              opacity="0.55"
            />
          );
        })}

        <rect x="0" y="136" width="1320" height="44" fill={`url(#${wallGradId})`} />
        <line x1="0" y1="136" x2="1320" y2="136" stroke={palette.wallCoping} strokeWidth="1.5" />

        {WALL_LAMPS.map((lx, idx) => (
          <g key={`wall-lamp-${tileSuffix}-${idx}`}>
            <rect x={lx - 2} y="126" width="4" height="10" fill={palette.buildingStroke} />
            <circle
              cx={lx}
              cy="125"
              r="2.8"
              fill={palette.lampsLit ? "#FEF08A" : "#94A3B8"}
              opacity={palette.lampsLit ? palette.lampOpacity : 0.65}
            />
            {palette.lampsLit && (
              <circle
                cx={lx}
                cy="125"
                r="9.5"
                fill="#FEF08A"
                opacity={palette.lampOpacity * 0.16}
              />
            )}
          </g>
        ))}
      </g>
    </svg>
  );
}

export function ClosedSettingsBackdrop({
  phase,
  isAnimating,
  playState,
}: ClosedSettingsBackdropProps) {
  const palette = IST_PHASE_PALETTES[phase];
  const trackStyle = {
    "--play-state": playState,
  } as React.CSSProperties;

  return (
    <div
      data-testid="closed-settings-backdrop"
      data-day-phase={phase}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Dynamic IST Horizon Glow */}
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{ background: palette.horizonGlow }}
      />

      {/* Subtle Starfield for Evening & Night */}
      {palette.showStars && (
        <div
          className={`absolute inset-x-0 top-0 h-[58%] ${styles.nightStars} ${
            phase === "evening" ? "opacity-40" : "opacity-80"
          }`}
        />
      )}

      {/* Subtle Celestial Anchor (Sunrise / Midday Sun / Sunset / Night Moon) */}
      {palette.celestialType === "sunrise" && (
        <div className="hidden md:block absolute left-[18%] bottom-[44px] w-[86px] h-[86px] rounded-full bg-amber-200/70 shadow-[0_0_48px_14px_rgba(251,191,36,0.45)]" />
      )}
      {palette.celestialType === "sun" && (
        <div className="hidden md:block absolute left-[24%] top-[16px] w-[54px] h-[54px] rounded-full bg-amber-100/90 shadow-[0_0_38px_12px_rgba(254,243,199,0.55)]" />
      )}
      {palette.celestialType === "sunset" && (
        <div className="hidden md:block absolute right-[20%] bottom-[42px] w-[84px] h-[84px] rounded-full bg-amber-300/75 shadow-[0_0_52px_14px_rgba(249,115,22,0.45)]" />
      )}
      {palette.celestialType === "moon" && (
        <div className="hidden md:block absolute left-[14%] top-[14px] w-[42px] h-[42px] rounded-full bg-amber-100/80 shadow-[0_0_28px_6px_rgba(254,249,195,0.3)]" />
      )}

      {/* Infinite Rightward-Scrolling Two-Layer Parallax Horizon (Bounded Above 16px Viaduct) */}
      <div className="hidden md:block absolute inset-x-0 top-0 bottom-[16px] overflow-hidden">
        {/* Layer 1: Far Skyline + Clouds (Slowest Parallax Rightward) */}
        <div
          data-testid="parallax-far"
          style={trackStyle}
          className={`absolute inset-0 flex w-[200%] h-full ${styles.parallaxTrack} ${
            isAnimating ? styles.parallaxFarMoving : ""
          }`}
        >
          <FarSkylineTile palette={palette} />
          <FarSkylineTile palette={palette} />
        </div>

        {/* Layer 2: Midground Prisons & OCS Campus + Perimeter Wall (Medium Parallax Rightward) */}
        <div
          data-testid="parallax-mid"
          style={trackStyle}
          className={`absolute inset-0 flex w-[200%] h-full ${styles.parallaxTrack} ${
            isAnimating ? styles.parallaxMidMoving : ""
          }`}
        >
          <MidgroundCampusTile palette={palette} tileSuffix="a" />
          <MidgroundCampusTile palette={palette} tileSuffix="b" />
        </div>
      </div>
    </div>
  );
}
