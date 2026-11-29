import { lazy, Suspense, useState } from 'react';

import { loadLibrary, readDeviceState } from '../client.ts';
import { formatBytes, formatInstant } from './format.ts';
import { useOfflineValue, useOnline } from './useOffline.ts';
import { PartnerStatus } from '../../partners/PartnerStatus.tsx';

// field-companion: model and offline voice on this device; loads with this screen only
const CompanionStatus = lazy(() => import('../../companion/ui/CompanionStatus.tsx'));

/**
 * Device, network and data state on one screen, for acceptance records:
 * AGENTS.md asks to record device and network state for offline acceptance.
 */
export function Diagnostics() {
  const online = useOnline();
  const device = useOfflineValue(readDeviceState, [online]);
  const library = useOfflineValue(loadLibrary, []);
  const [copied, setCopied] = useState(false);

  const record = {
    recordedAt: new Date().toISOString(),
    device: device.value,
    tours: (library.value ?? []).map(({ entry, health }) => ({
      tourId: entry.tourId,
      title: entry.title,
      origin: entry.origin,
      packId: entry.active?.manifest.packId,
      packVersion: entry.active?.manifest.packVersion,
      dataAsOf: entry.active?.manifest.createdAt,
      savedAt: entry.active?.installedAt,
      verifiedAt: entry.active?.verifiedAt,
      bytes: entry.active?.manifest.totalBytes,
      assets: entry.active?.manifest.assets.length,
      health: health.state,
      missing: health.missing.length,
      missingOptional: health.missingOptional.length,
      transfer: entry.transfer
        ? { state: entry.transfer.state, reason: entry.transfer.reason, packVersion: entry.transfer.manifest?.packVersion, updatedAt: entry.transfer.updatedAt }
        : undefined,
    })),
  };
  const text = JSON.stringify(record, null, 2);
  const d = device.value;

  return (
    <main className="page">
      <a className="back" href="#/">
        ← Bibliothek
      </a>
      <h2>Diagnose</h2>
      <dl className="facts" data-testid="diagnostics">
        <dt>Netz laut Gerät</dt>
        <dd data-testid="diag-online">{online ? 'online' : 'offline'}</dd>
        <dt>Start</dt>
        <dd>{d?.standalone ? 'vom Home-Bildschirm (eigenständig)' : 'im Browser-Tab'}</dd>
        <dt>Offline-Hülle</dt>
        <dd data-testid="diag-shell">
          {d?.shell === 'ready'
            ? 'bereit, Neustart ohne Server möglich'
            : d?.shell === 'installing'
              ? 'wird eingerichtet'
              : d?.shell === 'failed'
                ? `Fehler: ${d.shellError ?? 'unbekannt'}`
                : 'nicht verfügbar (Entwicklungsmodus oder Browser ohne Service Worker)'}
        </dd>
        <dt>Speicher</dt>
        <dd>{d?.usageBytes !== undefined && d.quotaBytes !== undefined ? `${formatBytes(d.usageBytes)} von ${formatBytes(d.quotaBytes)}` : 'keine Angabe des Browsers'}</dd>
        <dt>Schutz vor automatischem Entfernen</dt>
        <dd>{d?.persisted === true ? 'zugesagt' : d?.persisted === false ? 'nicht zugesagt' : 'keine Angabe des Browsers'}</dd>
        <dt>App-Build</dt>
        <dd>{d?.buildId}</dd>
        <dt>Gerät</dt>
        <dd>{d?.userAgent}</dd>
        <dt>Zeitpunkt</dt>
        <dd>{formatInstant(record.recordedAt)}</dd>
      </dl>
      <Suspense fallback={null}>
        <CompanionStatus />
      </Suspense>
      <PartnerStatus />
      <h3>Protokoll</h3>
      <p className="meta">Enthält Gerätekennung des Browsers, Netz- und Speicherzustand sowie Versionen der gespeicherten Touren. Keine Standortdaten.</p>
      <button
        type="button"
        className="button"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? 'Kopiert' : 'Protokoll kopieren'}
      </button>
      <pre className="record" data-testid="diag-record" tabIndex={0}>
        {text}
      </pre>
    </main>
  );
}
