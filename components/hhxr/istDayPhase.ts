export type IstDayPhase = "morning" | "day" | "evening" | "night";

export interface IstPhasePalette {
  phase: IstDayPhase;
  label: string;
  skyGradient: string;
  horizonGlow: string;
  farSkylineFill: string;
  buildingTop: string;
  buildingBottom: string;
  buildingStroke: string;
  wallTop: string;
  wallBottom: string;
  wallCoping: string;
  picketStroke: string;
  windowFill: string;
  windowOpacityHigh: number;
  windowOpacityLow: number;
  clinicWindowFill: string;
  lampsLit: boolean;
  lampOpacity: number;
  showStars: boolean;
  showClouds: boolean;
  showHeadlamp: boolean;
  celestialType: "sunrise" | "sun" | "sunset" | "moon";
}

export function getIstHour(date: Date = new Date()): number {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    hourCycle: "h23",
  }).format(date);
  const parsed = Number.parseInt(formatted, 10);
  return Number.isNaN(parsed) ? 12 : parsed % 24;
}

export function getIstDayPhase(date: Date = new Date()): IstDayPhase {
  const hour = getIstHour(date);
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "evening";
  return "night";
}

export const IST_PHASE_PALETTES: Record<IstDayPhase, IstPhasePalette> = {
  morning: {
    phase: "morning",
    label: "Morning IST",
    skyGradient: "linear-gradient(180deg, #1E3A5F 0%, #4A78A8 52%, #FDBA74 100%)",
    horizonGlow:
      "radial-gradient(ellipse 65% 48% at 22% 94%, rgba(254, 215, 170, 0.42) 0%, transparent 72%)",
    farSkylineFill: "#2C4563",
    buildingTop: "#273D59",
    buildingBottom: "#142234",
    buildingStroke: "#486588",
    wallTop: "#1E324B",
    wallBottom: "#0E1A2B",
    wallCoping: "#6482A6",
    picketStroke: "#4A6687",
    windowFill: "#FEF3C7",
    windowOpacityHigh: 0.42,
    windowOpacityLow: 0.22,
    clinicWindowFill: "#E0F2FE",
    lampsLit: true,
    lampOpacity: 0.35,
    showStars: false,
    showClouds: true,
    showHeadlamp: true,
    celestialType: "sunrise",
  },
  day: {
    phase: "day",
    label: "Day IST",
    skyGradient: "linear-gradient(180deg, #1E5696 0%, #4E93D6 50%, #CBE3FA 100%)",
    horizonGlow:
      "radial-gradient(ellipse 70% 42% at 50% 96%, rgba(255, 255, 255, 0.38) 0%, transparent 70%)",
    farSkylineFill: "#4B6F94",
    buildingTop: "#314C6B",
    buildingBottom: "#1B2E45",
    buildingStroke: "#58789B",
    wallTop: "#273E59",
    wallBottom: "#142437",
    wallCoping: "#7C9CBF",
    picketStroke: "#506D8C",
    windowFill: "#BAE6FD",
    windowOpacityHigh: 0.62,
    windowOpacityLow: 0.38,
    clinicWindowFill: "#E0F2FE",
    lampsLit: false,
    lampOpacity: 0,
    showStars: false,
    showClouds: true,
    showHeadlamp: false,
    celestialType: "sun",
  },
  evening: {
    phase: "evening",
    label: "Evening IST",
    skyGradient: "linear-gradient(180deg, #1E1B4B 0%, #6D2E46 50%, #EA580C 88%, #F59E0B 100%)",
    horizonGlow:
      "radial-gradient(ellipse 72% 48% at 78% 95%, rgba(251, 191, 36, 0.36) 0%, transparent 72%)",
    farSkylineFill: "#2A1F3D",
    buildingTop: "#242542",
    buildingBottom: "#111426",
    buildingStroke: "#4C446B",
    wallTop: "#1B1E36",
    wallBottom: "#0C0F1D",
    wallCoping: "#7C5E78",
    picketStroke: "#4B4366",
    windowFill: "#FCD34D",
    windowOpacityHigh: 0.68,
    windowOpacityLow: 0.38,
    clinicWindowFill: "#BAE6FD",
    lampsLit: true,
    lampOpacity: 0.85,
    showStars: true,
    showClouds: false,
    showHeadlamp: true,
    celestialType: "sunset",
  },
  night: {
    phase: "night",
    label: "Night IST",
    skyGradient: "linear-gradient(180deg, #071324 0%, #0F233F 58%, #091628 100%)",
    horizonGlow:
      "radial-gradient(ellipse 68% 45% at 50% 92%, rgba(251, 191, 36, 0.12) 0%, transparent 72%)",
    farSkylineFill: "#0D1C30",
    buildingTop: "#1E314D",
    buildingBottom: "#0B1626",
    buildingStroke: "#2D4568",
    wallTop: "#16263D",
    wallBottom: "#08111E",
    wallCoping: "#3B567C",
    picketStroke: "#2D4566",
    windowFill: "#FDE68A",
    windowOpacityHigh: 0.56,
    windowOpacityLow: 0.28,
    clinicWindowFill: "#BAE6FD",
    lampsLit: true,
    lampOpacity: 0.88,
    showStars: true,
    showClouds: false,
    showHeadlamp: true,
    celestialType: "moon",
  },
};
