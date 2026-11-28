// Records live SLF, ALBINA and Overpass responses for every regional preset.
// Usage: npm run record:regional -w @wander/api [-- presetId ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fetchRaw } from '../src/regional/evidence.ts';
import { PRESETS } from '../src/regional/presets.ts';

const root = new URL('../recorded/regional/', import.meta.url).pathname;
const only = process.argv.slice(2);
for (const preset of Object.values(PRESETS).filter((p) => only.length === 0 || only.includes(p.id))) {
  const raw = await fetchRaw((url, init) => fetch(url, { ...init, headers: { 'User-Agent': 'wander-prototype/0.0' } }), preset.line);
  const dir = join(root, preset.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'warning.json.gz'), gzipSync(JSON.stringify(raw.warning)));
  writeFileSync(join(dir, 'overpass.json.gz'), gzipSync(JSON.stringify(raw.overpass)));
  const meta = {
    recordedAt: new Date().toISOString(),
    preset: preset.id,
    errors: { ...raw.warning.errors, overpass: raw.overpassError },
    attribution: ['SLF', 'Lawinenwarndienst Euregio (avalanche.report), CC BY 4.0', 'EAWS micro-regions', '© OpenStreetMap-Mitwirkende, ODbL'],
  };
  writeFileSync(join(dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(preset.id, JSON.stringify(meta.errors));
  await new Promise((resolve) => setTimeout(resolve, 3000)); // Overpass fair use
}
