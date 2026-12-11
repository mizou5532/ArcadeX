import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, FolderSync, RefreshCw } from 'lucide-react';
import type { SyncState } from '@shared/types';
import { api } from '../bridge';
import { timeAgo } from './FriendActivity';
import { t } from '@shared/i18n';

const BTN = 'ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text disabled:opacity-60';
const PRIMARY = 'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent transition-transform hover:scale-[1.02] disabled:opacity-60';

/** Réglages › Synchronisation PC ↔ Mac (spec 2026-11-29-macos-sync-design §6). */
export function SyncCard() {
  const [state, setState] = useState<SyncState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void api.getSync().then((s) => alive && setState(s)).catch(() => undefined);
    const off = api.onSyncChanged((s) => setState(s));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const run = (p: Promise<SyncState | null>) => {
    setBusy(true);
    void p
      .then((s) => s && setState(s))
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };

  const on = !!state && state.status !== 'off';
  const otherSystem = api.platform() === 'darwin' ? t('ton PC') : t('ton Mac');
  let status: React.ReactNode = null;
  if (state?.status === 'syncing') status = <span className="text-subtle">{t('Synchronisation…')}</span>;
  else if (state?.status === 'error') status = <span role="alert" className="font-medium text-red-400">{state.error}</span>;
  else if (state?.status === 'ok' && state.lastSyncAt)
    status = (
      <span className="inline-flex items-center gap-1.5 text-recent">
        <CheckCircle2 size={14} aria-hidden />
        {t('Synchronisé · {toLowerCase}', { toLowerCase: timeAgo(state.lastSyncAt).toLowerCase() })}
        {state.otherDevice ? t(' · avec {otherDevice}', { otherDevice: state.otherDevice }) : ''}
      </span>
    );
  else if (on) status = <span className="text-subtle">{t('Jamais synchronisé')}</span>;

  return (
    <section aria-labelledby="sync-title" className="flex flex-col gap-4 rounded-[22px] border border-fg/[.08] bg-surface p-7">
      <div className="flex flex-col gap-1">
        <h2 id="sync-title" className="m-0 font-display text-xl font-extrabold">
          {t('Synchronisation PC ↔ Mac')}
        </h2>
        <p className="m-0 text-xs leading-relaxed text-subtle">
          {t('Favoris, collections, suivi, notes, journal, « À faire », liens, images perso (adresses web), jeux masqués et historique de jeu, partagés avec {otherSystem}. Choisis le même dossier cloud sur les deux ordinateurs (OneDrive, iCloud Drive, Dropbox ou Google Drive). Les clés et connexions restent propres à chaque ordinateur.', { otherSystem })}
        </p>
      </div>
      {on && state?.folder && (
        <div className="flex flex-col gap-1 rounded-xl bg-fg/[.04] px-4 py-3 text-sm">
          <span className="truncate font-semibold text-text" title={state.folder}>
            {state.folder}
          </span>
          {status && <span className="text-xs">{status}</span>}
          {state.status === 'ok' && state.warning && (
            <span role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-text">
              <AlertTriangle size={14} aria-hidden className="mt-px shrink-0" />
              {state.warning}
            </span>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2.5">
        <button type="button" disabled={busy} className={on ? BTN : PRIMARY} onClick={() => run(api.chooseSyncFolder())}>
          <FolderSync size={16} aria-hidden />
          {on ? t('Changer de dossier') : t('Choisir le dossier de synchro')}
        </button>
        {on && (
          <>
            <button type="button" disabled={busy || state?.status === 'syncing'} className={BTN} onClick={() => run(api.syncNow())}>
              <RefreshCw size={16} aria-hidden className={state?.status === 'syncing' ? 'animate-spin' : ''} />
              {t('Synchroniser maintenant')}
            </button>
            <button type="button" disabled={busy} className={BTN} onClick={() => run(api.stopSync())}>
              <CloudOff size={16} aria-hidden />
              {t('Arrêter')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
