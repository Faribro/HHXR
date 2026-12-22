"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { signOut, useSession } from "next-auth/react";
import {
  Bell,
  ChevronDown,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  RefreshCw,
  UserCircle2,
} from "lucide-react";

interface TopHeaderProps {
  mode: "pm" | "state";
  stateName?: string;
  stateCode?: string;
  hhxrArchiveUrl?: string;
  pcTrackerUrl?: string | null;
  spmTrackerUrl?: string | null;
  lastSyncLabel?: string;
  isSyncing?: boolean;
  onSync?: () => void;
  roleBadge?: string;
}

export function TopHeader({
  mode,
  stateName,
  stateCode,
  hhxrArchiveUrl = "https://samadhaan-os-689729715473.asia-south1.run.app/?folderId=16YSn61pYlR5i7vYF1UMlpXrOTZO3AJg1",
  pcTrackerUrl,
  spmTrackerUrl,
  lastSyncLabel = "just now",
  isSyncing = false,
  onSync,
  roleBadge,
}: TopHeaderProps) {
  const { data: session } = useSession();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const effectiveBadge =
    roleBadge ||
    (mode === "pm"
      ? "PROJECT MANAGER (PM)"
      : `SPM & M&E (${(stateName || stateCode || "STATE").toUpperCase()})`);

  const displayName = session?.user?.name || (mode === "pm" ? "Project Manager" : "SPM / M&E Officer");
  const displayEmail = session?.user?.email || "";

  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-[#E2E8F0] shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Left: Full Unclipped MoHFW / Alliance India Brand Title */}
        <Link
          href={mode === "pm" ? "/dashboard/pm" : `/dashboard/${stateCode || "MP"}`}
          className="flex items-center gap-3 shrink-0"
        >
          <div className="w-10 h-10 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
            <Image
              src="/logo.png"
              alt="MoHFW & India HIV/AIDS Alliance"
              width={34}
              height={34}
              className="object-contain"
            />
          </div>
          <div>
            <div className="text-[15px] font-bold tracking-tight text-[#0F3A68] leading-tight whitespace-nowrap">
              SAMADHAAN OS • HHXR
            </div>
            <div className="text-[11px] text-slate-500 leading-tight whitespace-nowrap hidden sm:block">
              National TB Elimination Programme • Multi-State Follow-Up &amp; ART Linkage System
            </div>
          </div>
        </Link>

        {/* Right: Minimal Controls Only (Bell + Consolidated Profile Dropdown) */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Notifications"
            className="h-9 w-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-500 transition"
          >
            <Bell className="w-4 h-4" />
          </button>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label="Account and Sheets menu"
              className={`h-9 px-2.5 rounded-lg border flex items-center gap-1.5 text-slate-700 transition ${
                open
                  ? "border-[#0F3A68] bg-slate-50"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <UserCircle2 className="w-4 h-4 text-[#0F3A68]" />
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 transition-transform ${
                  open ? "rotate-180" : ""
                }`}
              />
            </button>

            {open && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-50"
              >
                {/* 1. Identity & Role Header */}
                <div className="px-3 py-2.5 bg-slate-50 rounded-lg">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {displayName}
                  </div>
                  {displayEmail && (
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {displayEmail}
                    </div>
                  )}
                  <span className="bg-[#1E3A8A] text-white text-[11px] font-semibold px-2.5 py-1 rounded-full inline-block mt-1.5 tracking-wide uppercase">
                    {effectiveBadge}
                  </span>
                </div>

                {/* 2. Google Sheets & Live Sync */}
                <div className="border-t border-slate-100 mt-2 pt-2 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-400 px-3 py-1 uppercase tracking-wider">
                    Google Sheets &amp; Sync
                  </div>

                  {mode === "pm" ? (
                    <a
                      href={hhxrArchiveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      role="menuitem"
                      onClick={() => setOpen(false)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <FolderOpen className="w-4 h-4 text-[#0F3A68] shrink-0" />
                        <span className="truncate">Open HHXR Archive (Drive)</span>
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </a>
                  ) : (
                    <>
                      {pcTrackerUrl && (
                        <a
                          href={pcTrackerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          role="menuitem"
                          onClick={() => setOpen(false)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <FileSpreadsheet className="w-4 h-4 text-[#15803D] shrink-0" />
                            <span className="truncate">
                              Open {stateCode || ""} PC Tracker (Sheets)
                            </span>
                          </span>
                          <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        </a>
                      )}
                      {spmTrackerUrl && (
                        <a
                          href={spmTrackerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          role="menuitem"
                          onClick={() => setOpen(false)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <FileSpreadsheet className="w-4 h-4 text-[#15803D] shrink-0" />
                            <span className="truncate">
                              Open {stateCode || ""} SPM &amp; M&amp;E Tracker (Sheets)
                            </span>
                          </span>
                          <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        </a>
                      )}
                    </>
                  )}

                  {onSync && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isSyncing}
                      onClick={() => onSync()}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition"
                    >
                      <span className="inline-flex items-center gap-2">
                        <RefreshCw
                          className={`w-4 h-4 text-slate-600 shrink-0 ${
                            isSyncing ? "animate-spin" : ""
                          }`}
                        />
                        <span>
                          {isSyncing ? "Syncing live sheets…" : "Sync Live Sheets"}
                        </span>
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-semibold text-slate-500 whitespace-nowrap">
                        {lastSyncLabel}
                      </span>
                    </button>
                  )}
                </div>

                {/* 3. Account Footer */}
                <div className="border-t border-slate-100 mt-2 pt-2">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => signOut({ callbackUrl: "/login" })}
                    className="w-full flex items-center gap-2 text-rose-600 hover:bg-rose-50 rounded-lg px-3 py-2 text-sm font-medium transition"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
