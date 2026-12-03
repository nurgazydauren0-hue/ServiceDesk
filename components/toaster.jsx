'use client';

// Success messages as toasts: they slide in at the corner and leave on their own,
// so the page does not jump. Errors stay inline next to the form they belong to.
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, X } from 'lucide-react';
import { useLanguage } from './language-provider';
import './toaster.css';

const EVENT = 'servicedesk:toast';
const MAX_TOASTS = 3;

/** Show a success toast with already translated text. */
let last = { text: '', at: 0 };
export function showToast(text) {
  if (typeof window === 'undefined' || !text) return;
  // The same message twice within a moment is one event (e.g. a message re-rendered after reload).
  const now = Date.now();
  if (last.text === text && now - last.at < 800) return;
  last = { text, at: now };
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { text } }));
}

// Long messages (e.g. "pass the temporary password") stay a little longer.
const lifetime = (text) => Math.min(9000, 3500 + text.length * 45);

export default function Toaster() {
  const { t } = useLanguage();
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  const timers = useRef(new Map());

  function dismiss(id) {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)));
    setTimeout(() => setToasts((list) => list.filter((toast) => toast.id !== id)), 220);
  }

  useEffect(() => {
    function onToast(event) {
      const id = (nextId.current += 1);
      const { text } = event.detail;
      setToasts((list) => [...list.slice(-(MAX_TOASTS - 1)), { id, text, leaving: false }]);
      timers.current.set(id, setTimeout(() => dismiss(id), lifetime(text)));
    }
    const pending = timers.current;
    window.addEventListener(EVENT, onToast);
    return () => {
      window.removeEventListener(EVENT, onToast);
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);

  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast${toast.leaving ? ' is-leaving' : ''}`}
          onMouseEnter={() => clearTimeout(timers.current.get(toast.id))}
          onMouseLeave={() => timers.current.set(toast.id, setTimeout(() => dismiss(toast.id), 2500))}
        >
          <CircleCheck size={18} aria-hidden="true" />
          <span>{toast.text}</span>
          <button type="button" aria-label={t('Закрыть')} onClick={() => dismiss(toast.id)}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
