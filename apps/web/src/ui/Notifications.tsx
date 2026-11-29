import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CloseIcon } from './icons.tsx';

type Outcome = 'success' | 'error';
type FinishNotice = (text: string, outcome?: Outcome) => void;

interface Notice {
  id: number;
  text: string;
  state: 'pending' | Outcome;
}

const Notifications = createContext<(text: string) => FinishNotice>(() => {
  throw new Error('NotificationProvider is required');
});

export const useStartNotice = () => useContext(Notifications);

export function LoadingIndicator() {
  return <span className="loading-indicator" aria-hidden="true" />;
}

function Toast({ notice, dismiss }: { notice: Notice; dismiss(id: number): void }) {
  const { id, text, state } = notice;
  useEffect(() => {
    if (state !== 'success') return;
    const timeout = window.setTimeout(() => dismiss(id), 6000);
    return () => window.clearTimeout(timeout);
  }, [dismiss, id, state]);

  return (
    <div className="action-toast" data-state={state}>
      <p role="status">
        {state === 'pending' && <LoadingIndicator />}
        {text}
      </p>
      {state !== 'pending' && <button type="button" className="icon-button" aria-label="Meldung schließen" onClick={() => dismiss(id)}><CloseIcon size={16} /></button>}
    </div>
  );
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextId = useRef(0);
  const [actions] = useState(() => ({
    start(text: string): FinishNotice {
      const id = ++nextId.current;
      setNotices((current) => [...current, { id, text, state: 'pending' }]);
      return (result, outcome = 'success') => {
        setNotices((current) => current.map((notice) => notice.id === id ? { id, text: result, state: outcome } : notice));
      };
    },
    dismiss(id: number) {
      setNotices((current) => current.filter((notice) => notice.id !== id));
    },
  }));

  return (
    <Notifications value={actions.start}>
      {children}
      <div className="action-toasts" aria-label="Meldungen">
        {notices.map((notice) => <Toast key={notice.id} notice={notice} dismiss={actions.dismiss} />)}
      </div>
    </Notifications>
  );
}
