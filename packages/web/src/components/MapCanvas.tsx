import { useEffect, useRef } from 'react';
import type { Arena, Snapshot } from '@tfc/shared';
import { drawScene } from '../lib/draw';
import { makeViewport } from '../lib/viewport';

interface Props {
  arena: Arena;
  snapshot: Snapshot;
  selectedId: number | null;
  showTruth: boolean;
  showUncertainty: boolean;
  onSelect(id: number | null): void;
}

export function MapCanvas({ arena, snapshot, selectedId, showTruth, showUncertainty, onSelect }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !wrap || !ctx) return;
    const size = Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight));
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // drawScene clears using canvas pixel size, so draw in CSS pixels under the dpr transform.
    ctx.clearRect(0, 0, size, size);
    drawScene(ctx, makeViewport(arena, size, size), snapshot, { showTruth, showUncertainty, selectedId });
  }, [arena, snapshot, selectedId, showTruth, showUncertainty]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const vp = makeViewport(arena, rect.width, rect.height);
    const world = vp.toWorld({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    let best: number | null = null;
    let bestD = 600; // meters
    for (const t of snapshot.tracks) {
      const d = Math.hypot(t.position.x - world.x, t.position.y - world.y);
      if (d < bestD) {
        best = t.id;
        bestD = d;
      }
    }
    onSelect(best);
  };

  return (
    <div ref={wrapRef} className="map-wrap">
      <canvas ref={canvasRef} onClick={handleClick} aria-label="Tactical map" />
    </div>
  );
}
