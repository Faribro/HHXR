"use client";

import { useEffect, useState } from "react";

const MONTH_ABBR = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
] as const;

export const HEADER_COMPACT_ENTER_Y = 48;
export const HEADER_COMPACT_EXIT_Y = 16;
export const HEADER_MIN_SCROLL_OVERFLOW = 100;

export function nextScrollCompactState(
  currentCompact: boolean,
  scrollY: number,
  scrollHeight: number,
  innerHeight: number
): boolean {
  const overflow = scrollHeight - innerHeight;
  if (!currentCompact) {
    return scrollY > HEADER_COMPACT_ENTER_Y && overflow >= HEADER_MIN_SCROLL_OVERFLOW;
  }
  if (scrollY < HEADER_COMPACT_EXIT_Y) {
    return false;
  }
  return true;
}

export function computeScrollProgress(
  scrollY: number,
  scrollHeight: number,
  innerHeight: number
): number {
  const maxScroll = Math.max(0, scrollHeight - innerHeight);
  if (maxScroll <= 0) return 0;
  return Math.min(1, Math.max(0, scrollY / maxScroll));
}

function formatYearMonthUpper(ym: string): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return null;
  const year = match[1];
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return null;
  return `${MONTH_ABBR[monthIdx]} ${year}`;
}

function formatIsoDateUpper(iso: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = match[1];
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  const day = Number.parseInt(match[3], 10);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  return `${day} ${MONTH_ABBR[monthIdx]} ${year}`;
}

export function formatHeaderRouteContext(
  pathname: string | null | undefined,
  options?: { stateName?: string; stateCode?: string }
): string {
  const clean = (pathname || "").split("?")[0].replace(/\/+$/, "");
  const parts = clean.split("/").filter(Boolean);

  if (parts[0] === "dashboard" && parts[1]?.toLowerCase() === "pm") {
    return "";
  }

  if (parts[0] === "vision") {
    return "MEDICAL FILES · ARCHIVE";
  }

  const routeState = parts[0] === "dashboard" && parts[1] ? decodeURIComponent(parts[1]) : undefined;
  const code = (options?.stateCode || routeState || "STATE").toUpperCase();
  const stateLabel = options?.stateName
    ? `${options.stateName.toUpperCase()} (${code})`
    : code;

  if (parts[0] !== "dashboard" || parts.length <= 2) {
    return `${stateLabel} · OVERVIEW`;
  }

  if (parts.length >= 6 && parts[5] === "update") {
    return `${stateLabel} · UPDATE FOLLOW-UP`;
  }

  if (parts.length >= 4) {
    const dayLabel = formatIsoDateUpper(parts[3]);
    if (dayLabel) return `${stateLabel} · ${dayLabel}`;
  }

  if (parts.length >= 3) {
    const monthLabel = formatYearMonthUpper(parts[2]);
    if (monthLabel) return `${stateLabel} · ${monthLabel}`;
  }

  return `${stateLabel} · OVERVIEW`;
}

export function formatUtilityRoleLabel(
  mode: "pm" | "state",
  role?: string,
  stateCode?: string
): string {
  if (mode === "pm") return "PROGRAM MANAGER";
  const code = (stateCode || "STATE").toUpperCase();
  const roleShort = (role || "SPM").toUpperCase();
  return `${code} · ${roleShort}`;
}

export function useScrollHeader(paused = false): {
  isCompact: boolean;
  progress: number;
} {
  const [state, setState] = useState<{ isCompact: boolean; progress: number }>({
    isCompact: false,
    progress: 0,
  });

  useEffect(() => {
    let rafId = 0;

    const measure = () => {
      rafId = 0;
      const scrollY = window.scrollY || 0;
      const scrollHeight = document.documentElement.scrollHeight;
      const innerHeight = window.innerHeight;
      const progress = computeScrollProgress(scrollY, scrollHeight, innerHeight);

      setState((prev) => {
        const isCompact = paused
          ? prev.isCompact
          : nextScrollCompactState(prev.isCompact, scrollY, scrollHeight, innerHeight);
        if (prev.isCompact === isCompact && Math.abs(prev.progress - progress) < 0.002) {
          return prev;
        }
        return { isCompact, progress };
      });
    };

    const onScroll = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [paused]);

  return state;
}
