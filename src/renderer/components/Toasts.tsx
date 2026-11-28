import { useEffect, useState } from 'react';
import { onToast } from '../toast';

interface Toast { id: number; message: string }
let nextId = 0;

export function Toasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(
    () =>
      onToast((message) => {
        const id = nextId++;
        setToasts((t) => [...t, { id, message }]);
        setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
      }),
    [],
  );
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} role="status" className="rounded-full border border-white/10 bg-[rgba(22,24,32,.96)] px-5 py-2.5 text-sm shadow-[0_12px_40px_rgba(0,0,0,.5)]">
          {t.message}
        </div>
      ))}
    </div>
  );
}
