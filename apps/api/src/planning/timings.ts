import type { Fetch } from './providers.ts';

/** Time per provider host for one planning run, so slow steps show up in the API log. */
export function timedFetch(f: Fetch): { fetch: Fetch; summary(totalMs: number): string } {
  const hosts = new Map<string, { calls: number; ms: number; slowestMs: number; failed: number }>();
  const fetch: Fetch = async (url, init) => {
    const host = new URL(url).host;
    const started = performance.now();
    let ok = false;
    try {
      const response = await f(url, init);
      ok = response.ok;
      return response;
    } finally {
      const ms = performance.now() - started;
      const entry = hosts.get(host) ?? { calls: 0, ms: 0, slowestMs: 0, failed: 0 };
      entry.calls += 1;
      entry.ms += ms;
      entry.slowestMs = Math.max(entry.slowestMs, ms);
      if (!ok) entry.failed += 1;
      hosts.set(host, entry);
    }
  };
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  const summary = (totalMs: number) =>
    [`${s(totalMs)} gesamt`, ...[...hosts].sort(([, a], [, b]) => b.ms - a.ms).map(([host, t]) =>
      `${host} ${t.calls}× ${s(t.ms)} (max ${s(t.slowestMs)}${t.failed ? `, ${t.failed} fehlgeschlagen` : ''})`)].join(' · ');
  return { fetch, summary };
}
