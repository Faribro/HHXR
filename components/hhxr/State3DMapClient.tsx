"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Compass, Layers, RotateCcw } from "lucide-react";
import type { StateMapNode } from "@/lib/stateMapModel";

interface MapApiResponse {
  ok: boolean;
  year: number;
  role: string | null;
  nodes: StateMapNode[];
}

export function State3DMapClient() {
  const [nodes, setNodes] = useState<StateMapNode[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<StateMapNode | null>(null);
  const [rotX, setRotX] = useState(52);
  const [rotZ, setRotZ] = useState(-18);
  const [zoom, setZoom] = useState(1);
  const dragRef = useRef<{ x: number; y: number; rx: number; rz: number } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/map/summary?year=2026", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as MapApiResponse;
      })
      .then((data) => {
        if (!active) return;
        setNodes(data.nodes || []);
        setRole(data.role || null);
        if (data.nodes && data.nodes.length > 0) {
          setSelected(data.nodes[0]);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load map data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const maxScreened = useMemo(
    () => Math.max(1, ...nodes.map((n) => n.screened)),
    [nodes]
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { x: e.clientX, y: e.clientY, rx: rotX, rz: rotZ };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setRotZ(Math.max(-65, Math.min(65, dragRef.current.rz + dx * 0.25)));
    setRotX(Math.max(15, Math.min(72, dragRef.current.rx - dy * 0.2)));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <div className="bg-[#FFF8E6] border-b-2 border-[#0F172A] px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={role === "PM" ? "/dashboard/pm" : nodes[0] ? `/dashboard/${nodes[0].code}` : "/login"}
            className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] shadow-[2px_2px_0_#0F172A] hover:bg-neutral-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back
          </Link>
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[#1E3A8A] shrink-0" aria-hidden="true" />
            <h1 className="text-xs sm:text-sm font-extrabold uppercase tracking-[0.05em] truncate">
              3D State & Facility Scope Map
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex border border-[#0F172A] bg-white px-2 py-0.5 text-[10.5px] font-bold uppercase tabular-nums">
            {nodes.length} {nodes.length === 1 ? "State" : "States"} Authorized
          </span>
          <button
            type="button"
            onClick={() => {
              setRotX(52);
              setRotZ(-18);
              setZoom(1);
            }}
            className="inline-flex items-center gap-1 border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 text-[11px] font-bold uppercase shadow-[2px_2px_0_#0F172A] hover:bg-neutral-100 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Reset View
          </button>
        </div>
      </div>

      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        {/* Interactive Offline-Safe Isometric 3D Map Plane */}
        <section className="relative bg-white border-2 border-[#0F172A] shadow-[4px_4px_0_#0F172A] overflow-hidden min-h-[500px] flex flex-col">
          <div className="px-3.5 py-2 border-b border-[#0F172A] bg-[#FAF6EC] flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.04em]">
            <span className="inline-flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[#1E3A8A]" aria-hidden="true" />
              Drag to orbit · Offline WebGL-Free 3D Projection
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.1).toFixed(2))))}
                className="w-6 h-6 border border-[#0F172A] bg-white font-mono cursor-pointer hover:bg-neutral-100"
                aria-label="Zoom out"
              >
                -
              </button>
              <span className="px-1.5 tabular-nums font-mono">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
                className="w-6 h-6 border border-[#0F172A] bg-white font-mono cursor-pointer hover:bg-neutral-100"
                aria-label="Zoom in"
              >
                +
              </button>
            </div>
          </div>

          <div
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            className="flex-1 flex items-center justify-center bg-[radial-gradient(circle_at_50%_35%,#EEF2FF_0%,#F8FAFC_70%)] cursor-grab active:cursor-grabbing select-none p-6"
            style={{ perspective: "1100px" }}
          >
            {loading ? (
              <div className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600">
                Loading authorized state nodes...
              </div>
            ) : error ? (
              <div className="border-[1.5px] border-[#E11D48] bg-[#FFF1F2] px-4 py-3 text-xs font-bold text-[#9F1239]">
                Unable to load 3D map ({error})
              </div>
            ) : (
              <div
                className="relative w-[420px] h-[420px] sm:w-[480px] sm:h-[480px] border-2 border-[#0F172A] bg-[#FAF6EC]/90 shadow-[12px_18px_0_rgba(15,23,42,0.16)] transition-transform duration-75"
                style={{
                  transformStyle: "preserve-3d",
                  transform: `scale(${zoom}) rotateX(${rotX}deg) rotateZ(${rotZ}deg)`,
                  backgroundImage:
                    "linear-gradient(to right, rgba(15,23,42,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.08) 1px, transparent 1px)",
                  backgroundSize: "36px 36px",
                }}
              >
                {nodes.map((node) => {
                  const barHeight = Math.max(18, Math.round((node.screened / maxScreened) * 145));
                  const isSel = selected?.code === node.code;
                  return (
                    <button
                      key={node.code}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected(node);
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]"
                      style={{
                        left: `${node.x}%`,
                        top: `${node.y}%`,
                        transformStyle: "preserve-3d",
                      }}
                      aria-label={`${node.name}: ${node.screened} screened`}
                    >
                      <div
                        className="relative w-7 border-[1.5px] border-[#0F172A] transition-all"
                        style={{
                          height: `${barHeight}px`,
                          backgroundColor: node.accentHex,
                          transformOrigin: "bottom center",
                          transform: `rotateX(-90deg) translateY(0px) ${isSel ? "scale(1.12)" : ""}`,
                          boxShadow: isSel ? "0 0 0 2px #FACC15" : "2px 2px 0 rgba(15,23,42,0.35)",
                        }}
                      >
                        <span
                          className="absolute -top-6 left-1/2 -translate-x-1/2 px-1 py-0.5 border border-[#0F172A] bg-white text-[9.5px] font-extrabold text-[#0F172A] whitespace-nowrap"
                          style={{ transform: "rotateZ(0deg)" }}
                        >
                          {node.code}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right Side Scoped Inspector */}
        <aside className="bg-white border-2 border-[#0F172A] shadow-[4px_4px_0_#0F172A] flex flex-col">
          <div className="px-4 py-3 border-b-2 border-[#0F172A] bg-[#FFF8E6] text-xs font-extrabold uppercase tracking-[0.06em]">
            Authorized State Details
          </div>
          {selected ? (
            <div className="p-4 space-y-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">
                  Selected Scope
                </div>
                <div className="text-lg font-extrabold text-[#0F172A]">
                  {selected.name} ({selected.code})
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="border-[1.5px] border-[#0F172A] bg-[#EFF6FF] p-2.5 flex items-center justify-between">
                  <span className="font-bold uppercase">Screened</span>
                  <span className="font-mono font-extrabold text-sm tabular-nums">
                    {selected.screened.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="border-[1.5px] border-[#0F172A] bg-[#FEF9C3] p-2.5 flex items-center justify-between">
                  <span className="font-bold uppercase">Pending Follow-Up</span>
                  <span className="font-mono font-extrabold text-sm tabular-nums">
                    {selected.pending.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="border-[1.5px] border-[#0F172A] bg-[#FFE4E6] p-2.5 flex items-center justify-between">
                  <span className="font-bold uppercase">Diagnosed</span>
                  <span className="font-mono font-extrabold text-sm tabular-nums">
                    {selected.diagnosed.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
              <Link
                href={`/dashboard/${selected.code}`}
                className="w-full h-9 inline-flex items-center justify-center border-[1.5px] border-[#0F172A] bg-[#0F172A] text-white text-xs font-bold uppercase tracking-[0.06em] shadow-[2px_2px_0_#94A3B8] hover:bg-[#1E3A8A]"
              >
                Open {selected.code} Workspace →
              </Link>
            </div>
          ) : (
            <div className="p-4 text-xs text-slate-500">Select an extruded state bar to inspect.</div>
          )}

          <div className="mt-auto border-t border-[#0F172A]/20 p-3 space-y-1 max-h-56 overflow-y-auto">
            {nodes.map((n) => (
              <button
                key={n.code}
                type="button"
                onClick={() => setSelected(n)}
                className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between border cursor-pointer ${
                  selected?.code === n.code
                    ? "border-[#0F172A] bg-[#FFF8E6] font-bold"
                    : "border-transparent hover:bg-slate-100"
                }`}
              >
                <span>
                  {n.name} ({n.code})
                </span>
                <span className="font-mono tabular-nums text-[11px]">
                  {n.screened.toLocaleString("en-IN")}
                </span>
              </button>
            ))}
          </div>
        </aside>
      </main>
    </div>
  );
}
