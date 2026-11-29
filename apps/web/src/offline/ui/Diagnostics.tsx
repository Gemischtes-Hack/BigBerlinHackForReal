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
        ← Library
      </a>
      <h2>Diagnostics</h2>
      <dl className="facts" data-testid="diagnostics">
        <dt>Network per device</dt>
        <dd data-testid="diag-online">{online ? 'online' : 'offline'}</dd>
        <dt>Start</dt>
        <dd>{d?.standalone ? 'from home screen (standalone)' : 'in a browser tab'}</dd>
        <dt>Offline shell</dt>
        <dd data-testid="diag-shell">
          {d?.shell === 'ready'
            ? 'ready, restart works without server'
            : d?.shell === 'installing'
              ? 'setting up'
              : d?.shell === 'failed'
                ? `Error: ${d.shellError ?? 'unknown'}`
                : 'not available (dev mode or browser without service worker)'}
        </dd>
        <dt>Storage</dt>
        <dd>{d?.usageBytes !== undefined && d.quotaBytes !== undefined ? `${formatBytes(d.usageBytes)} of ${formatBytes(d.quotaBytes)}` : 'not reported by browser'}</dd>
        <dt>Protected from automatic removal</dt>
        <dd>{d?.persisted === true ? 'granted' : d?.persisted === false ? 'not granted' : 'not reported by browser'}</dd>
        <dt>App build</dt>
        <dd>{d?.buildId}</dd>
        <dt>Device</dt>
        <dd>{d?.userAgent}</dd>
        <dt>Recorded</dt>
        <dd>{formatInstant(record.recordedAt)}</dd>
      </dl>
      <Suspense fallback={null}>
        <CompanionStatus />
      </Suspense>
      <PartnerStatus />
      <h3>Record</h3>
      <p className="meta">Contains the browser’s user agent, network and storage state, and versions of saved tours. No location data.</p>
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
        {copied ? 'Copied' : 'Copy record'}
      </button>
      <pre className="record" data-testid="diag-record" tabIndex={0}>
        {text}
      </pre>
    </main>
  );
}
