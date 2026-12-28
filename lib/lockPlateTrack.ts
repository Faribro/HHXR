export interface RawLockPlateKeyframe {
  t: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface CoverRect {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}

export interface ScreenBox {
  left: number;
  top: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface KeypadAnchorTransform {
  xPx: number;
  yPx: number;
  scale: number;
  plateBox: ScreenBox;
  anchorBox: ScreenBox;
}

export const LOCK_INTRO_NATIVE_WIDTH = 1280;
export const LOCK_INTRO_NATIVE_HEIGHT = 720;

/**
 * Intrinsic unscaled desktop keypad box matching the native 1280x720 lock-plate
 * dimensions at t=6.917s (0.2767 * 1280 ≈ 354px, 0.6311 * 720 ≈ 454px).
 */
export const KEYPAD_BASE_WIDTH = 354;
export const KEYPAD_BASE_HEIGHT = 454;

/**
 * Pure raw normalized [0..1] video coordinates of the riveted steel lock plate
 * tracked via OpenCV multi-scale template matching on HHXR/public/media/lockup-intro.mp4
 * (1280x720, zero CSS transform assumptions). Ends exactly at IDR hold keyframe 6.917s.
 */
export const LOCK_PLATE_KEYFRAMES: readonly RawLockPlateKeyframe[] = [
  { t: 0.0, cx: 0.7525, cy: 0.581, w: 0.0561, h: 0.1279 },
  { t: 0.25, cx: 0.7525, cy: 0.5814, w: 0.0565, h: 0.1288 },
  { t: 0.5, cx: 0.7541, cy: 0.5809, w: 0.0569, h: 0.1299 },
  { t: 0.75, cx: 0.7557, cy: 0.5814, w: 0.058, h: 0.1323 },
  { t: 1.0, cx: 0.7585, cy: 0.5814, w: 0.0594, h: 0.1354 },
  { t: 1.25, cx: 0.7629, cy: 0.5806, w: 0.0603, h: 0.1375 },
  { t: 1.5, cx: 0.7673, cy: 0.5803, w: 0.0616, h: 0.1404 },
  { t: 1.75, cx: 0.7736, cy: 0.5797, w: 0.0639, h: 0.1457 },
  { t: 2.0, cx: 0.7804, cy: 0.5795, w: 0.066, h: 0.1506 },
  { t: 2.25, cx: 0.7892, cy: 0.5794, w: 0.0692, h: 0.1579 },
  { t: 2.5, cx: 0.7984, cy: 0.5789, w: 0.072, h: 0.1641 },
  { t: 2.75, cx: 0.8108, cy: 0.5786, w: 0.0762, h: 0.1738 },
  { t: 3.0, cx: 0.8232, cy: 0.5783, w: 0.0804, h: 0.1835 },
  { t: 3.25, cx: 0.8376, cy: 0.5784, w: 0.0861, h: 0.1963 },
  { t: 3.5, cx: 0.8474, cy: 0.5783, w: 0.0924, h: 0.2107 },
  { t: 3.75, cx: 0.8527, cy: 0.578, w: 0.0999, h: 0.2278 },
  { t: 4.0, cx: 0.8531, cy: 0.5783, w: 0.1079, h: 0.246 },
  { t: 4.25, cx: 0.8499, cy: 0.5788, w: 0.1184, h: 0.27 },
  { t: 4.5, cx: 0.8443, cy: 0.5792, w: 0.1308, h: 0.2984 },
  { t: 4.75, cx: 0.8333, cy: 0.5803, w: 0.1395, h: 0.3182 },
  { t: 5.0, cx: 0.7827, cy: 0.5848, w: 0.1468, h: 0.3348 },
  { t: 5.25, cx: 0.7682, cy: 0.5859, w: 0.1613, h: 0.368 },
  { t: 5.5, cx: 0.749, cy: 0.5882, w: 0.1804, h: 0.4114 },
  { t: 5.75, cx: 0.7308, cy: 0.5898, w: 0.1971, h: 0.4496 },
  { t: 6.0, cx: 0.7073, cy: 0.5917, w: 0.2181, h: 0.4973 },
  { t: 6.25, cx: 0.6856, cy: 0.5939, w: 0.2365, h: 0.5394 },
  { t: 6.5, cx: 0.6616, cy: 0.5956, w: 0.2553, h: 0.5824 },
  { t: 6.75, cx: 0.6438, cy: 0.5966, w: 0.269, h: 0.6136 },
  { t: 6.917, cx: 0.6335, cy: 0.5971, w: 0.2767, h: 0.6311 },
];

export function computeObjectCoverRect(
  containerW: number,
  containerH: number,
  videoW: number,
  videoH: number
): CoverRect {
  const safeCW = Math.max(1, containerW);
  const safeCH = Math.max(1, containerH);
  const safeVW = Math.max(1, videoW);
  const safeVH = Math.max(1, videoH);
  const scale = Math.max(safeCW / safeVW, safeCH / safeVH);
  const width = safeVW * scale;
  const height = safeVH * scale;
  return {
    left: (safeCW - width) / 2,
    top: (safeCH - height) / 2,
    width,
    height,
    scale,
  };
}

export function sampleRawLockPlate(timeSec: number): RawLockPlateKeyframe {
  const first = LOCK_PLATE_KEYFRAMES[0];
  const last = LOCK_PLATE_KEYFRAMES[LOCK_PLATE_KEYFRAMES.length - 1];
  const t = Number.isFinite(timeSec) ? Math.max(first.t, Math.min(last.t, timeSec)) : last.t;

  let lo = first;
  let hi = last;
  for (let i = 0; i < LOCK_PLATE_KEYFRAMES.length - 1; i++) {
    const a = LOCK_PLATE_KEYFRAMES[i];
    const b = LOCK_PLATE_KEYFRAMES[i + 1];
    if (t >= a.t && t <= b.t) {
      lo = a;
      hi = b;
      break;
    }
  }

  const span = hi.t - lo.t;
  const f = span > 0 ? (t - lo.t) / span : 0;
  return {
    t,
    cx: lo.cx + (hi.cx - lo.cx) * f,
    cy: lo.cy + (hi.cy - lo.cy) * f,
    w: lo.w + (hi.w - lo.w) * f,
    h: lo.h + (hi.h - lo.h) * f,
  };
}

export function computeKeypadAnchorTransform(
  track: RawLockPlateKeyframe,
  coverRect: CoverRect,
  baseW: number = KEYPAD_BASE_WIDTH,
  baseH: number = KEYPAD_BASE_HEIGHT
): KeypadAnchorTransform {
  const plateW = track.w * coverRect.width;
  const plateH = track.h * coverRect.height;
  const centerX = coverRect.left + track.cx * coverRect.width;
  const centerY = coverRect.top + track.cy * coverRect.height;
  const scale = Math.min(plateW / baseW, plateH / baseH);
  const anchorW = baseW * scale;
  const anchorH = baseH * scale;

  return {
    xPx: centerX - baseW / 2,
    yPx: centerY - baseH / 2,
    scale,
    plateBox: {
      left: centerX - plateW / 2,
      top: centerY - plateH / 2,
      width: plateW,
      height: plateH,
      centerX,
      centerY,
    },
    anchorBox: {
      left: centerX - anchorW / 2,
      top: centerY - anchorH / 2,
      width: anchorW,
      height: anchorH,
      centerX,
      centerY,
    },
  };
}

export function formatKeypadAnchorCssTransform(tf: Pick<KeypadAnchorTransform, "xPx" | "yPx" | "scale">): string {
  return `translate3d(${tf.xPx.toFixed(2)}px, ${tf.yPx.toFixed(2)}px, 0) scale(${tf.scale.toFixed(4)})`;
}
