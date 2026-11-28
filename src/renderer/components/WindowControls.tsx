import { Minus, Square, X } from 'lucide-react';
import { api } from '../bridge';

const BTN = 'ghost no-drag flex h-9 w-10 items-center justify-center rounded-lg text-muted hover:text-text';

export function WindowControls() {
  return (
    <div className="ml-2 flex items-center">
      <button type="button" aria-label="Réduire" className={BTN} onClick={() => api.windowControl('minimize')}>
        <Minus size={16} />
      </button>
      <button type="button" aria-label="Agrandir" className={BTN} onClick={() => api.windowControl('maximize')}>
        <Square size={13} />
      </button>
      <button type="button" aria-label="Fermer" className={`${BTN} hover:!bg-red-500/80`} onClick={() => api.windowControl('close')}>
        <X size={16} />
      </button>
    </div>
  );
}
