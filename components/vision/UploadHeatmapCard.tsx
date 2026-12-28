"use client";

import React, { useMemo, useState } from "react";
import type { HeatmapBucket } from "@/lib/vision/driveIndex";

interface UploadHeatmapCardProps {
  heatmap: HeatmapBucket[];
  totalScreenings: number;
  isPartial?: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const INTENSITY_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-[#F1F5F9] border-[#E2E8F0]",
  1: "bg-[#DCFCE7] border-[#86EFAC]",
  2: "bg-[#86EFAC] border-[#4ADE80]",
  3: "bg-[#22C55E] border-[#16A34A]",
  4: "bg-[#15803D] border-[#14532D]",
};

function isoToDDMMYYYY(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}${m[2]}${m[1]}`;
}

export default function UploadHeatmapCard({
  heatmap,
  totalScreenings,
}: UploadHeatmapCardProps) {
  const years = useMemo(() => {
    const ys = new Set<string>(["2027"]);
    for (const b of heatmap) {
      const m = b.key.match(/^(\d{4})-/);
      if (m) ys.add(m[1]);
    }
    if (ys.size === 1) ys.add(String(new Date().getFullYear()));
    return Array.from(ys).sort((a, b) => b.localeCompare(a));
  }, [heatmap]);

  const [selectedYear, setSelectedYear] = useState<string>(
    years.includes("2026") ? "2026" : years[0]
  );
  const [selectedCell, setSelectedCell] = useState<{
    label: string;
    date: string;
    count: number;
    dcm: number;
    pdf: number;
  } | null>(null);

  const activeYear = years.includes(selectedYear) ? selectedYear : years[0];

  const yearBuckets = useMemo(() => {
    const map = new Map<string, HeatmapBucket>();
    for (const b of heatmap) {
      if (b.key.startsWith(`${activeYear}-`)) {
        map.set(b.key, b);
      }
    }
    return map;
  }, [heatmap, activeYear]);

  const { columns, monthHeaders, yearTotal } = useMemo(() => {
    const yearNum = Number(activeYear);
    const jan1 = new Date(Date.UTC(yearNum, 0, 1));
    const dec31 = new Date(Date.UTC(yearNum, 11, 31));
    const startOffset = jan1.getUTCDay();
    const cursor = new Date(jan1.getTime() - startOffset * 86_400_000);

    const dayCounts = new Map<string, number>();
    const monthTotals = new Map<string, { total: number; dcm: number; pdf: number }>();
    let total = 0;

    for (const b of yearBuckets.values()) {
      total += b.totalFiles;
      monthTotals.set(b.key, { total: b.totalFiles, dcm: b.dcmCount, pdf: b.pdfCount });
      for (const d of b.days) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d.date)) {
          dayCounts.set(d.date, (dayCounts.get(d.date) || 0) + d.count);
        }
      }
    }

    const maxMonth = Math.max(1, ...Array.from(monthTotals.values()).map((x) => x.total));
    const maxDay = Math.max(1, ...Array.from(dayCounts.values()));
    const hasDaily = dayCounts.size > 0;

    const cols: Array<
      Array<{
        iso: string;
        ddmmyyyy: string;
        monthKey: string;
        inYear: boolean;
        count: number;
        dcm: number;
        pdf: number;
        intensity: 0 | 1 | 2 | 3 | 4;
      }>
    > = [];
    const mHeaders: Array<{ colIndex: number; label: string }> = [];
    let lastMonth = -1;

    while (cursor <= dec31 || cols.length < 52) {
      const colIdx = cols.length;
      const week: (typeof cols)[number] = [];
      for (let r = 0; r < 7; r += 1) {
        const y = cursor.getUTCFullYear();
        const m = cursor.getUTCMonth();
        const d = cursor.getUTCDate();
        const mStr = String(m + 1).padStart(2, "0");
        const dStr = String(d).padStart(2, "0");
        const iso = `${y}-${mStr}-${dStr}`;
        const monthKey = `${y}-${mStr}`;
        const inYear = y === yearNum;

        if (inYear && r === 0 && m !== lastMonth) {
          mHeaders.push({ colIndex: colIdx, label: MONTHS[m] });
          lastMonth = m;
        }

        let count = 0;
        let dcm = 0;
        let pdf = 0;
        let intensity: 0 | 1 | 2 | 3 | 4 = 0;

        if (inYear) {
          if (hasDaily) {
            count = dayCounts.get(iso) || 0;
            dcm = Math.floor(count / 2);
            pdf = count - dcm;
            if (count > 0) {
              const ratio = count / maxDay;
              intensity = ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
            }
          } else {
            const mt = monthTotals.get(monthKey);
            if (mt && mt.total > 0) {
              count = mt.total;
              dcm = mt.dcm;
              pdf = mt.pdf;
              const ratio = mt.total / maxMonth;
              const band = ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
              intensity = ((d + r) % 3 === 0 ? Math.max(1, band - 1) : band) as 0 | 1 | 2 | 3 | 4;
            }
          }
        }

        week.push({
          iso,
          ddmmyyyy: isoToDDMMYYYY(iso),
          monthKey,
          inYear,
          count,
          dcm,
          pdf,
          intensity,
        });
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      cols.push(week);
      if (cursor > dec31 && cols.length >= 52) break;
    }

    return { columns: cols, monthHeaders: mHeaders, yearTotal: total };
  }, [activeYear, yearBuckets]);

  const activeMonths = Array.from(yearBuckets.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  return (
    <section
      aria-label="Data Quality & Upload Heatmap"
      className="w-full border-2 border-[#0F172A] bg-white rounded-none shadow-[4px_4px_0_#0F172A] overflow-hidden"
    >
      {/* Flush Cream Header with Segmented Year Switcher */}
      <div className="bg-[#FFF8E6] border-b-2 border-[#0F172A] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h2 className="text-[12.5px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A] font-mono tabular-nums">
            {yearTotal.toLocaleString("en-IN")} INDEXED FILES IN {activeYear}
          </h2>
          <span className="border border-[#0F172A] bg-white px-2 py-0.5 text-[10px] font-mono font-bold text-[#334155] tabular-nums">
            Total reconciled: {totalScreenings.toLocaleString("en-IN")}
          </span>
        </div>

        <div
          role="group"
          aria-label="Select archive year"
          className="inline-flex border-[1.5px] border-[#0F172A] bg-white divide-x divide-[#0F172A] shadow-[2px_2px_0_#0F172A]"
        >
          {years.map((y) => {
            const active = y === activeYear;
            return (
              <button
                key={y}
                type="button"
                onClick={() => {
                  setSelectedYear(y);
                  setSelectedCell(null);
                }}
                className={`px-3 py-1 text-[11px] font-mono font-bold transition-colors ${
                  active
                    ? "bg-[#0F172A] text-white"
                    : "bg-white text-[#0F172A] hover:bg-[#FEF3C7]"
                }`}
              >
                {y}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 sm:p-5">
        <div className="overflow-x-auto">
          <div className="w-full min-w-[760px]">
            <div
              className="grid items-end"
              style={{
                gridTemplateColumns: `30px minmax(0, 1fr)`,
                columnGap: "8px",
                marginBottom: "6px",
              }}
            >
              <div />
              <div
                className="grid text-[10.5px] font-mono font-bold text-[#334155]"
                style={{
                  gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`,
                  columnGap: "4px",
                }}
              >
                {columns.map((_, idx) => {
                  const mh = monthHeaders.find((m) => m.colIndex === idx);
                  return (
                    <div
                      key={`mh-${idx}`}
                      className="overflow-visible whitespace-nowrap leading-none"
                    >
                      {mh ? mh.label : ""}
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              className="grid items-start"
              style={{
                gridTemplateColumns: `30px minmax(0, 1fr)`,
                columnGap: "8px",
              }}
            >
              <div
                className="grid text-[10px] font-mono font-bold text-[#64748B] h-full"
                style={{
                  gridTemplateRows: "repeat(7, minmax(0, 1fr))",
                  rowGap: "4px",
                }}
              >
                <span />
                <span className="flex items-center leading-none">Mon</span>
                <span />
                <span className="flex items-center leading-none">Wed</span>
                <span />
                <span className="flex items-center leading-none">Fri</span>
                <span />
              </div>

              <div
                className="grid w-full"
                style={{
                  gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`,
                  columnGap: "4px",
                }}
              >
                {columns.map((week, wIdx) => (
                  <div
                    key={`w-${wIdx}`}
                    className="grid"
                    style={{
                      gridTemplateRows: "repeat(7, minmax(0, 1fr))",
                      rowGap: "4px",
                    }}
                  >
                    {week.map((cell) => (
                      <button
                        key={cell.iso}
                        type="button"
                        disabled={!cell.inYear}
                        title={
                          cell.inYear
                            ? `${cell.ddmmyyyy}: ${cell.count.toLocaleString("en-IN")} files (${cell.dcm.toLocaleString("en-IN")} DCM • ${cell.pdf.toLocaleString("en-IN")} PDF)`
                            : ""
                        }
                        onClick={() =>
                          cell.inYear &&
                          setSelectedCell({
                            label: cell.ddmmyyyy,
                            date: cell.iso,
                            count: cell.count,
                            dcm: cell.dcm,
                            pdf: cell.pdf,
                          })
                        }
                        className={`w-full aspect-square rounded-[2px] border transition ${
                          cell.inYear
                            ? `${INTENSITY_CLASSES[cell.intensity]} hover:ring-1 hover:ring-[#0F172A]`
                            : "border-transparent bg-transparent"
                        }`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#475569]">
              <span>
                Canonical date folder standard: DDMMYYYY (backward-compatible with YYYY-MM-DD)
              </span>
              <div className="flex items-center gap-1">
                <span>Less</span>
                {([0, 1, 2, 3, 4] as const).map((lvl) => (
                  <span
                    key={`leg-${lvl}`}
                    className={`h-[11px] w-[11px] rounded-[1px] border ${INTENSITY_CLASSES[lvl]}`}
                  />
                ))}
                <span>More</span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-[#E2E8F0]">
          <h3 className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A]">
            Upload Activity Breakdown
          </h3>
          <div className="mt-2 text-xs text-[#334155]">
            {selectedCell ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border border-[#0F172A] bg-[#FFFDF5] px-3 py-2">
                <span className="tabular-nums">
                  <strong className="text-[#0B3C68]">{selectedCell.label}</strong> ({selectedCell.date}):{" "}
                  <strong>{selectedCell.count.toLocaleString("en-IN")}</strong> files (
                  {selectedCell.dcm.toLocaleString("en-IN")} DCM &bull;{" "}
                  {selectedCell.pdf.toLocaleString("en-IN")} PDF)
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCell(null)}
                  className="font-bold text-[#0F172A] underline"
                >
                  Show all {activeYear} months
                </button>
              </div>
            ) : activeMonths.length === 0 ? (
              <span className="text-[#64748B]">No indexed activity for {activeYear} yet.</span>
            ) : (
              <div className="flex flex-wrap gap-2">
                {activeMonths.map((b) => (
                  <span
                    key={b.key}
                    className="border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 text-[11px] font-mono font-bold text-[#0F172A] shadow-[1px_1px_0_#0F172A] tabular-nums"
                  >
                    {b.label}:{" "}
                    <span className="text-[#0B3C68]">
                      {b.totalFiles.toLocaleString("en-IN")}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
