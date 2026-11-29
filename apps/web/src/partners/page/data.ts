import type { PartnerId } from '../client.ts';

/** Code links on the partner page point at main of the team repo. */
export const REPO = 'https://github.com/Gemischtes-Hack/BigBerlinHackForReal';
export const repoFile = (path: string): string => `${REPO}/blob/main/${path}`;

export interface PartnerCard {
  /** Key for the live check; absent when the API has no check for it (Aikido). */
  status?: PartnerId;
  key: string;
  name: string;
  /** What it does for the hiker, one line. */
  pitch: string;
  /** Screens in the app where it shows up. */
  where: string[];
  /** Thumbnail under /partners/<key>.webp and what it shows. */
  shot?: string;
  details: string[];
  code: string[];
  link?: { href: string; label: string };
  /** Shown instead of a live check. */
  fixedStatus?: { tone: 'pending' | 'ok'; label: string; detail: string };
}

export const PARTNER_CARDS: PartnerCard[] = [
  {
    status: 'distil',
    key: 'distil',
    name: 'Distil Labs',
    pitch: 'Answers questions on the trail without signal: a 229 MB model trained with Distil Labs runs on the phone.',
    where: ['On the trail (companion) → Save language model → ask a question', 'Benchmark page: base vs trained, both in your browser'],
    shot: 'The companion answering on the device',
    details: [
      'LFM2.5-350M student fine-tuned on the Distil platform in 13 rounds (teacher evaluations, synthetic data, training).',
      'Held-out English exact match 13 % → 98 %; GGUF Q4_K_M, 229 MB, answers offline in about 3 s.',
    ],
    code: [
      'tools/companion-training/export/distil.ts',
      'apps/web/src/companion/wllama-engine.ts',
      'packages/offline/src/companion',
      'apps/web/MODELS.md',
    ],
    link: { href: '/benchmark', label: 'Try the benchmark' },
  },
  {
    status: 'gradium',
    key: 'gradium',
    name: 'Gradium',
    pitch: 'Speak instead of typing and hear every answer: speech to text and text to speech online, the Phonon voice offline.',
    where: ['Plan → Speak', 'On the trail → Tap to speak, answers read aloud', 'My tours → Briefing before the start (spoken)'],
    shot: 'The spoken tour briefing',
    details: [
      'Online: Gradium ASR for the request and companion questions, Gradium TTS for answers and the streamed tour briefing.',
      'Offline: Phonon 31m runs in the browser (WebAssembly) and on iPhone (Core ML), so answers are spoken in airplane mode.',
    ],
    code: [
      'apps/api/src/voice/gradium.ts',
      'apps/api/src/voice/stream.ts',
      'apps/web/src/voice/offline/phonon.ts',
      'apps/web/src/briefing/BriefingPanel.tsx',
    ],
  },
  {
    status: 'gemini',
    key: 'gemini',
    name: 'Google Gemini',
    pitch: 'Plans a multi-day tour from one sentence, and helps in the companion when you are online.',
    where: ['Plan → Plan route (one sentence in, stages and huts out)', 'On the trail → Online assist (labelled; emergencies stay on the device)', 'My tours → Gear & food lists, briefing wording'],
    shot: 'The planner: one sentence in',
    details: [
      'gemini-3.8-flash reads the request with a response schema; each constraint is marked stated or assumed and stays editable.',
      'A planning agent with function calling (places, huts, BRouter stages, Tavily) submits a plan that the app measures and explains.',
    ],
    code: [
      'apps/api/src/planning/providers.ts',
      'apps/api/src/planning/agent.ts',
      'apps/api/src/companion/online.ts',
      'apps/web/src/companion/ui/OnlineAssist.tsx',
    ],
  },
  {
    status: 'google-cloud',
    key: 'google-cloud',
    name: 'Google Cloud',
    pitch: 'Runs the hosted app: your account, saved tours and the offline models come from Google Cloud.',
    where: ['Every screen (Cloud Run)', 'Sign-in, My tours (Cloud SQL)', 'My tours → Diagnose: model and voice files from the bucket'],
    shot: 'Diagnose: model served from Cloud Storage',
    details: [
      'Cloud Run (europe-west3) serves web app and API from one container, built by Cloud Build.',
      'Cloud SQL (PostgreSQL 17) via the connector; Cloud Storage holds the 229 MB GGUF and voice weights; Secret Manager holds every key.',
    ],
    code: [
      'deploy/gcp/Dockerfile',
      'deploy/gcp/server/server.mjs',
      'deploy/gcp/bucket.sh',
      'deploy/gcp/secrets.sh',
      'apps/api/src/persistence/postgres.ts',
    ],
  },
  {
    status: 'google-weather',
    key: 'google-weather',
    name: 'Google Weather API',
    pitch: 'Hourly forecast for each point along your route, at the time you will be there.',
    where: ['Map → Start check (forecast panel, “Google Weather” source)'],
    shot: 'Start check with the forecast sources',
    details: [
      'forecast/hours:lookup for each stage waypoint up to arrival, shown as its own model next to the ensembles.',
      'Cached 30 minutes and capped per day; in saved tours the values are hidden after one hour, as the terms require.',
    ],
    code: ['apps/api/src/providers/google-weather.ts', 'apps/api/src/forecast/routes.ts', 'packages/offline/src/source-limits.ts'],
  },
  {
    status: 'tavily',
    key: 'tavily',
    name: 'Tavily',
    pitch: 'Checks your gear against real products, with prices and the pages they come from.',
    where: ['My tours → Gear & food → Check gear', 'Plan → sources for huts and destinations (when the agent needs one)'],
    shot: 'Gear check result',
    details: [
      'Product search with prices and source links for missing gear; searches are counted and cached per run.',
      'In planning, the agent’s search_web tool finds pages about huts and closures; a page counts as context, never as proof.',
    ],
    code: ['apps/api/src/supplies/providers.ts', 'apps/api/src/planning/providers.ts'],
  },
  {
    status: 'vonage',
    key: 'vonage',
    name: 'Vonage',
    pitch: 'Someone at home knows your plan: SMS code at sign-up, plan by SMS, alert if you are late.',
    where: ['Sign-up and every sign-in → SMS code (Verify)', 'My tours → Share tour plan → SMS to the emergency contact', 'On the trail → late-return alert and “I’ve arrived”'],
    shot: 'Share tour plan with the SMS preview',
    details: [
      'Verify v2 sends the second-factor code; the Messages API sends the plan and the arrival message (GSM-7, max 6 SMS per hour).',
      '2FA with Vonage Verify: live — SMS code at sign-up and on every sign-in (/app). Share plan by SMS: test mode.',
    ],
    code: ['apps/api/src/auth/vonage.ts', 'apps/api/src/share/sms.ts', 'apps/api/src/alerts/routes.ts', 'apps/web/src/alerts/LateReturnAlert.tsx'],
  },
];

export const AIKIDO: PartnerCard = {
  key: 'aikido',
  name: 'Aikido',
  pitch: 'Security scan of the repository: code, dependencies, secrets and cloud configuration.',
  where: ['Repository Gemischtes-Hack/BigBerlinHackForReal'],
  details: ['The org repository is waiting for the Aikido GitHub App; results follow here once the scan has run.'],
  code: ['SECURITY.md'],
  fixedStatus: { tone: 'pending', label: 'Scan pending', detail: 'No Aikido scan of this repository yet' },
};

/** What we did for security, in plain words. */
export const SECURITY_MEASURES: string[] = [
  'All API keys stay on the server in Google Secret Manager, never in the browser.',
  'Full Content-Security-Policy and security headers (HSTS, nosniff, frame-ancestors none).',
  'Session cookies are HttpOnly, Secure and SameSite=Strict.',
  'Rate limits per network and daily cost caps on every paid call.',
  'Guest data is deleted after 48 hours.',
  'No credentials on public pages; this page and /benchmark need no sign-in.',
  'Cloud SQL is reached only through the Cloud SQL connector.',
  'Offline data stays on the device.',
  'The emergency flow never depends on the network or the model.',
  'npm audit: 0 vulnerabilities.',
  'No secrets in the git history (gitleaks over all branches).',
];
