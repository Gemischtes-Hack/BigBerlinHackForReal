import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { isVoicePath, PHONON_RUNTIME, VOICE_FILES } from '../../src/voice/offline/files.ts';
import { dedupe } from '../../src/voice/offline/whisper.ts';

test('a repeated sentence and a cut-off repeat are dropped from the transcript', () => {
  assert.equal(dedupe('When does it get dark today? When does it get dark today?'), 'When does it get dark today?');
  assert.equal(dedupe('How far is it to the end of the tour? How far'), 'How far is it to the end of the tour?');
  assert.equal(dedupe('Where is water? Is there a hut?'), 'Where is water? Is there a hut?');
});

test('every phonon-tts file the offline voice stores exists in the package', () => {
  const root = dirname(createRequire(import.meta.url).resolve('phonon-tts/package.json'));
  for (const file of PHONON_RUNTIME) assert.ok(existsSync(join(root, file)), file);
});

test('the service worker takes every stored voice file and nothing of the companion model', () => {
  for (const file of VOICE_FILES) assert.ok(isVoicePath(file), file);
  assert.equal(isVoicePath('/models/wander-lfm2.5-350m-r11-short-Q4_K_M.gguf'), false);
});
