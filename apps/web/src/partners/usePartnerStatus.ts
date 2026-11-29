import { useCallback, useEffect, useState } from 'react';
import { useOnline } from '../offline/ui/useOffline.ts';
import { loadPartnerStatus, type PartnerStatusView } from './client.ts';

/** The partner check, loaded once per mount while online; `reload` asks again. */
export function usePartnerStatus() {
  const online = useOnline();
  const [status, setStatus] = useState<PartnerStatusView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    setBusy(true);
    loadPartnerStatus(AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]))
      .then((value) => { setStatus(value); setError(''); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Partner check failed'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [online, round]);
  const reload = useCallback(() => setRound((value) => value + 1), []);
  return { online, status, error, busy, reload };
}
