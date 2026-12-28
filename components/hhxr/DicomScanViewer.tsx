"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dicomParser from "dicom-parser";
import {
  Download,
  ExternalLink,
  FileText,
  FlipHorizontal2,
  RefreshCw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ResolvedMediaMatch } from "@/lib/inmateMediaResolver";

type PresetKey = "auto" | "lung" | "soft" | "contrast";

interface DicomScanViewerProps {
  stateCode: string;
  inmateId: string;
  date?: string;
  facility?: string;
  initialMatches: ResolvedMediaMatch[];
  hasPdf: boolean;
}

function getWindowPreset(
  preset: PresetKey,
  autoCenter: number,
  autoWidth: number
): { center: number; width: number } {
  if (preset === "lung") return { center: autoCenter * 0.85, width: Math.max(1, autoWidth * 0.9) };
  if (preset === "soft") return { center: autoCenter * 1.1, width: Math.max(1, autoWidth * 1.35) };
  if (preset === "contrast") return { center: autoCenter, width: Math.max(1, autoWidth * 0.55) };
  return { center: autoCenter, width: Math.max(1, autoWidth) };
}

export function DicomScanViewer({
  stateCode,
  inmateId,
  date,
  facility,
  initialMatches,
  hasPdf,
}: DicomScanViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [matches, setMatches] = useState<ResolvedMediaMatch[]>(initialMatches);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(initialMatches.length > 0);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [preset, setPreset] = useState<PresetKey>("auto");
  const [inverted, setInverted] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const parsedRef = useRef<{
    rows: number;
    cols: number;
    pixels: Float32Array;
    isMono1: boolean;
    autoCenter: number;
    autoWidth: number;
  } | null>(null);
  const encapImgRef = useRef<HTMLImageElement | null>(null);

  const activeMatch = matches[activeIndex] || null;
  const queryTail = new URLSearchParams();
  if (date) queryTail.set("date", date);
  if (facility) queryTail.set("facility", facility);
  const qsStr = queryTail.toString();

  const reportHref = `/viewer/report/${encodeURIComponent(stateCode)}/${encodeURIComponent(inmateId)}${
    qsStr ? `?${qsStr}` : ""
  }`;
  const downloadHref = activeMatch
    ? `/api/media/inmate/${encodeURIComponent(stateCode)}/${encodeURIComponent(inmateId)}/dcm?fileId=${encodeURIComponent(activeMatch.fileId)}&download=1${qsStr ? `&${qsStr}` : ""}`
    : "#";

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (encapImgRef.current) {
      const img = encapImgRef.current;
      canvas.width = img.naturalWidth || 512;
      canvas.height = img.naturalHeight || 512;
      ctx.filter = `${inverted ? "invert(1)" : ""} ${
        preset === "contrast" ? "contrast(1.35)" : preset === "soft" ? "contrast(0.85)" : ""
      }`.trim() || "none";
      ctx.drawImage(img, 0, 0);
      ctx.filter = "none";
      return;
    }

    const p = parsedRef.current;
    if (!p) return;
    canvas.width = p.cols;
    canvas.height = p.rows;
    const imgData = ctx.createImageData(p.cols, p.rows);
    const out = imgData.data;

    const { center, width } = getWindowPreset(preset, p.autoCenter, p.autoWidth);
    const low = center - width / 2;
    const invScale = 255 / Math.max(1, width);
    const flip = p.isMono1 !== inverted;

    for (let i = 0; i < p.pixels.length; i += 1) {
      let v = (p.pixels[i] - low) * invScale;
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      if (flip) v = 255 - v;
      const b = v | 0;
      const o = i * 4;
      out[o] = b;
      out[o + 1] = b;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }, [inverted, preset]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  useEffect(() => {
    if (!activeMatch) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    parsedRef.current = null;
    encapImgRef.current = null;

    const url = `/api/media/inmate/${encodeURIComponent(stateCode)}/${encodeURIComponent(inmateId)}/dcm?fileId=${encodeURIComponent(activeMatch.fileId)}${qsStr ? `&${qsStr}` : ""}`;

    (async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) {
          throw new Error(`Unable to stream scan (HTTP ${res.status})`);
        }
        const buf = await res.arrayBuffer();
        if (cancelled) return;
        const bytes = new Uint8Array(buf);
        const dataSet = dicomParser.parseDicom(bytes);

        const rows = dataSet.uint16("x00280010") || 0;
        const cols = dataSet.uint16("x00280011") || 0;
        const bitsAllocated = dataSet.uint16("x00280100") || 16;
        const pixelRep = dataSet.uint16("x00280103") || 0;
        const photometric = (dataSet.string("x00280004") || "MONOCHROME2").trim().toUpperCase();
        const slope = Number(dataSet.floatString("x00281053") || "1") || 1;
        const intercept = Number(dataSet.floatString("x00281052") || "0") || 0;
        const pixelEl = dataSet.elements.x7fe00010;

        if (!pixelEl) {
          throw new Error("DICOM file contains no pixel data element.");
        }

        // Handle encapsulated compressed JPEG/PNG pixel frames
        if (pixelEl.encapsulatedPixelData) {
          const frameBytes = dicomParser.readEncapsulatedPixelDataFromFragments(
            dataSet,
            pixelEl,
            0
          );
          const blob = new Blob([new Uint8Array(frameBytes)], { type: "image/jpeg" });
          const objUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            if (!cancelled) {
              encapImgRef.current = img;
              drawCanvas();
              setLoading(false);
            }
            URL.revokeObjectURL(objUrl);
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            if (!cancelled) {
              setError("Compressed DICOM frame could not be decoded in browser. Use Download .dcm.");
              setLoading(false);
            }
          };
          img.src = objUrl;
          return;
        }

        const totalPx = rows * cols;
        if (!rows || !cols || totalPx <= 0) {
          throw new Error("Invalid DICOM image dimensions.");
        }

        const pixels = new Float32Array(totalPx);
        const offset = pixelEl.dataOffset;
        let minVal = Infinity;
        let maxVal = -Infinity;

        if (bitsAllocated === 8) {
          for (let i = 0; i < totalPx; i += 1) {
            const raw = bytes[offset + i] || 0;
            const val = raw * slope + intercept;
            pixels[i] = val;
            if (val < minVal) minVal = val;
            if (val > maxVal) maxVal = val;
          }
        } else {
          const view = new DataView(buf, offset, Math.min(totalPx * 2, buf.byteLength - offset));
          const isSigned = pixelRep === 1;
          for (let i = 0; i < totalPx; i += 1) {
            if (i * 2 + 1 >= view.byteLength) break;
            const raw = isSigned ? view.getInt16(i * 2, true) : view.getUint16(i * 2, true);
            const val = raw * slope + intercept;
            pixels[i] = val;
            if (val < minVal) minVal = val;
            if (val > maxVal) maxVal = val;
          }
        }

        const wcTag = dataSet.floatString("x00281050");
        const wwTag = dataSet.floatString("x00281051");
        const autoCenter =
          wcTag !== undefined && Number.isFinite(Number(wcTag))
            ? Number(wcTag)
            : (minVal + maxVal) / 2;
        const autoWidth =
          wwTag !== undefined && Number.isFinite(Number(wwTag)) && Number(wwTag) > 0
            ? Number(wwTag)
            : Math.max(1, maxVal - minVal);

        parsedRef.current = {
          rows,
          cols,
          pixels,
          isMono1: photometric === "MONOCHROME1",
          autoCenter,
          autoWidth,
        };
        drawCanvas();
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to decode DICOM scan.");
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeMatch, drawCanvas, inmateId, qsStr, retryCount, stateCode]);

  const handleRetryStatus = async () => {
    setLoading(true);
    setError(null);
    const res = await fetch(
      `/api/media/inmate/${encodeURIComponent(stateCode)}/${encodeURIComponent(inmateId)}/status${qsStr ? `?${qsStr}` : ""}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const json = (await res.json()) as { dcm: { matches: ResolvedMediaMatch[] } };
      setMatches(json.dcm.matches || []);
      setActiveIndex(0);
      setRetryCount((c) => c + 1);
    } else {
      setError(`Retry failed (HTTP ${res.status})`);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0F172A] text-white">
      {/* Slim Dark-Slate Swiss Toolbar */}
      <header className="border-b-2 border-[#334155] bg-[#0B1220] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span className="bg-white text-[#0F172A] px-2 py-0.5 text-[10.5px] font-mono font-extrabold tracking-[0.06em]">
            {stateCode}
          </span>
          <span className="font-mono text-sm font-extrabold tracking-tight text-white">
            {inmateId}
          </span>
          {facility && (
            <span className="text-xs font-medium text-slate-400 truncate">
              {facility}
            </span>
          )}
          {activeMatch && (
            <span className="text-[11px] font-mono text-emerald-300 truncate max-w-[260px]">
              {activeMatch.fileName}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {matches.length > 1 && (
            <select
              aria-label="Select scan"
              value={activeIndex}
              onChange={(e) => setActiveIndex(Number(e.target.value))}
              className="border border-slate-600 bg-slate-800 px-2 py-1 text-xs font-mono text-white"
            >
              {matches.map((m, i) => (
                <option key={m.fileId} value={i}>
                  Scan {i + 1}: {m.fileName}
                </option>
              ))}
            </select>
          )}

          {(["auto", "lung", "soft", "contrast"] as PresetKey[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setPreset(k)}
              className={`border px-2.5 py-1 font-bold uppercase text-[10.5px] transition ${
                preset === k
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                  : "border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {k}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setInverted((v) => !v)}
            title="Invert"
            className={`border px-2 py-1 inline-flex items-center gap-1 ${
              inverted
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            Invert
          </button>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            title="Zoom out"
            className="border border-slate-700 bg-slate-800 px-2 py-1 hover:bg-slate-700"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] w-11 text-center tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            title="Zoom in"
            className="border border-slate-700 bg-slate-800 px-2 py-1 hover:bg-slate-700"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="Rotate 90°"
            className="border border-slate-700 bg-slate-800 px-2 py-1 hover:bg-slate-700"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setPreset("auto");
              setInverted(false);
              setZoom(1);
              setRotation(0);
            }}
            className="border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-bold hover:bg-slate-700"
          >
            Reset
          </button>

          {activeMatch && (
            <a
              href={downloadHref}
              className="border border-emerald-500 bg-emerald-600/20 px-2.5 py-1 font-bold text-emerald-200 inline-flex items-center gap-1 hover:bg-emerald-600/30"
            >
              <Download className="w-3.5 h-3.5" />
              .dcm
            </a>
          )}

          {hasPdf && (
            <a
              href={reportHref}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-rose-400 bg-rose-500/20 px-2.5 py-1 font-bold text-rose-200 inline-flex items-center gap-1 hover:bg-rose-500/30"
            >
              <FileText className="w-3.5 h-3.5" />
              Open Report (.pdf)
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </header>

      {/* Main Viewport */}
      <main className="flex-1 flex items-center justify-center overflow-auto p-6">
        {!activeMatch ? (
          <div className="max-w-lg w-full border-2 border-[#0F172A] bg-[#FFF8E6] text-[#0F172A] shadow-[4px_4px_0_#0F172A] p-6">
            <h1 className="text-sm font-extrabold uppercase tracking-[0.06em]">
              Screening Scan Not Found in Archive
            </h1>
            <p className="mt-2 text-xs font-medium text-[#334155]">
              No matching <code className="font-mono font-bold">.dcm</code> file was located for{" "}
              <strong className="font-mono">{inmateId}</strong> ({stateCode})
              {date ? ` on ${date}` : ""}. Ensure the archive snapshot has finished indexing.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRetryStatus}
                className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-white px-3 py-1.5 text-xs font-bold shadow-[2px_2px_0_#0F172A] hover:bg-[#FEF3C7]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Drive Search
              </button>
              {hasPdf && (
                <a
                  href={reportHref}
                  className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-[#FFE4E6] px-3 py-1.5 text-xs font-bold text-[#9F1239] shadow-[2px_2px_0_#0F172A]"
                >
                  Open Report (.pdf)
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="relative flex items-center justify-center">
            {loading && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0F172A]/80 text-sm font-mono font-bold text-emerald-300">
                Loading DICOM Scan…
              </div>
            )}
            {error && (
              <div className="border-2 border-rose-500 bg-rose-950/90 p-5 text-xs text-rose-200 max-w-md">
                {error}
              </div>
            )}
            <canvas
              ref={canvasRef}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: "center center",
                maxHeight: "calc(100vh - 108px)",
                maxWidth: "96vw",
              }}
              className="transition-transform duration-150 bg-black"
            />
          </div>
        )}
      </main>
    </div>
  );
}
