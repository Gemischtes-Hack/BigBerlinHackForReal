/**
 * Second build step: bundles the service worker after the app, so it can carry
 * the list of shell files to precache. Prepared packs are left out; they are
 * downloaded on request and stored by the pack library.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import { defineConfig } from 'vite';

const dist = resolve(import.meta.dirname, 'dist');
// Offline voice files live in their own cache, stored once by the page.
const EXCLUDED = [/^packs\//, /^voice\//, /^sw\.js$/, /\.map$/, /^\.vite\//];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [relative(dist, join(dir, entry.name)).split(sep).join('/')],
  );
}

const files = walk(dist)
  .filter((path) => !EXCLUDED.some((pattern) => pattern.test(path)))
  .sort();
const digest = createHash('sha256');
for (const path of files) digest.update(path).update(readFileSync(join(dist, path)));

export default defineConfig({
  publicDir: false,
  define: {
    __SHELL__: JSON.stringify({ buildId: digest.digest('hex').slice(0, 16), files: files.map((path) => `/${path}`) }),
  },
  build: {
    target: 'es2023',
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: resolve(import.meta.dirname, 'sw/sw.ts'),
      formats: ['es'],
      fileName: () => 'sw.js',
    },
  },
});
