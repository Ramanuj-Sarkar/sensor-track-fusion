import type { Arena, Vec2 } from '@tfc/shared';

export interface Viewport {
  /** Pixels per meter. */
  scale: number;
  toScreen(p: Vec2): Vec2;
  toWorld(p: Vec2): Vec2;
}

/** Fit the arena into a canvas, centered, with north (+y) pointing up. */
export function makeViewport(arena: Arena, width: number, height: number, padding = 16): Viewport {
  const scale = Math.max(1e-9, Math.min((width - 2 * padding) / arena.width, (height - 2 * padding) / arena.height));
  const ox = (width - arena.width * scale) / 2;
  const oy = (height - arena.height * scale) / 2;
  return {
    scale,
    toScreen: (p) => ({ x: ox + p.x * scale, y: height - oy - p.y * scale }),
    toWorld: (p) => ({ x: (p.x - ox) / scale, y: (height - oy - p.y) / scale }),
  };
}

export interface Ellipse {
  semiMajor: number;
  semiMinor: number;
  /** Radians, counter-clockwise from +x in world coordinates. */
  angle: number;
}

/** n-sigma error ellipse of a 2x2 position covariance. */
export function covarianceEllipse(cov: { xx: number; xy: number; yy: number }, nSigma = 2): Ellipse {
  const mean = (cov.xx + cov.yy) / 2;
  const diff = (cov.xx - cov.yy) / 2;
  const radius = Math.sqrt(diff * diff + cov.xy * cov.xy);
  const l1 = Math.max(0, mean + radius);
  const l2 = Math.max(0, mean - radius);
  return {
    semiMajor: nSigma * Math.sqrt(l1),
    semiMinor: nSigma * Math.sqrt(l2),
    angle: 0.5 * Math.atan2(2 * cov.xy, cov.xx - cov.yy),
  };
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function speedOf(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}
