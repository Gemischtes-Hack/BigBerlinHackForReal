// Local test environment: API in test mode (no SMS, fixed code, seeded test account) plus the web dev server.
// Usage: npm run dev   → open http://localhost:5173
import { spawn, type ChildProcess } from 'node:child_process';

const children: ChildProcess[] = [];

function run(name: string, args: string[], env: NodeJS.ProcessEnv = {}): void {
  const child = spawn('npm', args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = (chunk: Buffer) =>
    chunk
      .toString()
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => `[${name}] ${line}\n`)
      .join('');
  child.stdout?.on('data', (chunk: Buffer) => process.stdout.write(prefix(chunk)));
  child.stderr?.on('data', (chunk: Buffer) => process.stderr.write(prefix(chunk)));
  child.on('exit', (code) => {
    console.log(`[${name}] beendet (${code ?? 'signal'})`);
    stop(code ?? 1);
  });
  children.push(child);
}

let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

run('api', ['run', 'start', '-w', 'apps/api'], { WANDER_DEV: '1', HOST: '127.0.0.1' });
run('web', ['run', 'dev', '-w', 'apps/web']);
console.log('Testumgebung: http://localhost:5173  ·  Konto test@wander.local / wander-test  ·  SMS-Code 000000');
