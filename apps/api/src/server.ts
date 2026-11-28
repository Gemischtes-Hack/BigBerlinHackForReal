import { existsSync } from 'node:fs';
import { buildApp } from './app.ts';
import { vonageVerifier } from './auth/vonage.ts';

// Reads PORT, HOST and COMMUNITY_STORE_PATH from the process environment. No provider keys are needed for forecast routes.
const port = Number(process.env['PORT'] ?? 8787);
const host = process.env['HOST'] ?? '127.0.0.1';

// private-access: refuse to start without the gate's secrets, so a misconfigured demo is never open.
const required = ['DEMO_PASSWORD_HASH', 'SESSION_SECRET', 'VONAGE_API_KEY', 'VONAGE_API_SECRET'] as const;
const missing = required.filter((name) => !process.env[name]);
if (missing.length > 0) throw new Error(`Missing env: ${missing.join(', ')} (see apps/api/.env.local)`);
const env = (name: (typeof required)[number]) => process.env[name] as string;
const webDist = process.env['WEB_DIST'] ?? new URL('../../web/dist/', import.meta.url).pathname;

const app = buildApp(
  {},
  {
    auth: {
      passwordHash: env('DEMO_PASSWORD_HASH'),
      sessionSecret: env('SESSION_SECRET'),
      verifier: vonageVerifier(env('VONAGE_API_KEY'), env('VONAGE_API_SECRET'), (url, init) => fetch(url, init)),
    },
    ...(existsSync(webDist) ? { webDist } : {}),
  },
);
await app.listen({ port, host });
console.log(`api listening on http://${host}:${port}`);
