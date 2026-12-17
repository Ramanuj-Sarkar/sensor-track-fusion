import type { Arena, Vec2 } from '@tfc/shared';
import type { Rng } from './rng';

export interface Target {
  readonly id: number;
  readonly kind: 'vessel' | 'aircraft';
  position: Vec2;
  velocity: Vec2;
  /** rad/s */
  turnRate: number;
}

export function spawnTarget(id: number, kind: Target['kind'], arena: Arena, rng: Rng): Target {
  const speed = kind === 'vessel' ? rng.range(5, 12) : rng.range(40, 90);
  const heading = rng.range(0, 2 * Math.PI);
  return {
    id,
    kind,
    position: { x: rng.range(0.1, 0.9) * arena.width, y: rng.range(0.1, 0.9) * arena.height },
    velocity: { x: speed * Math.cos(heading), y: speed * Math.sin(heading) },
    turnRate: 0,
  };
}

/** Advance one target by `dt` seconds: random-walk turn rate, rotate velocity, reflect off arena edges. */
export function stepTarget(t: Target, dt: number, arena: Arena, rng: Rng): void {
  const maxTurn = t.kind === 'vessel' ? 0.02 : 0.05;
  t.turnRate = Math.max(-maxTurn, Math.min(maxTurn, t.turnRate + rng.gauss() * 0.01 * Math.sqrt(dt)));
  const a = t.turnRate * dt;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  t.velocity = { x: t.velocity.x * cos - t.velocity.y * sin, y: t.velocity.x * sin + t.velocity.y * cos };
  let x = t.position.x + t.velocity.x * dt;
  let y = t.position.y + t.velocity.y * dt;
  let { x: vx, y: vy } = t.velocity;
  if (x < 0) {
    x = -x;
    vx = Math.abs(vx);
  }
  if (x > arena.width) {
    x = 2 * arena.width - x;
    vx = -Math.abs(vx);
  }
  if (y < 0) {
    y = -y;
    vy = Math.abs(vy);
  }
  if (y > arena.height) {
    y = 2 * arena.height - y;
    vy = -Math.abs(vy);
  }
  t.position = { x, y };
  t.velocity = { x: vx, y: vy };
}
