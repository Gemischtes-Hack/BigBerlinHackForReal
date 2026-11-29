/** Copies the phonon-tts runtime the offline voice loads into public/voice/phonon/. */
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { PHONON_RUNTIME } from '../src/voice/offline/files.ts';

const from = dirname(createRequire(import.meta.url).resolve('phonon-tts/package.json'));
const to = resolve(import.meta.dirname, '../public/voice/phonon');

for (const file of PHONON_RUNTIME) {
  await mkdir(dirname(join(to, file)), { recursive: true });
  await copyFile(join(from, file), join(to, file));
}
console.log(`phonon-tts runtime: ${PHONON_RUNTIME.length} files in ${to}`);
