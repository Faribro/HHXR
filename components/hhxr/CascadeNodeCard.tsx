"use client";

import React, { useEffect, useId, useRef, useState } from "react";

interface CascadeNodeCardProps {
  badge: string;
  bandColor: string;
  badgeTextColor: string;
  borderColor: string;
  washColor: string;
  washOpacity: number;
  isActive?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  children: React.ReactNode;
}

function buildChamferPath(w: number, h: number, r = 10, c = 16): string {
  const safeR = Math.min(r, w / 4, h / 4);
  const safeC = Math.min(c, w / 3, h / 3);
  return [
    `M${safeR},0`,
    `L${w - safeR},0`,
    `Q${w},0 ${w},${safeR}`,
    `L${w},${h - safeC}`,
    `L${w - safeC},${h}`,
    `L${safeR},${h}`,
    `Q0,${h} 0,${h - safeR}`,
    `L0,${safeR}`,
    `Q0,0 ${safeR},0`,
    "Z",
  ].join(" ");
}

/**
 * Reusable SVG-backed chamfered SmartArt process node card.
 * Uses a single vector <path> for fill, clipped top wash/band, AND continuous perimeter stroke
 * so the 45-degree bottom-right chamfer never loses its border (avoiding CSS clip-path clipping).
 */
export function CascadeNodeCard({
  badge,
  bandColor,
  badgeTextColor,
  borderColor,
  washColor,
  washOpacity,
  isActive = false,
  onClick,
  ariaLabel,
  children,
}: CascadeNodeCardProps) {
  const uid = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pad = 1.5;
  const pathD =
    size.w > 20 && size.h > 20 ? buildChamferPath(size.w - pad * 2, size.h - pad * 2, 10, 16) : "";
  const clipId = `node-clip-${uid}`;
  const washId = `node-wash-${uid}`;
  const shadowId = `node-shadow-${uid}`;

  const effectiveStrokeWidth = isActive ? 2.25 : 1.5;

  const innerContent = (
    <>
      {/* Vector Background + Clipped Wash + 5px Top Band + Continuous Perimeter Stroke */}
      {pathD ? (
        <svg
          className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
          viewBox={`0 0 ${size.w} ${size.h}`}
          aria-hidden="true"
        >
          <defs>
            <filter id={shadowId} x="-8%" y="-10%" width="116%" height="130%">
              <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#0F172A" floodOpacity={isActive ? "0.13" : "0.08"} />
            </filter>
            <clipPath id={clipId}>
              <path d={pathD} transform={`translate(${pad}, ${pad})`} />
            </clipPath>
            <linearGradient id={washId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={washColor} stopOpacity={washOpacity} />
              <stop offset="100%" stopColor={washColor} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* 1. White surface + subtle drop shadow */}
          <path
            d={pathD}
            transform={`translate(${pad}, ${pad})`}
            fill="#FFFFFF"
            filter={`url(#${shadowId})`}
          />

          {/* 2. Clipped top color wash + solid flush 5px top band */}
          <g clipPath={`url(#${clipId})`}>
            <rect
              x={pad}
              y={pad + 5}
              width={size.w - pad * 2}
              height={Math.round((size.h - pad * 2) * 0.36)}
              fill={`url(#${washId})`}
            />
            <rect
              x={pad}
              y={pad}
              width={size.w - pad * 2}
              height={5}
              fill={bandColor}
            />
          </g>

          {/* 3. Continuous perimeter stroke drawn ABOVE clipped fills */}
          <path
            d={pathD}
            transform={`translate(${pad}, ${pad})`}
            fill="none"
            stroke={isActive ? bandColor : borderColor}
            strokeWidth={effectiveStrokeWidth}
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        /* Clean rounded-card SSR fallback before ResizeObserver hydrates */
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[10px] bg-white shadow-sm"
          style={{
            border: `${effectiveStrokeWidth}px solid ${isActive ? bandColor : borderColor}`,
          }}
        />
      )}

      {/* Floating Circular Stage Badge (01–05) */}
      <span
        className="absolute -top-[14px] left-[12px] w-[30px] h-[30px] rounded-full flex items-center justify-center text-[12px] font-bold tabular-nums z-10 shadow-sm"
        style={{
          backgroundColor: bandColor,
          color: badgeTextColor,
          border: "2.5px solid #FFFFFF",
        }}
      >
        {badge}
      </span>

      {/* Card Content */}
      <div className="relative z-[1] flex flex-col justify-between h-full gap-1.5 w-full text-left">
        {children}
      </div>
    </>
  );

  if (onClick) {
    return (
      <div ref={containerRef} className="relative flex-1 min-w-0 overflow-visible">
        <button
          type="button"
          onClick={onClick}
          aria-pressed={isActive}
          aria-label={ariaLabel}
          className="relative w-full h-full pt-[26px] pb-4 px-4 flex flex-col justify-between cursor-pointer text-left rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0A0A0A]"
        >
          {innerContent}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative flex-1 min-w-0 overflow-visible pt-[26px] pb-4 px-4 h-full flex flex-col justify-between"
    >
      {innerContent}
    </div>
  );
}
