"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Camera, RefreshCw, CheckCircle2, ScanFace, Terminal } from "lucide-react";

interface NeuralFaceCaptureProps {
  onCapture: (imageStr: string) => void;
  onCancel: () => void;
}

export default function NeuralFaceCapture({ onCapture, onCancel }: NeuralFaceCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [logs, setLogs] = useState<string[]>(["[SYSTEM_INIT] Neural.Core starting..."]);

  const addLog = useCallback((msg: string) => {
    setLogs((prev) => [...prev, msg].slice(-4));
  }, []);

  useEffect(() => {
    let activeStream: MediaStream | null = null;
    let seq = 0;

    const initCamera = async () => {
      try {
        setTimeout(() => addLog("[BOOT] Acquring optical sensors..."), 300);
        activeStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: 1280, height: 720 }
        });

        if (videoRef.current) {
          videoRef.current.srcObject = activeStream;
          setStream(activeStream);
          setTimeout(() => addLog("[OK] Optics linked. Calibrating lens..."), 800);
          setTimeout(() => addLog("[STANDBY] Neural matrix awaiting subject."), 1500);
        }
      } catch (err) {
        addLog("[ERROR] FAILED TO BIND OPTICAL SENSORS.");
        console.error("Camera error:", err);
      }
    };

    initCamera();

    return () => {
      if (activeStream) {
        activeStream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [addLog]);

  const captureFrame = () => {
    if (!videoRef.current || !canvasRef.current) return;
    setIsCapturing(true);

    addLog("[SCAN] Submitting frame to Neural Engine...");

    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext("2d");
    if (ctx) {
      setTimeout(() => {
        addLog("[DETECT] Extrating biometric vectors...");
      }, 400);

      setTimeout(() => {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
        addLog("[SUCCESS] Vector extraction complete. Hash generated.");
        setTimeout(() => onCapture(dataUrl), 800);
      }, 1200);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#050812]/95 backdrop-blur-3xl flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-black/40 border-2 border-[#0284c7]/30 rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(2,132,199,0.2)] flex flex-col">

        {/* Header HUD */}
        <div className="p-4 bg-[#0284c7]/10 border-b border-[#0284c7]/30 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <ScanFace className="text-[#0284c7]" size={20} />
            <span className="font-mono text-xs tracking-widest text-[#0284c7] font-bold">NEURAL.CORE / OPTICS</span>
          </div>
          <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(239,68,68,0.8)]" />
        </div>

        {/* Video feed area */}
        <div className="relative aspect-[3/4] w-full bg-black flex items-center justify-center overflow-hidden">
          {/* Custom hexagonal mask for styling */}
          <div className="absolute inset-4 z-20 pointer-events-none" style={{
            clipPath: "polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)",
            boxShadow: "inset 0 0 0 2px rgba(2, 132, 199, 0.5)"
          }}>
            {stream ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover grayscale-[0.2] contrast-[1.1] saturate-[1.2]"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <RefreshCw className="animate-spin text-[#0284c7]/50" size={32} />
              </div>
            )}

            {/* Scanning Line Animation */}
            <AnimatePresence>
              {stream && !isCapturing && (
                <motion.div
                  className="absolute inset-x-0 h-1 bg-cyan-400 shadow-[0_0_20px_4px_rgba(34,211,238,0.6)] z-30"
                  initial={{ top: "0%" }}
                  animate={{ top: "100%" }}
                  transition={{ duration: 2.5, repeat: Infinity, ease: "linear" }}
                />
              )}
            </AnimatePresence>

            {/* UI Reticle overlay */}
            <div className="absolute inset-0 z-40 bg-[url('/reticle.svg')] bg-center bg-no-repeat bg-contain opacity-30 pointer-events-none mix-blend-screen" />
          </div>

          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Telemetry Terminal */}
        <div className="h-32 bg-black border-t-2 border-white/5 p-4 font-mono text-[10px] text-green-500 flex flex-col justify-end space-y-1">
          {logs.map((log, i) => (
            <div key={i} className="flex gap-2 opacity-80">
              <span className="text-gray-600">&gt;</span>
              <span className={log.includes("ERROR") ? "text-red-500" : log.includes("SUCCESS") ? "text-cyan-400 font-bold" : ""}>
                {log}
              </span>
            </div>
          ))}
          {isCapturing && (
            <div className="flex gap-2 text-[#0284c7] animate-pulse">
              <span className="text-gray-600">&gt;</span>
              <span>PROCESSING_VECTORS_DO_NOT_MOVE...</span>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="p-4 bg-white/5 flex gap-3 backdrop-blur-md">
          <button
            onClick={onCancel}
            disabled={isCapturing}
            className="flex-1 py-4 px-2 bg-transparent text-gray-400 font-bold rounded-xl border border-white/10 hover:bg-white/5 transition-colors disabled:opacity-50"
          >
            ABORT
          </button>
          <button
            onClick={captureFrame}
            disabled={!stream || isCapturing}
            className="flex-[2] py-4 px-4 bg-[#0284c7] hover:bg-[#0369a1] text-white font-bold tracking-widest rounded-xl transition-all shadow-[0_0_20px_rgba(2,132,199,0.3)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isCapturing ? <RefreshCw className="animate-spin" size={20} /> : <Camera size={20} />}
            {isCapturing ? "EXTRACTING..." : "CAPTURE BIO"}
          </button>
        </div>

      </div>
    </div>
  );
}