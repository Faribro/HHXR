"use client";

const MUTE_STORAGE_KEY = "hhxr_audio_muted";
const LOCAL_GATE_UNLOCK_MP3 = "/audio/prison-gate-unlock.mp3";
const SHADOW_COUGH_MP3 = "/audio/inmate-cough-shadow.mp3";

let sharedCtx: AudioContext | null = null;
let noiseBufferCache: AudioBuffer | null = null;
let customGateAudio: HTMLAudioElement | null = null;
let customGateAvailable: boolean | null = null;
let shadowCoughAudio: HTMLAudioElement | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBufferCache && noiseBufferCache.sampleRate === ctx.sampleRate) {
    return noiseBufferCache;
  }
  const length = Math.floor(ctx.sampleRate * 1.1);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferCache = buffer;
  return buffer;
}

export function isAudioMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAudioMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? "1" : "0");
  } catch {
    // ignore storage quota / privacy errors
  }
}

export function preloadGateAudio(): void {
  // Optional MP3 asset is not bundled locally; Web Audio synthesis handles unlock SFX
  // without generating spurious /audio/prison-gate-unlock.mp3 404 console errors.
  if (typeof window === "undefined" || customGateAvailable !== null) return;
  customGateAvailable = false;
  customGateAudio = null;
  void LOCAL_GATE_UNLOCK_MP3;
}

export function playKeyClick(keyIndex = 0): void {
  if (isAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const pitchFactor = 0.94 + ((keyIndex * 17) % 13) * 0.01;

  // 1. Crisp mechanical switch snap (12ms high-pass noise burst)
  const snap = ctx.createBufferSource();
  snap.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.setValueAtTime(2800 * pitchFactor, now);
  const snapGain = ctx.createGain();
  snapGain.gain.setValueAtTime(0.11, now);
  snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.016);
  snap.connect(hp).connect(snapGain).connect(ctx.destination);
  snap.start(now);
  snap.stop(now + 0.02);

  // 2. Low keycap body thock (28ms sine drop)
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(185 * pitchFactor, now);
  osc.frequency.exponentialRampToValueAtTime(92, now + 0.028);
  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(0.12, now);
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
  osc.connect(oscGain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.036);
}

export function playDeniedTone(): void {
  if (isAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const freqs = [115, 84];
  freqs.forEach((f, idx) => {
    const start = now + idx * 0.095;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f, start);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(420, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.14, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);

    osc.connect(lp).connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.125);
  });
}

function synthesizeIronGateUnlock(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  // Stage 1 (t = 0.00s): Solenoid latch release click
  const latch = ctx.createBufferSource();
  latch.buffer = getNoiseBuffer(ctx);
  const latchBp = ctx.createBiquadFilter();
  latchBp.type = "bandpass";
  latchBp.frequency.setValueAtTime(3200, now);
  latchBp.Q.setValueAtTime(2.5, now);
  const latchGain = ctx.createGain();
  latchGain.gain.setValueAtTime(0.18, now);
  latchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
  latch.connect(latchBp).connect(latchGain).connect(ctx.destination);
  latch.start(now);
  latch.stop(now + 0.05);

  // Stage 2 (t = 0.09s): Heavy iron deadbolt clank
  const clankStart = now + 0.09;
  const thud = ctx.createOscillator();
  thud.type = "triangle";
  thud.frequency.setValueAtTime(140, clankStart);
  thud.frequency.exponentialRampToValueAtTime(46, clankStart + 0.16);
  const thudGain = ctx.createGain();
  thudGain.gain.setValueAtTime(0.28, clankStart);
  thudGain.gain.exponentialRampToValueAtTime(0.001, clankStart + 0.18);
  thud.connect(thudGain).connect(ctx.destination);
  thud.start(clankStart);
  thud.stop(clankStart + 0.2);

  const ring = ctx.createOscillator();
  ring.type = "square";
  ring.frequency.setValueAtTime(610, clankStart);
  ring.frequency.exponentialRampToValueAtTime(390, clankStart + 0.14);
  const ringBp = ctx.createBiquadFilter();
  ringBp.type = "bandpass";
  ringBp.frequency.setValueAtTime(1100, clankStart);
  ringBp.Q.setValueAtTime(4.0, clankStart);
  const ringGain = ctx.createGain();
  ringGain.gain.setValueAtTime(0.09, clankStart);
  ringGain.gain.exponentialRampToValueAtTime(0.001, clankStart + 0.15);
  ring.connect(ringBp).connect(ringGain).connect(ctx.destination);
  ring.start(clankStart);
  ring.stop(clankStart + 0.16);

  // Stage 3 (t = 0.22s - 0.92s): Heavy iron gate sliding rail rumble
  const slideStart = now + 0.22;
  const slide = ctx.createBufferSource();
  slide.buffer = getNoiseBuffer(ctx);
  const slideBp = ctx.createBiquadFilter();
  slideBp.type = "bandpass";
  slideBp.frequency.setValueAtTime(620, slideStart);
  slideBp.frequency.exponentialRampToValueAtTime(260, slideStart + 0.7);
  slideBp.Q.setValueAtTime(1.4, slideStart);
  const slideGain = ctx.createGain();
  slideGain.gain.setValueAtTime(0.001, slideStart);
  slideGain.gain.linearRampToValueAtTime(0.22, slideStart + 0.08);
  slideGain.gain.linearRampToValueAtTime(0.14, slideStart + 0.52);
  slideGain.gain.exponentialRampToValueAtTime(0.001, slideStart + 0.72);
  slide.connect(slideBp).connect(slideGain).connect(ctx.destination);
  slide.start(slideStart);
  slide.stop(slideStart + 0.75);
}

export function playShadowCoughCue(): void {
  if (typeof window === "undefined" || isAudioMuted()) return;
  try {
    if (!shadowCoughAudio) {
      shadowCoughAudio = new Audio(SHADOW_COUGH_MP3);
      shadowCoughAudio.preload = "none";
      shadowCoughAudio.loop = false;
      shadowCoughAudio.volume = 0.85;
      shadowCoughAudio.addEventListener("error", () => {
        shadowCoughAudio = null;
      });
    }
    shadowCoughAudio.currentTime = 0;
    const p = shadowCoughAudio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        // Silently swallow autoplay blocks / missing asset
      });
    }
  } catch {
    // Never surface audio playback errors
  }
}

export function stopShadowCoughCue(): void {
  if (!shadowCoughAudio) return;
  try {
    shadowCoughAudio.pause();
    shadowCoughAudio.currentTime = 0;
  } catch {
    // ignore
  }
}

export function playGateUnlock(): void {
  if (isAudioMuted()) return;
  if (customGateAvailable && customGateAudio) {
    try {
      customGateAudio.currentTime = 0;
      const p = customGateAudio.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => synthesizeIronGateUnlock());
      }
      return;
    } catch {
      synthesizeIronGateUnlock();
      return;
    }
  }
  synthesizeIronGateUnlock();
}
