// Writes .br and .gz next to every compressible file in the web build, so the
// server can hand out compressed bytes without compressing per request.
// Runs after the service-worker build, so the precache list stays unchanged.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const dir = process.argv[2];
const EXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.wasm', '.geojson', '.txt']);
const walk = (path) => (statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => walk(join(path, name))) : [path]);

let count = 0;
let before = 0;
let after = 0;
for (const file of walk(dir)) {
  if (!EXT.has(extname(file))) continue;
  const raw = readFileSync(file);
  if (raw.length < 1024) continue;
  const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
  const gz = gzipSync(raw, { level: 9 });
  if (br.length < raw.length * 0.9) writeFileSync(`${file}.br`, br);
  if (gz.length < raw.length * 0.9) writeFileSync(`${file}.gz`, gz);
  count += 1;
  before += raw.length;
  after += br.length;
}
console.log(`precompressed ${count} files: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB (br)`);
