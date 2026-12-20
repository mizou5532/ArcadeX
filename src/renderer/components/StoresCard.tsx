import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FilePlus2 } from 'lucide-react';
import { platformColor, platformName, STORE_PLATFORMS } from '@shared/platforms';
import type { StoreStatus } from '@shared/types';
import { api } from '../bridge';
import { useStoreStatus, useToast } from '../hooks';
import { actionErrorMessage } from '../toast';
import { PlatformIcon } from './PlatformBadge';
import { t } from '@shared/i18n';

const BTN = 'ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text disabled:opacity-60';
const PRIMARY = 'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent disabled:opacity-60';
const INPUT = 'h-11 w-full rounded-[12px] border border-fg/12 bg-bg px-3.5 text-sm text-text outline-none placeholder:text-muted focus:border-accent';

/** Même limite que le processus principal (titre d'un jeu ajouté à la main). */
const MAX_TITLE = 200;

/** Lanceurs sans version Mac lue par ArcadeX : « non détecté » serait trompeur sur un Mac. */
const WINDOWS_ONLY_ON_MAC = new Set<StoreStatus['platform']>(['ubisoft', 'ea', 'amazon', 'rockstar']);

/** Ligne d'état d'une plateforme : nombre de jeux, ou pourquoi il n'y en a pas. */
export function storeStatusText(s: StoreStatus, computer: string, isMac = false): string {
  if (!s.enabled) return t('Désactivé');
  if (s.error) return s.error;
  if (s.games > 0) return s.games === 1 ? t('1 jeu') : t('{games} jeux', { games: s.games });
  if (s.platform === 'manual') return t('Aucun jeu ajouté');
  if (isMac && !s.detected) {
    // Xbox : les jeux PC Xbox n'existent que sous Windows, mais le compte Xbox se connecte aussi sur Mac.
    if (s.platform === 'xbox') return t('Jeux PC Xbox : Windows seulement. Connecte ton compte Xbox pour voir tes jeux.');
    if (WINDOWS_ONLY_ON_MAC.has(s.platform)) return t('Windows seulement pour l’instant');
  }
  return s.detected ? t('Aucun jeu installé') : t('Non détecté sur {computer}', { computer });
}

/**
 * Réglages › Autres plateformes (spec 2026-12-06-connecteurs §5.5) : les lanceurs lus sur ce PC, activables
 * un à un, et l'ajout d'un jeu à la main (programme, raccourci ou application choisi dans le sélecteur du système).
 */
export function StoresCard() {
  const client = useQueryClient();
  const toast = useToast();
  const { data: status } = useStoreStatus();
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<{ path: string; title: string } | null>(null);
  const isMac = api.platform() === 'darwin';
  const computer = isMac ? t('ce Mac') : t('ce PC');

  const toggle = async (s: StoreStatus) => {
    // Une plateforme à la fois : chaque changement relit la bibliothèque.
    setBusy(true);
    try {
      client.setQueryData(['stores'], await api.setStoreEnabled(s.platform, !s.enabled));
    } catch (e) {
      toast(actionErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const choose = async () => {
    setChoosing(true);
    try {
      const picked = await api.chooseManualGame();
      if (picked) setForm({ path: picked.path, title: picked.title });
    } catch (e) {
      toast(actionErrorMessage(e));
    } finally {
      setChoosing(false);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const title = form?.title.trim();
    if (!form || !title) return;
    setAdding(true);
    try {
      await api.addManualGame({ title, path: form.path });
      setForm(null);
      toast(t('« {title} » a été ajouté à ta bibliothèque.', { title }));
      void client.invalidateQueries({ queryKey: ['stores'] });
    } catch (err) {
      toast(actionErrorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  return (
    <section aria-labelledby="stores-title" className="flex flex-col gap-4 rounded-[22px] border border-fg/[.08] bg-surface p-7">
      <div className="flex flex-col gap-1">
        <h2 id="stores-title" className="m-0 font-display text-xl font-extrabold">
          {t('Autres plateformes')}
        </h2>
        <p className="m-0 text-xs leading-relaxed text-subtle">
          {t('Les jeux installés par les autres lanceurs sont trouvés sur {computer}, sans connexion à un compte. Coupe une plateforme pour masquer ses jeux de la bibliothèque.', { computer })}
        </p>
      </div>

      {!status ? (
        <span className="text-sm text-subtle">{t('Recherche des jeux sur {computer}…', { computer })}</span>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-fg/[.06] p-0">
          {STORE_PLATFORMS.map((platform) => {
            const s = status.find((x) => x.platform === platform) ?? { platform, enabled: true, detected: false, games: 0 };
            const name = platformName(platform);
            return (
              <li key={platform} aria-label={name} className="flex items-center gap-3.5 py-3">
                <span
                  style={{ color: platformColor(platform) }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fg/[.06]"
                >
                  <PlatformIcon platform={platform} size={18} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-semibold text-text">{name}</span>
                  <span className={`text-xs ${s.enabled && s.error ? 'font-medium text-red-400' : 'text-subtle'}`}>{storeStatusText(s, computer, isMac)}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label={name}
                  aria-checked={s.enabled}
                  disabled={busy}
                  onClick={() => void toggle(s)}
                  className={`relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-wait disabled:opacity-60 ${s.enabled ? 'bg-accent' : 'bg-fg/15'}`}
                >
                  <span className={`block h-5 w-5 rounded-full bg-on-light transition-transform ${s.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {form ? (
        <form onSubmit={(e) => void add(e)} className="flex flex-col gap-2.5 rounded-[16px] bg-bg/60 p-4">
          <label htmlFor="manual-title" className="text-sm font-semibold text-text">
            {t('Nom du jeu')}
          </label>
          <input
            id="manual-title"
            type="text"
            value={form.title}
            maxLength={MAX_TITLE}
            autoFocus
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className={INPUT}
          />
          <span className="truncate text-xs text-subtle" title={form.path}>
            {form.path}
          </span>
          <div className="flex flex-wrap gap-2.5">
            <button type="submit" disabled={adding || !form.title.trim()} className={PRIMARY}>
              {t('Ajouter')}
            </button>
            <button type="button" disabled={adding} onClick={() => setForm(null)} className={BTN}>
              {t('Annuler')}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-subtle">
            {t('Un jeu sans lanceur, d’un autre site ou un émulateur ? Choisis')}{' '} {isMac ? t('son application') : t('son programme ou son raccourci')}.
          </span>
          <button type="button" disabled={choosing} onClick={() => void choose()} className={BTN}>
            <FilePlus2 size={16} aria-hidden />
            {t('Ajouter un jeu…')}
          </button>
        </div>
      )}
    </section>
  );
}
