import { useCallback, useEffect, useState } from 'react';
import { QrCode } from '../share/QrCode.tsx';
import './handoff.css';

type Link = { url: string; expiresAt: string };

/**
 * guest-mode: a one-time link (10 minutes) that opens the same account on a
 * phone, shown as a QR code. Plan on the computer, scan, save offline.
 */
export function PhoneHandoff({ open = false }: { open?: boolean }) {
  const [link, setLink] = useState<Link | 'loading' | 'error' | null>(null);
  const [copied, setCopied] = useState(false);
  const issue = useCallback(async () => {
    setLink('loading');
    setCopied(false);
    try {
      const response = await fetch('/api/auth/handoff', { method: 'POST', credentials: 'same-origin' });
      if (!response.ok) throw new Error(String(response.status));
      setLink((await response.json()) as Link);
    } catch {
      setLink('error');
    }
  }, []);
  useEffect(() => {
    if (open) void issue();
  }, [open, issue]);

  if (link === null) {
    return (
      <button type="button" className="handoff-start" onClick={() => void issue()}>
        Continue on your phone
      </button>
    );
  }
  return (
    <div className="handoff" role="group" aria-label="Continue on your phone">
      <p className="handoff-title">Continue on your phone</p>
      {link === 'loading' && <p className="handoff-note">Making a link …</p>}
      {link === 'error' && <p className="handoff-note" role="alert">No link right now. Check the connection and try again.</p>}
      {typeof link === 'object' && (
        <>
          <QrCode value={link.url} label="QR code that opens your tours on your phone" />
          <p className="handoff-note">Scan it with the phone camera. The link works once, for 10 minutes, and opens the same tours there.</p>
          <button
            type="button"
            className="handoff-copy"
            onClick={() => void navigator.clipboard?.writeText(link.url).then(() => setCopied(true), () => setCopied(false))}
          >
            {copied ? 'Link copied' : 'Copy link'}
          </button>
        </>
      )}
      {link !== 'loading' && (
        <button type="button" className="handoff-again" onClick={() => void issue()}>
          New code
        </button>
      )}
    </div>
  );
}
