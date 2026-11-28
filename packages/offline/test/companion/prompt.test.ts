import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROMPT_HINT,
  SHORT_TASK_DESCRIPTION,
  TASK_DESCRIPTION,
  messagesFor,
  splitPrompt,
  type ChatMessage,
} from '../../src/companion/index.ts';

// ChatML as LFM2 formats it
const chatml = async (messages: ChatMessage[]): Promise<string> =>
  '<|startoftext|>' +
  messages.map((message) => `<|im_start|>${message.role}\n${message.content}<|im_end|>\n`).join('') +
  '<|im_start|>assistant\n';

test('each model gets the system prompt it was trained with', () => {
  const sentence = 'Wie weit noch?';
  assert.deepEqual(messagesFor({ prompt: 'task' }, sentence)[0], { role: 'system', content: TASK_DESCRIPTION });
  assert.deepEqual(messagesFor({ prompt: 'short' }, sentence), [
    { role: 'system', content: 'Befehl als JSON.' },
    { role: 'user', content: sentence },
  ]);
  assert.equal(SHORT_TASK_DESCRIPTION, 'Befehl als JSON.');
  assert.deepEqual(messagesFor({ prompt: 'hint' }, sentence), [
    { role: 'user', content: `${sentence}\n${PROMPT_HINT}` },
  ]);
  assert.deepEqual(messagesFor({ prompt: 'none' }, sentence), [{ role: 'user', content: sentence }]);
  const older = messagesFor({ prompt: 'task', trainedTaskDescription: 'Alte Fassung.' }, sentence);
  assert.equal(older[0]?.content, 'Alte Fassung.');
});

test('the fixed prefix and the per-question tail rebuild the full prompt', async () => {
  const sentence = "Wo gibt's Wasser?";
  for (const prompt of ['task', 'short', 'hint', 'none'] as const) {
    const { prefix, tail } = await splitPrompt({ prompt }, chatml);
    assert.equal(prefix + sentence + tail, await chatml(messagesFor({ prompt }, sentence)), prompt);
  }
  const task = await splitPrompt({ prompt: 'task' }, chatml);
  assert.ok(task.prefix.includes(TASK_DESCRIPTION));
  assert.equal(task.tail, '<|im_end|>\n<|im_start|>assistant\n');
  assert.equal((await splitPrompt({ prompt: 'hint' }, chatml)).prefix, '<|startoftext|><|im_start|>user\n');
});

test('a chat template that drops the sentence is refused', async () => {
  await assert.rejects(
    splitPrompt({ prompt: 'none' }, async () => 'fixed'),
    /ohne Platz/,
  );
});
