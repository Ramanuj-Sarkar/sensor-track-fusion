import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { parseServerMessage, type ServerMessage } from '@tfc/shared';
import { startServer, type RunningServer } from '../src/server';

let server: RunningServer;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  server = await startServer({ port: 0, tickMs: 10, seed: 1 });
});
afterEach(async () => {
  sockets.forEach((s) => s.terminate());
  sockets.length = 0;
  await server.close();
});

async function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}`);
  sockets.push(ws);
  const inbox: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  ws.on('message', (data) => {
    const parsed = parseServerMessage(data.toString());
    if (!parsed.ok) throw new Error(`server sent an invalid message: ${parsed.error}`);
    inbox.push(parsed.value);
    waiters.splice(0).forEach((w) => w());
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const next = async (pred: (m: ServerMessage) => boolean, timeoutMs = 3000): Promise<ServerMessage> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const hit = inbox.findIndex(pred);
      if (hit >= 0) return inbox.splice(hit, 1)[0]!;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('timed out waiting for message');
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, remaining);
      });
    }
  };
  return { ws, next };
}

describe('WebSocket server', () => {
  it('greets with hello, then streams schema-valid snapshots', async () => {
    const { next } = await connect();
    expect((await next((m) => m.type === 'hello')).type).toBe('hello');
    const a = await next((m) => m.type === 'snapshot');
    const b = await next((m) => m.type === 'snapshot' && m.time > 0);
    expect(a.type === 'snapshot' && b.type === 'snapshot' && b.time >= a.time).toBe(true);
  });

  it('applies operator commands from clients', async () => {
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'pause' }));
    expect(await next((m) => m.type === 'snapshot' && m.paused)).toBeTruthy();
    ws.send(JSON.stringify({ type: 'set_rate', rate: 2 }));
    expect(await next((m) => m.type === 'snapshot' && m.rate === 2)).toBeTruthy();
  });

  it('answers malformed or invalid commands with an error and keeps the connection alive', async () => {
    const { ws, next } = await connect();
    ws.send('not json');
    expect(await next((m) => m.type === 'error')).toMatchObject({ message: 'invalid JSON' });
    ws.send(JSON.stringify({ type: 'set_rate', rate: 999 }));
    expect((await next((m) => m.type === 'error')).type).toBe('error');
    ws.send(JSON.stringify({ type: 'set_sensor', sensorId: 'GHOST', online: false }));
    expect(await next((m) => m.type === 'error')).toMatchObject({ message: expect.stringContaining('GHOST') });
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  it('serves a health check', async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/healthz`);
    expect(await res.json()).toEqual({ ok: true });
    expect((await fetch(`http://127.0.0.1:${server.port}/nope`)).status).toBe(404);
  });
});
