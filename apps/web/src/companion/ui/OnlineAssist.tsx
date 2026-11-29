import type { Tour } from '@wander/contracts';
import type { Exchange } from '@wander/offline/companion';
import { useEffect, useState } from 'react';
import { askOnline, offersOnline, type OnlineAnswer } from './online-assist.ts';

/**
 * After a question the device could not place: "Ask online (Gemini)", with the
 * stored tour as context. Hidden offline; an emergency opens the 112 view instead.
 */
export function OnlineAssist({ exchange, online, tour, tourId, onEmergency }: {
  exchange: Exchange;
  online: boolean;
  tour: Tour | null;
  tourId?: string | undefined;
  onEmergency: () => void;
}) {
  const [result, setResult] = useState<OnlineAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setResult(null); setError(''); setBusy(false); }, [exchange]);
  if (!online || !offersOnline(exchange.understood.command, exchange.understood.emergency.emergency, exchange.sentence)) return null;

  const ask = async () => {
    setBusy(true);
    setError('');
    try {
      const answer = await askOnline({ question: exchange.sentence, lang: exchange.answer.lang, tourId, tour }, AbortSignal.timeout(30_000));
      if ('emergency' in answer) return onEmergency();
      setResult(answer);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Online answer unavailable.');
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <article className="panel companion-answer companion-online" aria-live="polite" data-testid="online-answer">
        <p className="companion-online-label"><span className="badge">Online answer · Gemini</span></p>
        <p className="companion-headline">{result.answer}</p>
        <footer className="evidence-note">
          <p>Not checked against the stored tour. In an emergency call 112.</p>
          <p className="companion-timing">{result.model} · {new Date(result.checkedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</p>
        </footer>
      </article>
    );
  }
  return (
    <div className="companion-online-offer">
      <button type="button" className="button" onClick={() => void ask()} disabled={busy} data-testid="ask-online">
        {busy ? 'Asking Gemini …' : 'Ask online (Gemini)'}
      </button>
      {error && <p role="alert" className="companion-online-error">{error}</p>}
    </div>
  );
}
