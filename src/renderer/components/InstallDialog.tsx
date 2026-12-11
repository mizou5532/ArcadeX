import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, ExternalLink, HardDrive, X } from 'lucide-react';
import { formatBytes } from '@shared/format';
import { installHint, openLauncherLabel } from '@shared/platforms';
import type { Game, InstallLibrary } from '@shared/types';
import { api } from '../bridge';
import { useLibrary } from '../hooks';
import { installErrorMessage, onInstallDialog } from '../install-dialog';
import { actionErrorMessage, emitToast } from '../toast';
import { CoverArt } from './ArtImage';
import { PlatformBadge } from './PlatformBadge';
import { t } from '@shared/i18n';

/** Bibliothèque choisie par défaut : la première où le jeu tient (le dossier de Steam d'abord). */
export function defaultLibrary(libs: readonly InstallLibrary[], required: number | null): InstallLibrary | null {
  const fits = (l: InstallLibrary) => required === null || l.freeBytes === null || l.freeBytes >= required;
  return libs.find((l) => l.isSteamFolder && fits(l)) ?? libs.find(fits) ?? libs[0] ?? null;
}

/** Monté une fois dans Shell : s'ouvre avec `openInstallDialog(id)`. */
export function InstallDialogHost() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => onInstallDialog(setId), []);
  const { data } = useLibrary();
  const game = id ? data?.games.find((g) => g.id === id) : undefined;
  if (!id || !game) return null;
  return <InstallDialog key={id} game={game} onClose={() => setId(null)} />;
}

export function InstallDialog({ game, onClose }: { game: Game; onClose: () => void }) {
  const isSteam = game.platform === 'steam';
  const options = useQuery({ queryKey: ['installOptions', game.id], queryFn: () => api.getInstallOptions(game.id), staleTime: 15_000, retry: false });
  const opts = options.data;
  const required = opts?.requiredBytes ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const installing = !game.installed && !!game.update && ['downloading', 'queued', 'paused'].includes(game.update.status);

  const chosen = useMemo(() => {
    const libs = opts?.libraries ?? [];
    return libs.find((l) => l.path === picked) ?? defaultLibrary(libs, required);
  }, [opts, picked, required]);
  const tooSmall = !!chosen && required !== null && chosen.freeBytes !== null && chosen.freeBytes < required;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const inApp = isSteam && !!opts?.canInstallInApp;
  const install = async () => {
    setError(null);
    setBusy(true);
    try {
      if (inApp && chosen) {
        await api.installInApp(game.id, chosen.path);
        emitToast(t("Installation de {title} lancée : la progression s'affiche dans Mises à jour.", { title: game.title }));
      } else {
        await api.install(game.id);
      }
      onClose();
    } catch (e) {
      const msg = installErrorMessage(e);
      if (msg) setError(msg);
      else {
        emitToast(actionErrorMessage(e));
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };
  const viaLauncher = async () => {
    try {
      await api.install(game.id);
      onClose();
    } catch (e) {
      emitToast(actionErrorMessage(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Installer {title}', { title: game.title })}
        className="flex max-h-[90vh] w-full max-w-[560px] flex-col gap-5 overflow-y-auto rounded-[24px] border border-fg/10 bg-popover p-6 shadow-[0_24px_80px_rgba(0,0,0,.65)]"
      >
        <div className="flex items-start gap-4">
          <div className="h-[84px] w-[56px] shrink-0 overflow-hidden rounded-xl bg-surface">
            <CoverArt game={game} compact />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="m-0 font-display text-xl font-extrabold text-text">{t('Installer')}</h2>
            <div className="flex items-center gap-2 text-sm font-semibold text-soft">
              <PlatformBadge platform={game.platform} size={12} />
              <span className="truncate">{game.title}</span>
            </div>
            <div className="text-sm text-subtle">
              {options.isLoading ? (
                t('Taille…')
              ) : required !== null ? (
                <>
                  {t('Espace nécessaire :')}{' '} <span className="font-semibold text-text">{formatBytes(required)}</span>
                </>
              ) : (
                t('Espace nécessaire : non communiqué par la boutique')
              )}
            </div>
          </div>
          <button type="button" aria-label={t('Fermer')} onClick={onClose} className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-subtle hover:bg-fg/10 hover:text-text">
            <X size={18} aria-hidden />
          </button>
        </div>

        {installing ? (
          <p className="m-0 rounded-[14px] border border-fg/[.06] bg-fg/[.03] px-4 py-3 text-sm text-soft">
            {t('L’installation est déjà en cours : suis sa progression dans le panneau Mises à jour (icône de téléchargement en haut).')}
          </p>
        ) : (
          <>
            {inApp && (
              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="mb-2 text-xs font-bold tracking-[0.1em] text-subtle">{t('OÙ L’INSTALLER')}</legend>
                {opts!.libraries.map((l) => {
                  const fits = required === null || l.freeBytes === null || l.freeBytes >= required;
                  const used = l.totalBytes && l.freeBytes !== null ? Math.round(((l.totalBytes - l.freeBytes) / l.totalBytes) * 100) : null;
                  const selected = chosen?.path === l.path;
                  return (
                    <label
                      key={l.path}
                      className={`flex cursor-pointer items-center gap-3 rounded-[14px] border px-4 py-3 transition-colors ${
                        selected ? 'border-accent/60 bg-accent/10' : 'border-fg/10 hover:bg-fg/[.04]'
                      }`}
                    >
                      <input type="radio" name="library" className="sr-only" checked={selected} onChange={() => setPicked(l.path)} />
                      <HardDrive size={18} aria-hidden className={selected ? 'text-accent-ink' : 'text-subtle'} />
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate text-sm font-semibold text-text" title={l.path}>
                          {l.path}
                          {l.isSteamFolder && <span className="ml-2 text-xs font-medium text-subtle">{t('(dossier de Steam)')}</span>}
                        </span>
                        {used !== null && (
                          <span className="h-1 overflow-hidden rounded-full bg-fg/10">
                            <span className={`block h-full rounded-full ${fits ? 'bg-soft/60' : 'bg-red-400'}`} style={{ width: `${used}%` }} />
                          </span>
                        )}
                        <span className={`text-xs ${fits ? 'text-subtle' : 'font-semibold text-red-400'}`}>
                          {l.freeBytes === null ? t('Espace libre inconnu') : l.totalBytes ? t('{free} libres sur {total}', { free: formatBytes(l.freeBytes), total: formatBytes(l.totalBytes) }) : t('{free} libres', { free: formatBytes(l.freeBytes) })}
                          {!fits && t(' · pas assez de place')}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}

            {!inApp && !options.isLoading && (
              <p className="m-0 text-sm text-soft">{installHint(game.platform)}</p>
            )}

            {inApp && (
              <>
                <label className="flex cursor-pointer items-start gap-3 text-sm text-soft">
                  <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
                  <span>
                    {t('J’accepte le contrat de licence de ce jeu et l’accord de souscription Steam.')}{' '}
                    <button type="button" onClick={() => void api.openStorePage(game.id).catch(() => undefined)} className="inline-flex cursor-pointer items-center gap-1 font-semibold text-text underline-offset-2 hover:underline">
                      {t('Voir la page du jeu')}{' '} <ExternalLink size={12} aria-hidden />
                    </button>
                  </span>
                </label>
                <p className="m-0 text-xs text-subtle">
                  {opts!.steamRunning
                    ? t('Steam va redémarrer en arrière-plan, sans fenêtre, pour lancer le téléchargement. Les téléchargements en cours reprendront tout seuls.')
                    : t('Steam va démarrer en arrière-plan, sans fenêtre, pour lancer le téléchargement.')}{' '}
                  {t('Certains jeux demandent encore d’accepter leur licence au premier lancement.')}
                </p>
                {opts!.gameRunning && (
                  <p className="m-0 flex items-center gap-2 text-sm font-semibold text-red-400">
                    <AlertTriangle size={16} aria-hidden /> {' '}{t('Un jeu Steam est en cours : ferme-le d’abord.')}
                  </p>
                )}
              </>
            )}

            {error && (
              <p role="alert" className="m-0 flex items-start gap-2 text-sm font-semibold text-red-400">
                <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0" /> {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              {inApp ? (
                <button type="button" onClick={() => void viaLauncher()} className="cursor-pointer text-xs font-semibold text-subtle hover:text-text">
                  {t('Utiliser plutôt la fenêtre de Steam')}
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="ghost h-10 cursor-pointer rounded-full border border-fg/10 bg-transparent px-4 text-sm font-semibold text-soft">
                  {t('Annuler')}
                </button>
                <button
                  type="button"
                  data-nav-default
                  disabled={busy || options.isLoading || (inApp && (!accepted || !chosen || tooSmall || opts!.gameRunning))}
                  onClick={() => void install()}
                  className="flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent transition-transform hover:scale-[1.03] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
                >
                  <Download size={16} aria-hidden />
                  {busy ? t('Préparation…') : inApp ? t('Installer') : (openLauncherLabel(game.platform) ?? t('Installer'))}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
