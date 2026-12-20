import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { api } from '../bridge';
import { t } from '@shared/i18n';

const BTN = 'ghost no-drag flex h-9 w-10 @max-[62rem]:w-8 items-center justify-center rounded-lg text-muted hover:text-text';

/** Largeur des boutons natifs de Windows (CSS px, zoom compris) ; repli : 3 × 46 px. */
const NATIVE_CONTROLS_WIDTH = 'calc(100vw - env(titlebar-area-x, calc(100vw - 138px)) - env(titlebar-area-width, 0px))';

/**
 * N° 36 : sous Windows, les boutons sont ceux du système (Snap au survol d'« Agrandir ») : on
 * réserve seulement leur place. Ailleurs, boutons dessinés avec l'icône Agrandir / Restaurer.
 */
export function WindowControls() {
  const native = api.nativeWindowControls();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (native) return;
    let alive = true;
    void api.getWindowState().then((s) => alive && setMaximized(s.maximized)).catch(() => undefined);
    const off = api.onWindowState((s) => setMaximized(s.maximized));
    return () => {
      alive = false;
      off();
    };
  }, [native]);

  // Mac : les feux tricolores sont à gauche (place réservée par la barre du haut) : rien à droite.
  if (native && api.platform() === 'darwin') return null;
  if (native) return <div aria-hidden data-testid="native-controls-space" className="-mr-6 @max-[74rem]:-mr-4 @max-[62rem]:-mr-3 shrink-0 self-stretch" style={{ width: NATIVE_CONTROLS_WIDTH }} />;

  return (
    <div className="ml-2 @max-[62rem]:ml-1 flex items-center">
      <button type="button" aria-label={t('Réduire')} className={BTN} onClick={() => api.windowControl('minimize')}>
        <Minus size={16} />
      </button>
      <button type="button" aria-label={maximized ? t('Restaurer') : t('Agrandir')} className={BTN} onClick={() => api.windowControl('maximize')}>
        {maximized ? <Copy size={13} className="-scale-x-100" /> : <Square size={13} />}
      </button>
      <button type="button" aria-label={t('Fermer')} className={`${BTN} hover:!bg-red-500/80`} onClick={() => api.windowControl('close')}>
        <X size={16} />
      </button>
    </div>
  );
}
