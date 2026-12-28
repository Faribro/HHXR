"use client";

import React, { useEffect, useState } from "react";
import {
  GATE_HANDOFF_STORAGE_KEY,
  getArrivalVeilConfig,
  isGateHandoffFresh,
} from "@/lib/gateHandoff";

export function GateArrivalVeil({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState(false);
  const [dissolving, setDissolving] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    let fresh = false;
    try {
      const raw = window.sessionStorage.getItem(GATE_HANDOFF_STORAGE_KEY);
      fresh = isGateHandoffFresh(raw);
      if (raw !== null) {
        window.sessionStorage.removeItem(GATE_HANDOFF_STORAGE_KEY);
      }
    } catch {
      fresh = false;
    }

    if (!fresh) return;

    const rm =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReducedMotion(rm);
    setActive(true);

    const cfg = getArrivalVeilConfig(rm);
    const raf = requestAnimationFrame(() => {
      setDissolving(true);
    });
    const timer = setTimeout(() => {
      setActive(false);
    }, cfg.durationMs + 40);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, []);

  if (!active) {
    return <>{children}</>;
  }

  const cfg = getArrivalVeilConfig(reducedMotion);
  const transition = `transform ${cfg.durationMs}ms ease-out, filter ${cfg.durationMs}ms ease-out`;

  return (
    <>
      <div
        data-testid="gate-arrival-content"
        className="min-h-screen flex flex-col will-change-transform"
        style={
          cfg.useZoomAndBlur
            ? {
                transform: dissolving ? "scale(1)" : `scale(${cfg.initialScale})`,
                filter: dissolving ? "blur(0px)" : `blur(${cfg.initialBlurPx}px)`,
                transition,
              }
            : undefined
        }
      >
        {children}
      </div>
      <div
        aria-hidden="true"
        data-testid="gate-arrival-veil"
        className="fixed inset-0 z-[100] bg-white pointer-events-none"
        style={{
          opacity: dissolving ? 0 : 1,
          transition: `opacity ${cfg.durationMs}ms ease-out`,
        }}
      />
    </>
  );
}
