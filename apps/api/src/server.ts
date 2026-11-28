import { buildApp } from './app.ts';

// Reads PORT, HOST and COMMUNITY_STORE_PATH from the process environment. No provider keys are needed for forecast routes.
const port = Number(process.env['PORT'] ?? 8787);
const host = process.env['HOST'] ?? '127.0.0.1';

const app = buildApp();
await app.listen({ port, host });
console.log(`api listening on http://${host}:${port}`);
