import "./voice.css";
import { useState } from 'react';
import { usePreferences } from '../ui/hooks.ts';
import { VoiceInput } from './VoiceInput.tsx';

/**
 * Standalone page under `#voice` until route-planning lands its text input.
 * route-planning integrates by rendering <VoiceInput onTranscript={plan} />.
 */
export function VoicePlanner() {
  usePreferences();
  const [request, setRequest] = useState<string | null>(null);
  return (
    <main className="voice-page">
      <h1>Tour per Sprache planen</h1>
      <VoiceInput onTranscript={setRequest} />
      {request !== null && (
        <section className="panel voice-request" aria-label="Planungsanfrage" data-testid="voice-request">
          <h2>Planungsanfrage</h2>
          <p>{request}</p>
        </section>
      )}
    </main>
  );
}
