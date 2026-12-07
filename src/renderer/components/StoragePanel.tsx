import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderOpen, HardDrive, Trash2 } from 'lucide-react';
import { formatBytes, formatLastPlayed } from '@shared/format';
import { PLATFORM_INFO, platformColor, PLATFORMS } from '@shared/platforms';
import type { Game } from '@shared/types';
import { api } from '../bridge';
import { gamePath } from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';
import { CoverArt } from './ArtImage';
import { PlatformBadge } from './PlatformBadge';
import { t } from '@shared/i18n';

const SIX_MONTHS_MS = 180 * 86_400_000;
const INITIAL_LIMIT = 8;

export function isDustyInstalled(game: Game, now = Date.now()): boolean {
  if (!game.installed) return false;
  if (!game.lastPlayed) return true;
  const t = Date.parse(game.lastPlayed);
  if (Number.isNaN(t)) return true;
  return now - t >= SIX_MONTHS_MS;
}

/**
 * N° 45 : gestion du stockage — jeux installés par taille, filtre « pas lancés depuis 6 mois »
 * et désinstallation déléguée à Steam / Epic.
 */
export function StoragePanel({ games }: { games: Game[] }) {
  const [filter, setFilter] = useState<'all' | 'dusty'>('all');
  const [showAll, setShowAll] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const installed = useMemo(
    () =>
      games
        .filter((g) => g.installed && !g.hidden)
        .sort((a, b) => (b.sizeOnDisk ?? 0) - (a.sizeOnDisk ?? 0) || a.title.localeCompare(b.title, 'fr')),
    [games],
  );

  const dusty = useMemo(() => installed.filter((g) => isDustyInstalled(g)), [installed]);
  const list = filter === 'dusty' ? dusty : installed;
  const visible = showAll ? list : list.slice(0, INITIAL_LIMIT);

  /** Connecteurs : espace occupé par plateforme (ordre du registre, plateformes vides omises). */
  const byPlatform = useMemo(
    () =>
      PLATFORMS.map((platform) => ({
        platform,
        bytes: installed.reduce((s, g) => s + (g.platform === platform ? (g.sizeOnDisk ?? 0) : 0), 0),
      })).filter((p) => p.bytes > 0),
    [installed],
  );
  const totalBytes = byPlatform.reduce((s, p) => s + p.bytes, 0);
  const dustyBytes = useMemo(() => dusty.reduce((s, g) => s + (g.sizeOnDisk ?? 0), 0), [dusty]);
  const maxBytes = installed[0]?.sizeOnDisk || 1;

  const handleUninstall = async (g: Game) => {
    if (confirmId !== g.id) {
      setConfirmId(g.id);
      return;
    }
    setConfirmId(null);
    try {
      await api.uninstall(g.id);
    } catch (e) {
      emitToast(actionErrorMessage(e));
    }
  };

  return (
    <section
      aria-label={t('Gestion du stockage')}
      className="flex flex-col gap-5 rounded-[22px] border border-fg/[.06] bg-surface p-[26px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <HardDrive size={19} aria-hidden />
          </span>
          <div>
            <h2 className="m-0 font-display text-xl font-extrabold text-text">{t('Gestion du stockage')}</h2>
            <p className="m-0 text-xs text-subtle">
              {installed.length} jeu{installed.length > 1 ? 'x' : ''} {' '}{t('installé')}{installed.length > 1 ? 's' : ''}
              {totalBytes > 0 ? ` · ${formatBytes(totalBytes)}` : ''}
              {dusty.length > 0 && dustyBytes > 0
                ? t(' · {dustyBytes} récupérables ({length} non lancés depuis 6 mois)', { dustyBytes: formatBytes(dustyBytes), length: dusty.length })
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={filter === 'all'}
            onClick={() => {
              setFilter('all');
              setShowAll(false);
            }}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              filter === 'all'
                ? 'border-accent bg-accent/15 text-text'
                : 'border-fg/10 bg-surface-2 text-subtle hover:text-text'
            }`}
          >
            {t('Tous ({length})', { length: installed.length })}
          </button>
          <button
            type="button"
            aria-pressed={filter === 'dusty'}
            onClick={() => {
              setFilter('dusty');
              setShowAll(false);
            }}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              filter === 'dusty'
                ? 'border-accent bg-accent/15 text-text'
                : 'border-fg/10 bg-surface-2 text-subtle hover:text-text'
            }`}
          >
            {t('Pas lancés depuis 6 mois ({length})', { length: dusty.length })}
          </button>
        </div>
      </div>

      {/* Barre de répartition par plateforme */}
      {totalBytes > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex h-3 overflow-hidden rounded-full bg-fg/[.06]">
            {byPlatform.map((p) => (
              <div
                key={p.platform}
                style={{ width: `${Math.max(2, Math.round((p.bytes / totalBytes) * 100))}%`, background: platformColor(p.platform) }}
                title={`${PLATFORM_INFO[p.platform].short} : ${formatBytes(p.bytes)}`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-subtle">
            {byPlatform.map((p) => (
              <span key={p.platform} className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: platformColor(p.platform) }} />
                {PLATFORM_INFO[p.platform].short} · {formatBytes(p.bytes)}
              </span>
            ))}
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <p className="m-0 text-sm text-subtle">
          {filter === 'dusty' ? t('Tous tes jeux installés ont été lancés récemment !') : t('Aucun jeu installé détecté.')}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {visible.map((g) => {
            const pct = g.sizeOnDisk ? Math.max(3, Math.round((g.sizeOnDisk / maxBytes) * 100)) : 0;
            const confirming = confirmId === g.id;
            return (
              <div
                key={g.id}
                className="flex flex-wrap items-center gap-3 rounded-[14px] border border-fg/[.05] bg-surface-2/60 px-3 py-2"
              >
                <Link to={gamePath(g.id)} className="h-[42px] w-[28px] shrink-0 overflow-hidden rounded-md bg-surface">
                  <CoverArt game={g} compact />
                </Link>
                <div className="min-w-[160px] flex-1">
                  <div className="flex items-center gap-2">
                    <Link to={gamePath(g.id)} className="truncate text-sm font-semibold text-text hover:text-accent">
                      {g.title}
                    </Link>
                    <PlatformBadge platform={g.platform} />
                  </div>
                  <div className="mt-1 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-fg/[.07]">
                      <div className="h-full rounded-full bg-accent/80" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="shrink-0 text-[11px] text-subtle">
                      {formatLastPlayed(g.lastPlayed, g.playtimeMinutes)}
                    </span>
                  </div>
                </div>
                <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums text-text">
                  {g.sizeOnDisk ? formatBytes(g.sizeOnDisk) : '—'}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t('Ouvrir le dossier de {title}', { title: g.title })}
                    title={t('Ouvrir le dossier')}
                    onClick={() => void api.openFolder(g.id).catch((e) => emitToast(actionErrorMessage(e)))}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-fg/10 bg-surface text-subtle transition-colors hover:text-text"
                  >
                    <FolderOpen size={14} aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleUninstall(g)}
                    onBlur={() => confirming && setConfirmId(null)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                      confirming
                        ? 'border-danger bg-danger text-on-accent'
                        : 'border-fg/10 bg-surface text-subtle hover:border-danger/60 hover:text-danger'
                    }`}
                  >
                    <Trash2 size={13} aria-hidden />
                    {confirming ? t('Confirmer ?') : t('Désinstaller')}
                  </button>
                </div>
              </div>
            );
          })}
          {list.length > INITIAL_LIMIT && (
            <button
              type="button"
              onClick={() => setShowAll((s) => !s)}
              className="mt-1 self-start cursor-pointer text-xs font-semibold text-accent hover:underline"
            >
              {showAll ? t('Réduire la liste') : t('Tout afficher ({length} jeux)', { length: list.length })}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
