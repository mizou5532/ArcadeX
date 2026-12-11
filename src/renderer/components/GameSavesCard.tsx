import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FolderOpen, HardDriveDownload, RotateCcw, Save, Trash2 } from 'lucide-react';
import { formatBytes } from '@shared/format';
import type { Game, GameSaveInfo } from '@shared/types';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { dateFormat, plural, t } from '@shared/i18n';

const dateTimeFmt = () => dateFormat({
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function pcGamingWikiUrl(game: Pick<Game, 'platform' | 'platformId' | 'title'>): string {
  if (game.platform === 'steam' && /^\d+$/.test(game.platformId)) {
    return `https://www.pcgamingwiki.com/api/appid.php?appid=${game.platformId}`;
  }
  return `https://www.pcgamingwiki.com/w/index.php?search=${encodeURIComponent(game.title)}`;
}

/** N° 75 : carte « Sauvegardes » sur la fiche de jeu (dossier détecté/choisi, backup/restauration en 1 clic). */
export function GameSavesCard({ game }: { game: Game }) {
  const toast = useToast();
  const [info, setInfo] = useState<GameSaveInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getGameSaves(game.id);
      setInfo(data);
    } catch {
      setInfo(null);
    }
  }, [game.id]);

  useEffect(() => {
    setConfirmRestoreId(null);
    setConfirmDeleteId(null);
    void load();
  }, [load]);

  const run = async (fn: () => Promise<GameSaveInfo | null>, successMsg?: string) => {
    setBusy(true);
    try {
      const next = await fn();
      if (next) setInfo(next);
      if (successMsg) toast(successMsg);
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleChooseBackupRoot = async () => {
    setBusy(true);
    try {
      const prefs = await api.chooseBackupFolder();
      if (prefs?.backupFolder) {
        toast(t('Dossier de sauvegardes configuré'));
        await load();
      }
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const canBackup = Boolean(info?.backupRoot && info?.savePath && info?.sourceExists);
  // N° 12 : sans dossier du jeu connu sur ce PC, on demande où restaurer (jamais le chemin noté dans la copie).
  const needsDestination = !info?.savePath || !info?.sourceExists;

  const restoreBackup = async (backupId: string, allowIncomplete: boolean) => {
    const restore = () =>
      allowIncomplete ? api.restoreGameSaves(game.id, backupId, { allowIncomplete: true }) : api.restoreGameSaves(game.id, backupId);
    if (!needsDestination) {
      await run(restore, t('Sauvegarde restaurée'));
      return;
    }
    setBusy(true);
    try {
      const chosen = await api.chooseGameSavePath(game.id);
      if (!chosen) return;
      setInfo(chosen);
      setInfo(await restore());
      toast(t('Sauvegarde restaurée'));
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside aria-label={t('Sauvegardes')} className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 inline-flex items-center gap-2 font-display text-2xl font-extrabold">
          <HardDriveDownload size={20} className="text-accent-ink" aria-hidden />
          {t('Sauvegardes')}
        </h2>
        {info && info.backups.length > 0 && (
          <span className="text-xs font-semibold text-subtle tabular-nums">
            {plural(info.backups.length, '{n} copie', '{n} copies')}
          </span>
        )}
      </div>

      {/* Dossier source du jeu */}
      <div className="flex flex-col gap-2 rounded-[16px] border border-fg/[.06] bg-fg/[.03] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
            {t('Dossier de sauvegarde du jeu')}
          </span>
          {info?.customPath ? (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent-ink">
              {t('Personnalisé')}
            </span>
          ) : info?.detectedPath ? (
            <span className="rounded-full bg-recent/15 px-2 py-0.5 text-[11px] font-semibold text-recent">
              {t('Détecté auto')}
            </span>
          ) : null}
        </div>

        {info?.savePath ? (
          <p className="m-0 truncate font-mono text-xs text-soft" title={info.savePath}>
            {info.savePath}
          </p>
        ) : (
          <p className="m-0 text-xs leading-relaxed text-subtle">
            {t('Emplacement non détecté automatiquement. Sélectionne le dossier ou vérifie son chemin sur PCGamingWiki.')}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => api.chooseGameSavePath(game.id), t('Dossier de sauvegarde enregistré'))}
            className="ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-fg/12 px-3 text-xs font-semibold text-text disabled:opacity-50"
          >
            <FolderOpen size={13} aria-hidden />
            {info?.savePath ? t('Changer') : t('Choisir le dossier')}
          </button>
          {info?.savePath && info.sourceExists && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void api
                  .openGameSaveFolder(game.id)
                  .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
              }
              className="ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-fg/12 px-3 text-xs font-semibold text-soft hover:text-text disabled:opacity-50"
            >
              {t('Ouvrir')}
            </button>
          )}
          {info?.customPath && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.clearGameSavePath(game.id), t('Emplacement réinitialisé'))}
              className="ghost h-8 cursor-pointer rounded-full px-2.5 text-xs font-semibold text-subtle hover:text-text disabled:opacity-50"
            >
              {t('Réinitialiser')}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void api
                .openExternalUrl(pcGamingWikiUrl(game))
                .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
            }
            className="ml-auto inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-accent-ink hover:underline"
          >
            {t('PCGamingWiki')}
            <ExternalLink size={11} aria-hidden />
          </button>
        </div>
      </div>

      {/* Dossier global de backups manquant */}
      {info && !info.backupRoot && (
        <div className="flex flex-col gap-2 rounded-[16px] border border-accent/25 bg-accent/10 p-3.5 text-xs text-soft">
          <p className="m-0 leading-relaxed">
            {t('Choisis un dossier où stocker tes backups (disque local, cloud ou partage de ton serveur maison).')}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleChooseBackupRoot()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 self-start rounded-full bg-accent px-3.5 text-xs font-bold text-on-accent disabled:opacity-50"
          >
            <FolderOpen size={13} aria-hidden />
            {t('Choisir le dossier de backups')}
          </button>
        </div>
      )}

      {/* Action principale : sauvegarder en un clic */}
      <button
        type="button"
        disabled={busy || !canBackup}
        onClick={() => void run(() => api.backupGameSaves(game.id), t('Sauvegarde créée'))}
        className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-bold text-on-accent transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Save size={15} aria-hidden />
        {busy ? t('Opération en cours…') : t('Sauvegarder maintenant')}
      </button>

      {/* Liste des copies horodatées */}
      {info && info.backups.length > 0 ? (
        <ul aria-label={t('Sauvegardes enregistrées')} className="m-0 flex max-h-[260px] list-none flex-col gap-2 overflow-y-auto p-0 pr-1">
          {info.backups.map((b) => {
            const label = Number.isNaN(Date.parse(b.createdAt))
              ? b.id
              : dateTimeFmt().format(new Date(b.createdAt));
            const confirmingRestore = confirmRestoreId === b.id;
            const confirmingDelete = confirmDeleteId === b.id;
            return (
              <li
                key={b.id}
                className="flex flex-col gap-2 rounded-[14px] border border-fg/[.06] bg-fg/[.03] px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-text">{label}</span>
                      {b.incomplete && (
                        <span className="shrink-0 rounded-full bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-500">
                          {t('Incomplète')}
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] text-subtle tabular-nums">
                      {formatBytes(b.sizeBytes)} · {plural(b.fileCount, '{n} fichier', '{n} fichiers')}
                      {b.note ? ` · ${b.note}` : ''}
                    </span>
                  </div>
                  {!confirmingRestore && !confirmingDelete && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setConfirmRestoreId(b.id);
                        }}
                        aria-label={t('Restaurer la sauvegarde du {label}', { label })}
                        className="ghost inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-fg/12 px-2.5 text-[11px] font-semibold text-text disabled:opacity-50"
                      >
                        <RotateCcw size={12} aria-hidden />
                        {t('Restaurer')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmRestoreId(null);
                          setConfirmDeleteId(b.id);
                        }}
                        aria-label={t('Supprimer la sauvegarde du {label}', { label })}
                        className="ghost flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-subtle hover:text-text disabled:opacity-50"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>

                {confirmingRestore && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-bg/60 px-2.5 py-2 text-xs">
                    <span className="flex flex-col gap-1 text-soft">
                      {needsDestination && <span>{t('Choisis d’abord le dossier de sauvegarde du jeu pour restaurer.')}</span>}
                      {b.incomplete ? (
                        <span>{t('Cette copie est incomplète (sauvegarde interrompue) : des fichiers peuvent manquer.')}</span>
                      ) : (
                        !needsDestination && <span>{t('Copie de sécurité auto créée avant restauration.')}</span>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmRestoreId(null);
                          void restoreBackup(b.id, Boolean(b.incomplete));
                        }}
                        className="h-7 cursor-pointer rounded-full bg-accent px-3 text-xs font-bold text-on-accent"
                      >
                        {needsDestination
                          ? t('Choisir le dossier et restaurer')
                          : b.incomplete
                            ? t('Restaurer quand même')
                            : t('Confirmer')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreId(null)}
                        className="ghost h-7 cursor-pointer rounded-full px-2.5 text-xs font-semibold text-subtle"
                      >
                        {t('Annuler')}
                      </button>
                    </div>
                  </div>
                )}

                {confirmingDelete && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-bg/60 px-2.5 py-2 text-xs">
                    <span className="text-soft">{t('Supprimer cette copie ?')}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void run(() => api.deleteGameSaveBackup(game.id, b.id), t('Sauvegarde supprimée'));
                        }}
                        className="h-7 cursor-pointer rounded-full bg-red-500/90 px-3 text-xs font-bold text-on-danger"
                      >
                        {t('Supprimer')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="ghost h-7 cursor-pointer rounded-full px-2.5 text-xs font-semibold text-subtle"
                      >
                        {t('Annuler')}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 text-xs text-subtle">
          {t('Aucune sauvegarde enregistrée pour ce jeu pour l’instant.')}
        </p>
      )}
    </aside>
  );
}
