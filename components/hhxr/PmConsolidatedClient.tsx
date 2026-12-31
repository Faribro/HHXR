"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  FileSpreadsheet,
  SlidersHorizontal,
} from "lucide-react";
import type { HeatmapBucket, PmSummaryPayload } from "@/types/hhxr";
import { getRelativeMinutesLabel } from "@/lib/dateUtils";
import {
  computeConsolidatedTotals,
  filterAndSortStateRows,
  getLinkageTone,
  type PmSortKey,
  type SortDirection,
} from "@/lib/pmBreakdownModel";
import { fromCascadeKpis } from "@/lib/metrics/cascadeMetrics";
import { TopHeader } from "./TopHeader";
import { CascadeKpiStrip } from "./CascadeKpiStrip";
import { ConsistencyHeatmap } from "./ConsistencyHeatmap";
import { FooterBar } from "./FooterBar";

interface PmConsolidatedClientProps {
  initialData: PmSummaryPayload;
  hhxrArchiveUrl: string;
  userRole?: string | null;
}

function InkedLinkageBar({ pct }: { pct: number | null }) {
  if (pct === null || Number.isNaN(pct)) {
    return (
      <div className="flex flex-col items-end gap-1.5 min-w-[78px]">
        <span className="font-mono tabular-nums text-[13px] font-bold leading-none text-[#94A3B8]">
          —
        </span>
        <div className="h-[5px] w-full bg-[#F8FAFC] border border-[#0F172A] rounded-none" />
      </div>
    );
  }

  const rounded = Math.round(pct);
  const clamped = Math.max(0, Math.min(100, rounded));
  const tone = getLinkageTone(rounded);

  const textClass =
    tone === "emerald"
      ? "text-[#047857]"
      : tone === "amber"
      ? "text-[#B45309]"
      : "text-[#94A3B8]";

  const barFill =
    tone === "emerald"
      ? "bg-[#34D399]"
      : tone === "amber"
      ? "bg-[#FBBF24]"
      : "bg-transparent";

  return (
    <div className="flex flex-col items-end gap-1.5 min-w-[78px]">
      <span className={`font-mono tabular-nums text-[13px] font-bold leading-none ${textClass}`}>
        {rounded}%
      </span>
      <div
        className={`h-[5px] w-full border border-[#0F172A] rounded-none overflow-hidden ${
          tone === "muted" ? "bg-[#F8FAFC]" : "bg-white"
        }`}
      >
        <div
          className={`h-full transition-all duration-300 ${barFill}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function SortHeaderButton({
  label,
  subLabel,
  sortKey,
  activeKey,
  sortDir,
  align = "right",
  onSort,
}: {
  label: string;
  subLabel?: string;
  sortKey: PmSortKey;
  activeKey: PmSortKey;
  sortDir: SortDirection;
  align?: "left" | "right";
  onSort: (key: PmSortKey) => void;
}) {
  const isActive = activeKey === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={`group w-full inline-flex items-center gap-1 text-[10.5px] font-bold tracking-[0.06em] uppercase cursor-pointer transition-colors hover:text-[#0F172A] ${
        isActive ? "text-[#0F172A]" : "text-[#334155]"
      } ${align === "right" ? "justify-end text-right" : "justify-start text-left"}`}
    >
      <span className="leading-tight">
        {label}
        {subLabel && (
          <>
            <br />
            {subLabel}
          </>
        )}
      </span>
      <span
        aria-hidden="true"
        className={`shrink-0 transition-opacity ${
          isActive ? "opacity-100 text-[#0F172A]" : "opacity-0 group-hover:opacity-55"
        }`}
      >
        {isActive && sortDir === "desc" ? (
          <ArrowDown className="w-3 h-3" />
        ) : (
          <ArrowUp className="w-3 h-3" />
        )}
      </span>
    </button>
  );
}

function RowActionsMenu({
  stateCode,
  stateName,
  pcTrackerUrl,
  spmTrackerUrl,
  isOpen,
  onToggle,
  onClose,
}: {
  stateCode: string;
  stateName: string;
  pcTrackerUrl: string | null;
  spmTrackerUrl: string | null;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    flipUp: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuWidth = 218;
      const menuHeight = 90;
      const spaceBelow = window.innerHeight - rect.bottom;
      const flipUp = spaceBelow < menuHeight + 12 && rect.top > menuHeight + 12;
      const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
      const top = flipUp ? rect.top - 4 : rect.bottom + 4;
      setCoords({ top, left, flipUp });
    };

    updatePosition();
    const raf = requestAnimationFrame(() => {
      itemRefs.current[0]?.focus({ preventScroll: true });
    });

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      onClose();
    };

    const onScrollOrResize = () => updatePosition();

    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [isOpen, onClose]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      triggerRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const cur = itemRefs.current.findIndex((el) => el === document.activeElement);
      const next = (cur + 1) % 2;
      itemRefs.current[next]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const cur = itemRefs.current.findIndex((el) => el === document.activeElement);
      const next = (cur - 1 + 2) % 2;
      itemRefs.current[next]?.focus();
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) onToggle();
    } else if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      onClose();
    }
  };

  const menuPortal =
    isOpen && coords && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`${stateName} tracker actions`}
            data-testid={`actions-menu-${stateCode}`}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleMenuKeyDown}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              transform: coords.flipUp ? "translateY(-100%)" : "none",
              width: 218,
              zIndex: 40,
            }}
            className="bg-white border-[1.5px] border-[#0F172A] shadow-[3px_3px_0_#0F172A] rounded-none divide-y divide-[#E2E8F0]"
          >
            {pcTrackerUrl ? (
              <a
                ref={(el) => {
                  itemRefs.current[0] = el;
                }}
                href={pcTrackerUrl}
                target="_blank"
                rel="noopener noreferrer"
                role="menuitem"
                onClick={onClose}
                className="flex items-center justify-between gap-2 px-3 py-2.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#FEF9E7] focus:bg-[#FEF9E7] focus:outline-none transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#059669] shrink-0" aria-hidden="true" />
                  <span>Open PC Tracker</span>
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#475569] shrink-0" aria-hidden="true" />
              </a>
            ) : (
              <div
                ref={(el) => {
                  itemRefs.current[0] = el;
                }}
                role="menuitem"
                tabIndex={-1}
                aria-disabled="true"
                className="flex items-center justify-between gap-2 px-3 py-2.5 text-[12px] font-medium text-[#94A3B8] cursor-not-allowed focus:outline-none"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Open PC Tracker</span>
                </span>
              </div>
            )}

            {spmTrackerUrl ? (
              <a
                ref={(el) => {
                  itemRefs.current[1] = el;
                }}
                href={spmTrackerUrl}
                target="_blank"
                rel="noopener noreferrer"
                role="menuitem"
                onClick={onClose}
                className="flex items-center justify-between gap-2 px-3 py-2.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#FEF9E7] focus:bg-[#FEF9E7] focus:outline-none transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#059669] shrink-0" aria-hidden="true" />
                  <span>Open SPM &amp; M&amp;E Tracker</span>
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#475569] shrink-0" aria-hidden="true" />
              </a>
            ) : (
              <div
                ref={(el) => {
                  itemRefs.current[1] = el;
                }}
                role="menuitem"
                tabIndex={-1}
                aria-disabled="true"
                className="flex items-center justify-between gap-2 px-3 py-2.5 text-[12px] font-medium text-[#94A3B8] cursor-not-allowed focus:outline-none"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Open SPM &amp; M&amp;E Tracker</span>
                </span>
              </div>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div className="flex justify-end">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`${stateName} actions`}
        onClick={onToggle}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 border-[1.5px] border-[#0F172A] shadow-[2px_2px_0_#0F172A] text-[12px] font-semibold text-[#0F172A] rounded-[2px] cursor-pointer transition-all active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0_#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-1 ${
          isOpen ? "bg-[#EDE9FE]" : "bg-white hover:bg-[#F2EEFF]"
        }`}
      >
        <span>Actions</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>
      {menuPortal}
    </div>
  );
}

export function PmConsolidatedClient({
  initialData,
  hhxrArchiveUrl,
  userRole,
}: PmConsolidatedClientProps) {
  const router = useRouter();
  const [data, setData] = useState<PmSummaryPayload>(initialData);
  const [pendingOnly, setPendingOnly] = useState<boolean>(false);
  const [sortKey, setSortKey] = useState<PmSortKey>("name");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [openMenuCode, setOpenMenuCode] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [heatmapScope, setHeatmapScope] = useState<"all" | number>("all");
  const heatmapCacheRef = useRef<Map<number, HeatmapBucket[]>>(
    new Map([[initialData.year, initialData.heatmap]])
  );

  const visibleStates = useMemo(
    () =>
      filterAndSortStateRows(data.states, {
        pendingOnly,
        sortKey,
        sortDir,
      }),
    [data.states, pendingOnly, sortDir, sortKey]
  );

  const totals = useMemo(
    () => computeConsolidatedTotals(visibleStates),
    [visibleStates]
  );

  const activeKpis = data.nationalKpis;

  const handleSort = (key: PmSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(`/api/v1/states?year=${data.year}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const next = (await res.json()) as PmSummaryPayload;
        setData(next);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleYearChange = async (year: number) => {
    const cachedBuckets = heatmapCacheRef.current.get(year);
    setData((prev) => ({
      ...prev,
      year,
      heatmap: cachedBuckets ?? [],
    }));
    if (cachedBuckets) return;
    try {
      const res = await fetch(`/api/v1/states?year=${year}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const next = (await res.json()) as PmSummaryPayload;
        heatmapCacheRef.current.set(next.year, next.heatmap);
        setData((prev) =>
          prev.year === next.year
            ? { ...prev, heatmap: next.heatmap, dataSource: next.dataSource }
            : prev
        );
      }
    } catch {
      // Keep cached/empty state safely
    }
  };

  const handleHeatmapScopeChange = async (scope: "all" | number) => {
    setHeatmapScope(scope);
    if (scope === "all") return;
    await handleYearChange(scope);
  };

  const activeCanonical = useMemo(() => fromCascadeKpis(activeKpis), [activeKpis]);

  const paddedCount = String(visibleStates.length).padStart(2, "0");

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <TopHeader
        mode="pm"
        hhxrArchiveUrl={hhxrArchiveUrl}
        lastSyncLabel={getRelativeMinutesLabel(data.lastSyncedAt)}
        isSyncing={isSyncing}
        onSync={handleSync}
        userRole={userRole}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        {data.dataSource === "demo" && (
          <p className="text-[11px] font-medium text-[#B45309]">
            Preview dataset active (connect Google Cloud ADC to load live Drive/Sheets trackers).
          </p>
        )}

        {/* 5-Card Cascade KPI Strip */}
        <CascadeKpiStrip kpis={activeKpis} />

        {/* Light Comic-Swiss State-wise Breakdown Table */}
        <section
          aria-label="State-wise Breakdown"
          data-testid="pm-state-breakdown"
          className="border-2 border-[#0F172A] bg-white rounded-none shadow-[4px_4px_0_#0F172A]"
        >
          {/* Flush Top Title Bar */}
          <div className="bg-[#FFF8E6] border-b-2 border-[#0F172A] min-h-[54px] px-4 py-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[13px] font-bold tracking-[0.04em] text-[#0F172A] uppercase">
                State-wise Breakdown
              </h2>
              <span className="font-mono text-[11px] font-semibold bg-[#FEF3C7] border-[1.5px] border-[#0F172A] px-2 py-0.5 text-[#0F172A] tabular-nums">
                {paddedCount} {visibleStates.length === 1 ? "STATE" : "STATES"}
              </span>
            </div>

            <button
              type="button"
              aria-pressed={pendingOnly}
              onClick={() => setPendingOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] shadow-[2px_2px_0_#0F172A] px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-all active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0_#0F172A] ${
                pendingOnly
                  ? "bg-[#FFE4E6] text-[#BE123C]"
                  : "bg-white text-[#0F172A] hover:bg-[#FEF9E6]"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Pending Follow-Up</span>
            </button>
          </div>

          {/* Swiss Ink Grid Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b-2 border-[#0F172A]">
                  <th className="py-3 px-4 min-w-[210px] whitespace-nowrap bg-[#FAF4E4] border-r-[1.5px] border-[#0F172A] sticky left-0 z-10">
                    <SortHeaderButton
                      label="State"
                      sortKey="name"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      align="left"
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-4 bg-[#EAF4FF] border-r border-[#CBD5E1] whitespace-nowrap">
                    <SortHeaderButton
                      label="Screened"
                      sortKey="screened"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-4 bg-[#EAF4FF] border-r border-[#CBD5E1] whitespace-nowrap">
                    <SortHeaderButton
                      label="Suspected"
                      sortKey="suspected"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-4 bg-[#EAF4FF] border-r border-[#CBD5E1] whitespace-nowrap">
                    <SortHeaderButton
                      label="Referred"
                      sortKey="referred"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-4 bg-[#EAF4FF] border-r-[1.5px] border-[#0F172A] whitespace-nowrap">
                    <SortHeaderButton
                      label="Diagnosed"
                      sortKey="diagnosed"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-4 bg-[#FEF9E6] border-r border-[#CBD5E1] whitespace-nowrap">
                    <SortHeaderButton
                      label="TB"
                      subLabel="Linkage"
                      sortKey="tbLinkage"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-4 bg-[#FEF9E6] border-r border-[#CBD5E1] whitespace-nowrap">
                    <SortHeaderButton
                      label="ART"
                      subLabel="Linkage"
                      sortKey="artLinkage"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-4 bg-[#FEF9E6] border-r-[1.5px] border-[#0F172A] whitespace-nowrap">
                    <SortHeaderButton
                      label="Pending"
                      subLabel="Follow-Up"
                      sortKey="pendingFollowUp"
                      activeKey={sortKey}
                      sortDir={sortDir}
                      onSort={handleSort}
                    />
                  </th>
                  <th className="py-3 px-3 w-[112px] bg-[#F2EEFF] text-right text-[10.5px] font-bold tracking-[0.06em] text-[#334155] uppercase whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody>
                {visibleStates.map((row) => {
                  const rowM = fromCascadeKpis(row.kpis);
                  const hasPending = rowM.pendingFollowUp > 0;
                  const isUnavailable = row.status === "error" && rowM.screened === 0;
                  return (
                    <tr
                      key={row.code}
                      onClick={() => router.push(`/dashboard/${row.code}`)}
                      className="group border-b border-[#E2E8F0] hover:bg-[#FFFDF5] transition-colors cursor-pointer"
                    >
                      {/* STATE */}
                      <td className="py-3.5 px-4 min-w-[210px] whitespace-nowrap border-r-[1.5px] border-[#0F172A] sticky left-0 z-10 bg-white group-hover:bg-[#FFFDF5]">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/dashboard/${row.code}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[13.5px] font-semibold text-[#0F172A] hover:underline whitespace-nowrap"
                          >
                            {row.name}
                          </Link>
                          {row.stale && (
                            <span className="border border-[#B45309] bg-[#FEF3C7] text-[#78350F] px-1.5 py-0.5 text-[9.5px] font-mono font-bold uppercase tracking-wider">
                              STALE
                            </span>
                          )}
                        </div>
                      </td>

                      {isUnavailable ? (
                        <td
                          colSpan={7}
                          onClick={(e) => e.stopPropagation()}
                          className="py-3 px-4 border-r-[1.5px] border-[#0F172A] bg-[#FFFBEB]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-xs font-bold text-[#92400E]">
                              <span className="inline-block border border-[#B45309] bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-mono uppercase">
                                {row.errorCode || "UNAVAILABLE"}
                              </span>
                              Unavailable &mdash; live sheet fetch failed (never showing fake 0s)
                            </span>
                            <button
                              type="button"
                              disabled={isSyncing}
                              onClick={() => void handleSync()}
                              className="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#FEF3C7] disabled:opacity-50 cursor-pointer"
                            >
                              {isSyncing ? "Retrying…" : "Retry"}
                            </button>
                          </div>
                        </td>
                      ) : (
                        <>
                          {/* SCREENED */}
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-medium text-[#0F172A] border-r border-[#CBD5E1] whitespace-nowrap">
                            {rowM.screened.toLocaleString("en-IN")}
                          </td>

                          {/* SUSPECTED */}
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-medium text-[#92400E] border-r border-[#CBD5E1] whitespace-nowrap">
                            {rowM.suspected.toLocaleString("en-IN")}
                          </td>

                          {/* REFERRED (DOCUMENTED) */}
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-medium text-[#5B21B6] border-r border-[#CBD5E1] whitespace-nowrap">
                            {rowM.referred.toLocaleString("en-IN")}
                          </td>

                          {/* DIAGNOSED */}
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-medium text-[#0F172A] border-r-[1.5px] border-[#0F172A] whitespace-nowrap">
                            {rowM.diagnosedTotal.toLocaleString("en-IN")}
                          </td>

                          {/* TB LINKAGE */}
                          <td className="py-3.5 px-4 border-r border-[#CBD5E1]">
                            <InkedLinkageBar pct={row.kpis.tbLinkagePct} />
                          </td>

                          {/* ART LINKAGE */}
                          <td className="py-3.5 px-4 border-r border-[#CBD5E1]">
                            <InkedLinkageBar pct={row.kpis.artLinkagePct} />
                          </td>

                          {/* PENDING FOLLOW-UP */}
                          <td
                            className={`py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] border-r-[1.5px] border-[#0F172A] whitespace-nowrap ${
                              hasPending
                                ? "bg-[#FFE4E6] text-[#BE123C] font-bold shadow-[inset_4px_0_0_#E11D48]"
                                : "text-[#64748B] font-medium"
                            }`}
                          >
                            {row.kpis.pendingFollowUp.toLocaleString("en-IN")}
                          </td>
                        </>
                      )}

                      {/* SINGLE ACTIONS ▾ DROPDOWN (NO LINELIST) */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="py-3 px-3 w-[112px] whitespace-nowrap cursor-default"
                      >
                        <RowActionsMenu
                          stateCode={row.code}
                          stateName={row.name}
                          pcTrackerUrl={row.pcTrackerUrl}
                          spmTrackerUrl={row.spmTrackerUrl}
                          isOpen={openMenuCode === row.code}
                          onToggle={() =>
                            setOpenMenuCode((prev) =>
                              prev === row.code ? null : row.code
                            )
                          }
                          onClose={() => setOpenMenuCode(null)}
                        />
                      </td>
                    </tr>
                  );
                })}

                {visibleStates.length === 0 && (
                  <tr className="border-b border-[#E2E8F0]">
                    <td
                      colSpan={9}
                      className="py-10 text-center text-[13px] text-[#64748B]"
                    >
                      {pendingOnly
                        ? "No states currently have pending follow-ups."
                        : "No states discovered under the configured Drive root folder yet."}
                    </td>
                  </tr>
                )}
              </tbody>

              {/* Dynamic Totals Footer Row */}
              <tfoot>
                <tr className="border-t-2 border-[#0F172A] bg-[#F5F2EA]">
                  <td className="py-3.5 px-4 font-mono text-[11.5px] font-bold tracking-[0.04em] uppercase text-[#0F172A] border-r-[1.5px] border-[#0F172A] sticky left-0 z-10 bg-[#F5F2EA] whitespace-nowrap">
                    Total ({totals.totalStates}{" "}
                    {totals.totalStates === 1 ? "State" : "States"})
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-bold text-[#0F172A] border-r border-[#CBD5E1] whitespace-nowrap">
                    {totals.screened.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-bold text-[#92400E] border-r border-[#CBD5E1] whitespace-nowrap">
                    {totals.suspected.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-bold text-[#5B21B6] border-r border-[#CBD5E1] whitespace-nowrap">
                    {totals.referred.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-bold text-[#0F172A] border-r-[1.5px] border-[#0F172A] whitespace-nowrap">
                    {totals.diagnosed.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3.5 px-4 border-r border-[#CBD5E1]">
                    <InkedLinkageBar pct={totals.tbLinkagePct} />
                  </td>
                  <td className="py-3.5 px-4 border-r border-[#CBD5E1]">
                    <InkedLinkageBar pct={totals.artLinkagePct} />
                  </td>
                  <td
                    className={`py-3.5 px-4 text-right font-mono tabular-nums text-[13.5px] font-bold border-r-[1.5px] border-[#0F172A] whitespace-nowrap ${
                      totals.pendingFollowUp > 0
                        ? "bg-[#FFE4E6] text-[#BE123C] shadow-[inset_4px_0_0_#E11D48]"
                        : "text-[#64748B]"
                    }`}
                  >
                    {totals.pendingFollowUp.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3.5 px-3 text-right whitespace-nowrap w-[1%] align-middle" />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Full-Width Activity Heatmap */}
        <ConsistencyHeatmap
          title="Activity Heatmap & Consistency Calendar"
          subtitle="Daily screening & follow-up activity across all states"
          buckets={data.heatmap}
          year={data.year}
          availableYears={data.availableYears}
          yearScope={heatmapScope}
          onYearScopeChange={handleHeatmapScopeChange}
          onYearChange={handleYearChange}
          undatedSummary={data.undatedSummary}
          otherYearCount={data.otherYearCount}
          fallbackFullYearFunnel={{
            screened: activeCanonical.screened,
            suspected: activeCanonical.suspected,
            referred: activeCanonical.referred,
            diagnosed: activeCanonical.diagnosedTotal,
            linked: activeCanonical.linkedPatients,
            pendingFollowUp: activeCanonical.pendingFollowUp,
          }}
        />
      </main>

      <FooterBar />
    </div>
  );
}
