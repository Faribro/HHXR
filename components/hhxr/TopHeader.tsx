"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import {
  ArrowRight,
  Bell,
  ChevronDown,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Globe,
  LogOut,
  RefreshCw,
  UserCircle2,
} from "lucide-react";
import type { ScopedNotificationItem } from "@/lib/monthNav";
import {
  formatHeaderRouteContext,
  formatUtilityRoleLabel,
  useScrollHeader,
} from "@/lib/useScrollHeader";
import {
  canShowMedicalFilesButton,
  createSessionProbeTracker,
  resolveEffectiveHeaderRole,
} from "@/lib/auth/headerSessionGuard";
import { AnimatedVisionEye } from "./AnimatedVisionEye";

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
  userRole?: string | null;
  notifications?: readonly ScopedNotificationItem[];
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
  userRole,
  notifications = [],
}: TopHeaderProps) {
  const pathname = usePathname();
  const { data: session, status: sessionStatus } = useSession();
  const [open, setOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [probedRole, setProbedRole] = useState<string | null>(null);
  const utilityRef = useRef<HTMLDivElement>(null);
  const probeTrackerRef = useRef(createSessionProbeTracker(null));

  const { isCompact, progress } = useScrollHeader(open || bellOpen);

  const sessionEmail = session?.user?.email || "";
  const sessionRole = session?.user?.role || null;

  // Guard against stale pre-login SessionProvider cache (e.g. immediately after OTP login)
  useEffect(() => {
    if (sessionRole) {
      probeTrackerRef.current.reset();
      setProbedRole(sessionRole);
      return;
    }

    const controller = new AbortController();
    const ticket = probeTrackerRef.current.begin();

    fetch("/api/auth/session", {
      method: "GET",
      cache: "no-store",
      credentials: "include",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (controller.signal.aborted || !ticket.isCurrent()) return;
        let role: string | null = null;
        let email: string | null = null;
        if (res.ok) {
          const body = (await res.json().catch(() => null)) as
            | { user?: { role?: string; email?: string } }
            | null;
          role = typeof body?.user?.role === "string" ? body.user.role : null;
          email = typeof body?.user?.email === "string" ? body.user.email : null;
        }
        const committed = probeTrackerRef.current.commit(ticket.seq, {
          status: res.status,
          role,
          email,
        });
        if (committed.applied) {
          setProbedRole(committed.role);
        }
      })
      .catch(() => {
        // Ignore aborted or transient offline errors; never clear a verified server role
      });

    return () => {
      controller.abort();
    };
  }, [sessionEmail, sessionRole, sessionStatus]);

  const effectiveRole = resolveEffectiveHeaderRole({
    sessionRole,
    probedRole,
    serverRole: userRole,
  });
  const isPmUser = canShowMedicalFilesButton(effectiveRole);
  const isVisionActive = pathname.startsWith("/vision");
  const isMapActive = pathname.startsWith("/dashboard/map");
  const mapScopeTooltip = isPmUser
    ? "Open 3D GIS Map — All 8 States"
    : `Open 3D GIS Map — ${stateName || stateCode || "Assigned State"}`;
  const effectiveBadge =
    roleBadge ||
    (mode === "pm"
      ? "PROGRAM MANAGER (PM)"
      : isPmUser
      ? `PROGRAM MANAGER (${(stateName || stateCode || "STATE").toUpperCase()})`
      : `SPM & M&E (${(stateName || stateCode || "STATE").toUpperCase()})`);

  const utilityRoleLabel = formatUtilityRoleLabel(mode, effectiveRole || undefined, stateCode);
  const routeContext = formatHeaderRouteContext(pathname, { stateName, stateCode });

  const displayName =
    session?.user?.name || (mode === "pm" ? "Program Manager" : "SPM / M&E Officer");
  const displayEmail = session?.user?.email || "";

  useEffect(() => {
    if (!open && !bellOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (utilityRef.current && !utilityRef.current.contains(e.target as Node)) {
        setOpen(false);
        setBellOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setBellOpen(false);
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, bellOpen]);

  return (
    <header
      data-compact={isCompact ? "true" : "false"}
      className={`sticky top-0 z-40 w-full border-b-[1.5px] border-[#0A0A0A] transition-[height,background-color,backdrop-filter] duration-200 ease-out motion-reduce:transition-none print:static print:h-14 print:bg-white ${
        isCompact ? "h-11 bg-white/95 backdrop-blur-md" : "h-14 bg-white"
      }`}
    >
      <div className="max-w-[1280px] xl:max-w-[1320px] mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
        {/* Left Compartment: Brand Lockup */}
        <Link
          href={mode === "pm" ? "/dashboard/pm" : `/dashboard/${stateCode || "MP"}`}
          className="flex items-center gap-3 shrink-0"
        >
          <div className="flex items-center justify-center shrink-0 overflow-hidden">
            <Image
              src="/logo.png"
              alt="India HIV/AIDS Alliance"
              width={44}
              height={44}
              priority
              className={`object-contain aspect-square transition-[height,width] duration-200 motion-reduce:transition-none ${
                isCompact ? "h-8 w-8" : "h-11 w-11"
              }`}
            />
          </div>
          <span
            className={`w-px bg-[#CBD5E1] shrink-0 transition-[height] duration-200 motion-reduce:transition-none ${
              isCompact ? "h-5" : "h-6"
            }`}
            aria-hidden="true"
          />
          <div className="flex items-center gap-2">
            <span
              className={`font-extrabold tracking-[0.03em] text-[#0F2942] leading-none whitespace-nowrap transition-[font-size] duration-200 motion-reduce:transition-none ${
                isCompact ? "text-[13.5px]" : "text-[15px]"
              }`}
            >
              SAMADHAAN
            </span>
            <span className="bg-[#0A0A0A] text-white rounded-[2px] px-1.5 py-0.5 text-[10.5px] font-extrabold tracking-[0.08em] leading-none whitespace-nowrap">
              HHXR
            </span>
          </div>
        </Link>

        {/* Center Compartment: Scroll-Revealed Route Context (Desktop md+) */}
        <div
          aria-hidden={!isCompact}
          className={`hidden md:flex min-w-0 flex-1 justify-center transition-all duration-200 ease-out motion-reduce:transition-none ${
            isCompact
              ? "opacity-100 translate-y-0"
              : "opacity-0 translate-y-1 pointer-events-none"
          }`}
        >
          <span className="font-mono text-[11px] font-bold tracking-[0.08em] text-[#0F172A]/85 uppercase truncate">
            {routeContext}
          </span>
        </div>

        {/* Right Compartment: Unified Swiss Segmented Utility Bar */}
        <div ref={utilityRef} className="relative flex items-center gap-2 sm:gap-3 shrink-0 print:hidden">
          {isPmUser && (
            <Link
              href="/vision"
              prefetch={true}
              aria-current={isVisionActive ? "page" : undefined}
              aria-label="Medical Files"
              title="Open Medical Files (File Transmitter)"
              data-testid="top-header-vision-btn"
              className={`group inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 rounded-[2px] border-[1.5px] border-[#0F172A] text-[11.5px] sm:text-[12.5px] font-bold tracking-[0.01em] transition-colors motion-reduce:transition-none shrink-0 whitespace-nowrap ${
                isCompact ? "h-7" : "h-9"
              } ${
                isVisionActive
                  ? "bg-[#0F172A] text-white shadow-none"
                  : "bg-[#EDE9FE] text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#DDD6FE] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0_#0F172A]"
              }`}
            >
              <AnimatedVisionEye active={isVisionActive} />
              <span>Medical Files</span>
            </Link>
          )}
          <Link
            href="/dashboard/map"
            prefetch={true}
            aria-current={isMapActive ? "page" : undefined}
            aria-label="3D GIS Map"
            title={mapScopeTooltip}
            data-testid="top-header-gis-map-btn"
            className={`group inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-[2px] border-[1.5px] border-[#0F172A] text-[11px] sm:text-[12px] font-extrabold tracking-[0.03em] transition-colors motion-reduce:transition-none shrink-0 whitespace-nowrap ${
              isCompact ? "h-7" : "h-9"
            } ${
              isMapActive
                ? "bg-[#0F172A] text-white shadow-none"
                : "bg-[#E0F2FE] text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#BAE6FD] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0_#0F172A]"
            }`}
          >
            <Globe className={isCompact ? "w-3.5 h-3.5 shrink-0" : "w-4 h-4 shrink-0"} aria-hidden="true" />
            <span className="hidden sm:inline">3D GIS MAP</span>
          </Link>
          <div
            className={`inline-flex items-stretch border-[1.5px] border-[#0A0A0A] rounded-[2px] bg-white divide-x divide-[#111111] overflow-hidden transition-[height] duration-200 ease-out motion-reduce:transition-none ${
              isCompact ? "h-7" : "h-9"
            }`}
          >
            {/* Segment 1: Notification Bell + Inline Crimson Square Count */}
            <button
              type="button"
              onClick={() => {
                setBellOpen((prev) => !prev);
                setOpen(false);
              }}
              aria-haspopup="menu"
              aria-expanded={bellOpen}
              aria-label={
                notifications.length > 0
                  ? `Notifications, ${notifications.length} pending actions`
                  : "Notifications, all linkages up to date"
              }
              className={`px-2.5 inline-flex items-center gap-1.5 transition-colors motion-reduce:transition-none cursor-pointer ${
                bellOpen
                  ? "bg-[#0A0A0A] text-white"
                  : "bg-white text-[#0A0A0A] hover:bg-neutral-100"
              }`}
            >
              <Bell className={isCompact ? "w-3.5 h-3.5" : "w-4 h-4"} />
              {notifications.length > 0 && (
                <span className="bg-[#DC2626] text-white rounded-[2px] px-1.5 py-0.5 text-[10.5px] font-extrabold tabular-nums leading-none">
                  {notifications.length > 99 ? "99+" : notifications.length}
                </span>
              )}
            </button>

            {/* Segment 2: Profile & Role */}
            <button
              type="button"
              onClick={() => {
                setOpen((prev) => !prev);
                setBellOpen(false);
              }}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label="Account and Sheets menu"
              className={`px-2.5 inline-flex items-center gap-1.5 transition-colors motion-reduce:transition-none cursor-pointer ${
                open
                  ? "bg-[#0A0A0A] text-white"
                  : "bg-white text-[#0A0A0A] hover:bg-neutral-100"
              }`}
            >
              <UserCircle2 className={isCompact ? "w-3.5 h-3.5" : "w-4 h-4"} />
              <span className="hidden sm:inline text-[11.5px] font-extrabold tracking-[0.04em] whitespace-nowrap leading-none">
                {utilityRoleLabel}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 motion-reduce:transition-none ${
                  open ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {/* Flat Swiss Notification Popover */}
          {bellOpen && (
            <div
              role="menu"
              aria-label="Pending clinical actions"
              className="absolute right-0 top-full mt-1.5 w-[340px] max-w-[calc(100vw-2rem)] max-h-[380px] overflow-y-auto bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] z-50"
            >
              <div className="px-3.5 py-2.5 border-b border-[#111111] flex items-center justify-between gap-2 bg-white sticky top-0">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#0A0A0A]">
                  Pending Clinical Actions
                </span>
                <span className="text-[11px] font-bold tabular-nums text-neutral-500">
                  {notifications.length}
                </span>
              </div>

              {notifications.length === 0 ? (
                <div className="px-3.5 py-6 text-center text-xs font-medium text-neutral-600">
                  All clinical linkages up to date.
                </div>
              ) : (
                <div className="divide-y divide-neutral-200">
                  {notifications.map((item) => (
                    <Link
                      key={item.id}
                      href={item.href}
                      role="menuitem"
                      onClick={() => setBellOpen(false)}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-[#0A0A0A] hover:bg-neutral-100 transition-colors"
                    >
                      <span className="leading-snug tabular-nums">{item.label}</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 shrink-0 text-[#0A0A0A]"
                        aria-hidden="true"
                      />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Flat Swiss Profile Dropdown Popover */}
          {open && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1.5 w-80 max-w-[calc(100vw-2rem)] bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] p-2 z-50"
            >
              {/* 1. Identity & Role Header */}
              <div className="px-3 py-2.5 bg-neutral-50 border border-neutral-200 rounded-[2px]">
                {mode === "pm" ? (
                  <div className="text-sm font-bold text-[#0A0A0A] truncate">
                    Program Manager
                  </div>
                ) : (
                  <span className="bg-[#0A0A0A] text-white text-[10.5px] font-bold px-2 py-0.5 rounded-[2px] inline-block tracking-[0.06em] uppercase">
                    {effectiveBadge}
                  </span>
                )}
              </div>

              {/* 2. Google Sheets & Live Sync */}
              <div className="border-t border-neutral-200 mt-2 pt-2 space-y-1">
                <div className="text-[10.5px] font-bold text-neutral-500 px-3 py-1 uppercase tracking-[0.08em]">
                  Google Sheets &amp; Sync
                </div>

                {mode === "pm" ? (
                  <a
                    href={hhxrArchiveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[2px] text-xs font-semibold text-[#0A0A0A] hover:bg-neutral-100 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <FolderOpen className="w-4 h-4 text-[#0F2942] shrink-0" />
                      <span className="truncate">Open HHXR Archive (Drive)</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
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
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[2px] text-xs font-semibold text-[#0A0A0A] hover:bg-neutral-100 transition-colors"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <FileSpreadsheet className="w-4 h-4 text-[#15803D] shrink-0" />
                          <span className="truncate">
                            Open {stateCode || ""} PC Tracker (Sheets)
                          </span>
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      </a>
                    )}
                    {spmTrackerUrl && (
                      <a
                        href={spmTrackerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        role="menuitem"
                        onClick={() => setOpen(false)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[2px] text-xs font-semibold text-[#0A0A0A] hover:bg-neutral-100 transition-colors"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <FileSpreadsheet className="w-4 h-4 text-[#15803D] shrink-0" />
                          <span className="truncate">
                            Open {stateCode || ""} SPM &amp; M&amp;E Tracker (Sheets)
                          </span>
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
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
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[2px] text-xs font-semibold text-[#0A0A0A] hover:bg-neutral-100 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <RefreshCw
                        className={`w-4 h-4 text-[#0A0A0A] shrink-0 ${
                          isSyncing ? "animate-spin" : ""
                        }`}
                      />
                      <span>
                        {isSyncing ? "Syncing live sheets…" : "Sync Live Sheets"}
                      </span>
                    </span>
                    <span className="px-2 py-0.5 rounded-[2px] border border-neutral-300 bg-neutral-100 text-[10px] font-bold text-neutral-600 whitespace-nowrap tabular-nums">
                      {lastSyncLabel}
                    </span>
                  </button>
                )}
              </div>

              {/* 3. Account Footer */}
              <div className="border-t border-neutral-200 mt-2 pt-2">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => signOut({ callbackUrl: "/login" })}
                  className="w-full flex items-center gap-2 text-rose-700 hover:bg-rose-50 rounded-[2px] px-3 py-2 text-xs font-bold transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Scroll Progress Hairline (GPU-only scaleX) */}
      <div
        aria-hidden="true"
        style={{
          transform: `scaleX(${progress})`,
          opacity: isCompact && progress > 0.01 ? 1 : 0,
        }}
        className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#1E3A8A] origin-left pointer-events-none transition-opacity duration-150 motion-reduce:transition-none print:hidden"
      />
    </header>
  );
}
