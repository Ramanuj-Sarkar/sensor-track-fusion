import type { Snapshot, Track } from '@tfc/shared';
import { covarianceEllipse, type Viewport } from './viewport';

const COLORS = { vessel: '#4fc3f7', aircraft: '#ffb74d', unknown: '#b0bec5' } as const;

export interface DrawOptions {
  showTruth: boolean;
  showUncertainty: boolean;
  selectedId: number | null;
}

export function drawScene(ctx: CanvasRenderingContext2D, vp: Viewport, snap: Snapshot, opts: DrawOptions): void {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);

  // Sensor coverage
  for (const s of snap.sensors) {
    const c = vp.toScreen(s.position);
    ctx.beginPath();
    ctx.arc(c.x, c.y, s.range * vp.scale, 0, Math.PI * 2);
    ctx.setLineDash(s.online ? [] : [4, 6]);
    ctx.strokeStyle = s.online ? 'rgba(120,200,160,0.35)' : 'rgba(239,83,80,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = s.online ? '#78c8a0' : '#ef5350';
    ctx.fillRect(c.x - 3, c.y - 3, 6, 6);
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(s.id, c.x + 6, c.y - 6);
  }

  if (opts.showTruth) {
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    for (const t of snap.truth) {
      const p = vp.toScreen(t.position);
      ctx.beginPath();
      ctx.moveTo(p.x - 4, p.y - 4);
      ctx.lineTo(p.x + 4, p.y + 4);
      ctx.moveTo(p.x + 4, p.y - 4);
      ctx.lineTo(p.x - 4, p.y + 4);
      ctx.stroke();
    }
  }

  for (const t of snap.tracks) drawTrack(ctx, vp, t, opts);
}

function drawTrack(ctx: CanvasRenderingContext2D, vp: Viewport, t: Track, opts: DrawOptions): void {
  const p = vp.toScreen(t.position);
  const color = COLORS[t.classification];
  const tentative = t.status === 'tentative';
  ctx.globalAlpha = tentative ? 0.45 : t.status === 'coasting' ? 0.7 : 1;

  if (opts.showUncertainty) {
    const e = covarianceEllipse(t.covariance, 2);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, Math.max(2, e.semiMajor * vp.scale), Math.max(2, e.semiMinor * vp.scale), -e.angle, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.globalAlpha *= 0.5;
    ctx.stroke();
    ctx.globalAlpha = tentative ? 0.45 : t.status === 'coasting' ? 0.7 : 1;
  }

  // Velocity vector: 30 s lookahead
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  const tip = vp.toScreen({ x: t.position.x + t.velocity.x * 30, y: t.position.y + t.velocity.y * 30 });
  ctx.lineTo(tip.x, tip.y);
  ctx.strokeStyle = color;
  ctx.stroke();

  ctx.beginPath();
  if (t.classification === 'aircraft') {
    ctx.moveTo(p.x, p.y - 6);
    ctx.lineTo(p.x + 6, p.y + 5);
    ctx.lineTo(p.x - 6, p.y + 5);
    ctx.closePath();
  } else {
    ctx.rect(p.x - 5, p.y - 5, 10, 10);
  }
  ctx.fillStyle = tentative ? 'transparent' : color;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.setLineDash(t.status === 'coasting' ? [3, 3] : []);
  ctx.stroke();
  ctx.setLineDash([]);

  if (t.id === opts.selectedId) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
  ctx.fillStyle = '#e0e6ea';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(`T${t.id}${t.identity ? ' ' + t.identity.slice(-3) : ''}`, p.x + 9, p.y - 8);
  ctx.globalAlpha = 1;
}
