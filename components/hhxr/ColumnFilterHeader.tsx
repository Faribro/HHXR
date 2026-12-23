"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import type { FacetedOption } from "@/lib/linelistFilters";

interface ColumnFilterHeaderProps {
  label: string;
  options: FacetedOption[];
  selectedValues: string[];
  onApply: (values: string[]) => void;
  className?: string;
}

const POPOVER_WIDTH = 240;

export function ColumnFilterHeader({
  label,
  options,
  selectedValues,
  onApply,
  className = "",
}: ColumnFilterHeaderProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string[]>(selectedValues);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const activeCount = selectedValues.length;
  const isFiltered = activeCount > 0;

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    let left = rect.left;
    if (left + POPOVER_WIDTH > vw - 12) {
      left = rect.right - POPOVER_WIDTH;
    }
    left = Math.max(8, Math.min(left, vw - POPOVER_WIDTH - 8));
    setCoords({
      top: Math.round(rect.bottom + 2),
      left: Math.round(left),
    });
  };

  useEffect(() => {
    if (!open) return;
    setDraft(selectedValues);
    setQuery("");
    updatePosition();

    // Auto-focus search input after portal mounts
    const raf = requestAnimationFrame(() => {
      searchRef.current?.focus();
    });

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onViewportChange = () => {
      setOpen(false);
    };

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, selectedValues]);

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.value.toLowerCase().includes(q));
  }, [options, query]);

  const visibleValues = useMemo(
    () => visibleOptions.map((o) => o.value),
    [visibleOptions]
  );

  const allVisibleSelected =
    visibleValues.length > 0 && visibleValues.every((v) => draft.includes(v));

  const toggleValue = (value: string) => {
    setDraft((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]
    );
  };

  const handleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setDraft((prev) => prev.filter((v) => !visibleValues.includes(v)));
    } else {
      setDraft((prev) => {
        const set = new Set(prev);
        for (const v of visibleValues) set.add(v);
        return [...set];
      });
    }
  };

  const handleApply = () => {
    onApply(draft);
    setOpen(false);
  };

  const handleReset = () => {
    setDraft([]);
    onApply([]);
    setOpen(false);
  };

  return (
    <th
      className={`p-0 border-r border-[#1A1A1A] align-stretch transition-colors ${
        isFiltered ? "bg-[#0A0A0A] text-white" : "bg-white text-[#0A0A0A]"
      } ${className}`}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={
          isFiltered
            ? `Filter by ${label}, ${activeCount} selected`
            : `Filter by ${label}`
        }
        className={`group w-full h-full py-3 px-2 xl:px-3 flex items-center justify-between gap-1 text-left cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset ${
          isFiltered
            ? "hover:bg-neutral-900 focus-visible:ring-white"
            : "hover:bg-neutral-50 focus-visible:ring-[#0A0A0A]"
        }`}
      >
        <span className="inline-flex items-center gap-1 min-w-0 leading-tight">
          <span className="text-[10px] xl:text-[11px] font-extrabold uppercase tracking-[0.05em] truncate">
            {label}
          </span>
          {isFiltered && (
            <span className="inline-flex items-center justify-center min-w-[15px] h-[15px] px-1 rounded-[1px] bg-white text-[#0A0A0A] text-[9.5px] font-extrabold tabular-nums shrink-0 leading-none">
              {activeCount}
            </span>
          )}
        </span>

        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-all ${
            open ? "rotate-180" : ""
          } ${
            isFiltered
              ? "text-white"
              : "text-neutral-400 group-hover:text-[#0A0A0A]"
          }`}
          aria-hidden="true"
        />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={`Filter ${label}`}
            style={{ top: `${coords.top}px`, left: `${coords.left}px`, width: `${POPOVER_WIDTH}px` }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
                e.preventDefault();
                handleApply();
              }
            }}
            className="fixed z-50 bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] text-left font-sans"
          >
            {/* 1. Auto-Focused Search Input */}
            <div className="border-b border-[#111111] px-2.5 py-2 flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search values..."
                aria-label={`Search ${label} options`}
                className="w-full bg-transparent text-[12px] font-medium text-[#0A0A0A] placeholder:text-neutral-400 outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear filter search"
                  className="p-0.5 text-neutral-500 hover:text-[#0A0A0A] shrink-0 cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* 2. Bulk Selection Bar */}
            <div className="border-b border-neutral-200 px-2.5 py-1.5 flex items-center justify-between text-[11px] font-bold bg-white">
              <button
                type="button"
                onClick={handleSelectAllVisible}
                disabled={visibleOptions.length === 0}
                className="text-[#0A0A0A] hover:underline underline-offset-2 disabled:text-neutral-300 cursor-pointer disabled:cursor-not-allowed"
              >
                {allVisibleSelected
                  ? "Clear all"
                  : `Select all (${visibleOptions.length})`}
              </button>
              {draft.length > 0 && (
                <span className="text-neutral-500 tabular-nums">
                  {draft.length} selected
                </span>
              )}
            </div>

            {/* 3. Scrollable Option Checklist */}
            <div className="max-h-[220px] overflow-y-auto divide-y divide-neutral-100">
              {visibleOptions.length === 0 ? (
                <div className="px-3 py-5 text-center text-[11.5px] text-neutral-500">
                  No matches for &ldquo;{query}&rdquo;
                </div>
              ) : (
                visibleOptions.map((opt) => {
                  const checked = draft.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer transition-colors hover:bg-neutral-50 ${
                        opt.count === 0 && !checked ? "opacity-55" : ""
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleValue(opt.value)}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`w-3.5 h-3.5 rounded-[1px] border-[1.5px] border-[#0A0A0A] flex items-center justify-center shrink-0 transition-colors ${
                            checked ? "bg-[#0A0A0A] text-white" : "bg-white"
                          }`}
                        >
                          {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                        <span className="text-[12px] font-medium text-[#111111] truncate">
                          {opt.value}
                        </span>
                      </span>
                      <span className="text-[11px] font-semibold text-neutral-500 tabular-nums shrink-0">
                        {opt.count}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            {/* 4. Compact Footer Action Row */}
            <div className="border-t-[1.5px] border-[#111111] px-2.5 py-2 flex items-center justify-between bg-neutral-50">
              <button
                type="button"
                onClick={handleReset}
                className="text-[11px] font-bold text-[#111111] hover:underline underline-offset-2 cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="bg-[#0A0A0A] text-white hover:bg-neutral-800 rounded-[2px] px-3 py-1 text-[11px] font-extrabold tracking-[0.04em] uppercase cursor-pointer transition-colors"
              >
                Apply
              </button>
            </div>
          </div>,
          document.body
        )}
    </th>
  );
}
