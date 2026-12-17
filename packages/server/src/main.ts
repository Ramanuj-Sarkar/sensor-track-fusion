import { startServer } from './server';

const port = Number(process.env['PORT'] ?? 8787);
const seed = process.env['SEED'] === undefined ? undefined : Number(process.env['SEED']);

const { port: bound } = await startServer({ port, ...(seed === undefined ? {} : { seed }) });
console.log(`track-fusion server listening on ws://127.0.0.1:${bound}  (health: http://127.0.0.1:${bound}/healthz)`);
