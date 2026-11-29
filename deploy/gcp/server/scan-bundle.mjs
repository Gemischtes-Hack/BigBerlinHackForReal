// Fails (exit 1) when the built web app contains anything that looks like a
// provider key. Runs inside the image build, where no secrets exist, so it
// guards against keys committed to the repo or passed as VITE_* variables
// (Vite inlines the whole import.meta.env object into the bundle).
// Usage: node scan-bundle.mjs <dir> [--values-from-stdin] [--values-only]
//   --values-from-stdin: also fail on exact secret values, one per line on
//   stdin (deploy.sh pipes them in; they are never printed).
//   --values-only: skip the patterns (for scanning source trees, where key
//   variable names legitimately appear).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scan-bundle.mjs <dist-dir> [--values-from-stdin]');
  process.exit(2);
}

const PATTERNS = [
  ['google-api-key', /AIza[0-9A-Za-z_-]{35}/],
  ['google-ai-key', /\bAQ\.[0-9A-Za-z_.-]{40,}/],
  ['openrouter-key', /sk-or-(v1-)?[0-9A-Za-z]{20,}/],
  ['gradium-key', /gsk_[0-9A-Za-z_-]{20,}/],
  ['tavily-key', /tvly-[0-9A-Za-z_-]{16,}/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['database-url-with-password', /postgres(ql)?:\/\/[^\s:/@'"`]+:[^\s@'"`]+@/],
  ['secret-env-name', /\b(GEMINI|GRADIUM|TAVILY|OPENROUTER)_API_KEY\b|\bVONAGE_API_SECRET\b|\bSESSION_SECRET\b|\bDEMO_PASSWORD_HASH\b/],
  ['vite-secret-var', /\bVITE_[A-Z0-9_]*(API_?KEY|SECRET|PASSWORD|_TOKEN)\b/],
];

const valuesOnly = process.argv.includes('--values-only');
let values = [];
if (process.argv.includes('--values-from-stdin')) {
  values = readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter((s) => s.length >= 8);
}

function walk(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).filter((name) => !SKIP_DIRS.has(name)).flatMap((name) => walk(join(path, name)));
}

const SKIP = /\.(png|jpg|jpeg|webp|ico|woff2?|gz|br|wasm|pbf|bin|gguf|safetensors)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git']);
const findings = [];
let scanned = 0;
for (const file of walk(dir)) {
  if (SKIP.test(file)) continue;
  const text = readFileSync(file, 'latin1');
  scanned += 1;
  if (!valuesOnly) for (const [name, pattern] of PATTERNS) if (pattern.test(text)) findings.push(`${relative(dir, file)}: ${name}`);
  // Exact values: report only that a value matched, never which.
  if (values.some((value) => text.includes(value))) findings.push(`${relative(dir, file)}: exact-secret-value`);
}

if (findings.length) {
  console.error(`KEY SCAN FAILED (${findings.length} finding(s)):\n  ${findings.join('\n  ')}`);
  process.exit(1);
}
console.log(`key scan clean: ${scanned} text files in ${dir}${values.length ? `, ${values.length} exact values checked` : ''}`);
