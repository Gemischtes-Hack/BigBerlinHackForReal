import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { renderFixtureFiles } from './render-fixtures.ts';

const root = join(import.meta.dirname, '..', 'fixtures');
const checkOnly = process.argv.includes('--check');
const stale: string[] = [];

for (const [relativePath, content] of renderFixtureFiles()) {
  const target = join(root, relativePath);
  if (checkOnly) {
    let onDisk: string | null = null;
    try {
      onDisk = readFileSync(target, 'utf8');
    } catch {
      onDisk = null;
    }
    if (onDisk !== content) stale.push(relativePath);
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  console.log(`wrote fixtures/${relativePath} (${Buffer.byteLength(content)} bytes)`);
}

if (checkOnly) {
  if (stale.length > 0) {
    console.error(`Fixture files differ from the builder: ${stale.join(', ')}. Run npm run fixtures:write.`);
    process.exit(1);
  }
  console.log('Fixture files match the builder.');
}
