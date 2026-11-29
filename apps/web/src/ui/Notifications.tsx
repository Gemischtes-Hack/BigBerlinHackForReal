import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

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
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (state === 'pending') return;
    const lifetime = state === 'error' ? 2800 : 1400;
    const fade = window.setTimeout(() => setLeaving(true), lifetime - 140);
    const remove = window.setTimeout(() => dismiss(id), lifetime);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(remove);
    };
  }, [dismiss, id, state]);

  return (
    <div className="action-toast" data-state={state} data-leaving={leaving || undefined}>
      <p role="status">
        {state === 'pending' && <LoadingIndicator />}
        {text}
      </p>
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
      <div className="action-toasts" role="region" aria-label="Notifications">
        {notices.map((notice) => <Toast key={notice.id} notice={notice} dismiss={actions.dismiss} />)}
      </div>
    </Notifications>
  );
}
