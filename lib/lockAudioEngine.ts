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

export function unlockAudioContext(): void {
  if (typeof window === "undefined" || isAudioMuted()) return;
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function preloadGateAudio(): void {
  if (typeof window === "undefined" || customGateAvailable !== null) return;
  try {
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = LOCAL_GATE_UNLOCK_MP3;
    audio.addEventListener("canplaythrough", () => {
      customGateAvailable = true;
      customGateAudio = audio;
    });
    audio.addEventListener("error", () => {
      customGateAvailable = false;
      customGateAudio = null;
    });
    audio.load();
  } catch {
    customGateAvailable = false;
  }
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

  // Lightweight stone-corridor convolver reverb bus
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.92, now);
  master.connect(ctx.destination);

  const wet = ctx.createGain();
  wet.gain.setValueAtTime(0.42, now);
  try {
    const convolver = ctx.createConvolver();
    const irLen = Math.floor(ctx.sampleRate * 1.15);
    const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = irBuf.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.28)) * 0.35;
      }
    }
    convolver.buffer = irBuf;
    convolver.connect(wet).connect(master);
    const feed = (node: AudioNode) => {
      node.connect(master);
      node.connect(convolver);
    };

    // Stage 1 (0.00s - 0.14s): Crisp steel deadbolt / tumbler snap
    const snap = ctx.createBufferSource();
    snap.buffer = getNoiseBuffer(ctx);
    const snapBp = ctx.createBiquadFilter();
    snapBp.type = "bandpass";
    snapBp.frequency.setValueAtTime(3400, now);
    snapBp.Q.setValueAtTime(2.6, now);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.24, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    snap.connect(snapBp).connect(snapGain);
    feed(snapGain);
    snap.start(now);
    snap.stop(now + 0.06);

    // Stage 2 (0.14s - 0.58s): Heavy iron bolt retract (65-110 Hz thump + metallic scrape)
    const boltT = now + 0.14;
    const thump = ctx.createOscillator();
    thump.type = "triangle";
    thump.frequency.setValueAtTime(108, boltT);
    thump.frequency.exponentialRampToValueAtTime(62, boltT + 0.22);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.36, boltT);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, boltT + 0.26);
    thump.connect(thumpGain);
    feed(thumpGain);
    thump.start(boltT);
    thump.stop(boltT + 0.28);

    const scrape = ctx.createBufferSource();
    scrape.buffer = getNoiseBuffer(ctx);
    const scrapeBp = ctx.createBiquadFilter();
    scrapeBp.type = "bandpass";
    scrapeBp.frequency.setValueAtTime(1250, boltT);
    scrapeBp.frequency.exponentialRampToValueAtTime(620, boltT + 0.4);
    scrapeBp.Q.setValueAtTime(2.2, boltT);
    const scrapeGain = ctx.createGain();
    scrapeGain.gain.setValueAtTime(0.001, boltT);
    scrapeGain.gain.linearRampToValueAtTime(0.18, boltT + 0.04);
    scrapeGain.gain.exponentialRampToValueAtTime(0.001, boltT + 0.42);
    scrape.connect(scrapeBp).connect(scrapeGain);
    feed(scrapeGain);
    scrape.start(boltT);
    scrape.stop(boltT + 0.44);

    // Stage 3 (0.55s - 2.00s): Weighty iron gate swing + hinge groan
    const swingT = now + 0.55;
    const swing = ctx.createBufferSource();
    swing.buffer = getNoiseBuffer(ctx);
    const swingBp = ctx.createBiquadFilter();
    swingBp.type = "bandpass";
    swingBp.frequency.setValueAtTime(240, swingT);
    swingBp.frequency.exponentialRampToValueAtTime(140, swingT + 1.35);
    swingBp.Q.setValueAtTime(1.1, swingT);
    const swingGain = ctx.createGain();
    swingGain.gain.setValueAtTime(0.001, swingT);
    swingGain.gain.linearRampToValueAtTime(0.22, swingT + 0.14);
    swingGain.gain.exponentialRampToValueAtTime(0.001, swingT + 1.45);
    swing.connect(swingBp).connect(swingGain);
    feed(swingGain);
    swing.start(swingT);
    swing.stop(swingT + 1.48);

    const hinge = ctx.createOscillator();
    hinge.type = "sawtooth";
    hinge.frequency.setValueAtTime(165, swingT + 0.12);
    hinge.frequency.exponentialRampToValueAtTime(122, swingT + 0.95);
    const hingeBp = ctx.createBiquadFilter();
    hingeBp.type = "bandpass";
    hingeBp.frequency.setValueAtTime(520, swingT + 0.12);
    hingeBp.Q.setValueAtTime(4.5, swingT + 0.12);
    const hingeGain = ctx.createGain();
    hingeGain.gain.setValueAtTime(0.001, swingT + 0.12);
    hingeGain.gain.linearRampToValueAtTime(0.07, swingT + 0.35);
    hingeGain.gain.exponentialRampToValueAtTime(0.001, swingT + 1.25);
    hinge.connect(hingeBp).connect(hingeGain);
    feed(hingeGain);
    hinge.start(swingT + 0.12);
    hinge.stop(swingT + 1.28);

    // Stage 4 (1.55s - 2.35s): Soft airy daylight swell
    const swellT = now + 1.55;
    const swell = ctx.createOscillator();
    swell.type = "sine";
    swell.frequency.setValueAtTime(220, swellT);
    const swellGain = ctx.createGain();
    swellGain.gain.setValueAtTime(0.001, swellT);
    swellGain.gain.linearRampToValueAtTime(0.045, swellT + 0.36);
    swellGain.gain.exponentialRampToValueAtTime(0.001, swellT + 0.8);
    swell.connect(swellGain).connect(master);
    swell.start(swellT);
    swell.stop(swellT + 0.82);
  } catch {
    // Graceful no-op on restricted audio contexts
  }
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
