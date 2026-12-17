import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { parseClientMessage } from '@tfc/shared';
import { Engine, type EngineOptions } from './engine';

export interface ServerOptions extends EngineOptions {
  /** 0 picks a free port. */
  port?: number;
  host?: string;
  /** Wall-clock tick interval, ms. */
  tickMs?: number;
}

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

const MAX_BUFFERED_BYTES = 1_000_000;

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const tickMs = options.tickMs ?? 100;
  const engine = new Engine(options);

  const http: Server = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    } else {
      res.writeHead(404).end();
    }
  });
  const wss = new WebSocketServer({ server: http, maxPayload: 4096 });

  wss.on('connection', (socket) => {
    socket.send(JSON.stringify(engine.hello()));
    socket.send(JSON.stringify(engine.snapshot()));
    socket.on('message', (data) => {
      const parsed = parseClientMessage(data.toString());
      const error = parsed.ok ? engine.apply(parsed.value) : parsed.error;
      if (error !== undefined) socket.send(JSON.stringify({ type: 'error', message: error }));
    });
  });

  const timer = setInterval(() => {
    const frame = JSON.stringify(engine.tick(tickMs));
    for (const client of wss.clients) {
      // Drop frames for slow consumers instead of buffering unbounded memory.
      if (client.readyState === WebSocket.OPEN && client.bufferedAmount < MAX_BUFFERED_BYTES) client.send(frame);
    }
  }, tickMs);

  await new Promise<void>((resolve) => http.listen(options.port ?? 0, options.host ?? '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;

  return {
    port,
    close: async () => {
      clearInterval(timer);
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
