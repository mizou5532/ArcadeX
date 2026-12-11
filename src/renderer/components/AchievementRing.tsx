import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Lock, Sparkles, Trophy, X } from 'lucide-react';
import { formatLastPlayed } from '@shared/format';
import type { Achievement, AchievementSummary } from '@shared/types';
import { imageSrc, normalizeImageUrl } from '../image-src';
import { useReducedMotionPref } from '../appearance';
import { locale, t } from '@shared/i18n';

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const RARE_THRESHOLD = 10;
const BADGE_GRADIENTS = [
  'linear-gradient(135deg, color-mix(in srgb, var(--accent) 22%, black), var(--accent))',
  'linear-gradient(135deg, color-mix(in srgb, var(--score-low) 20%, black), var(--score-low))',
  'linear-gradient(135deg, color-mix(in srgb, var(--recent) 20%, black), var(--recent))',
];

/** Construit la liste d'adresses candidates pour une icône de succès Steam (miroirs CDN officiels en secours). */
export function achievementIconSrcs(icon?: string): string[] {
  if (!icon) return [];
  const primary = normalizeImageUrl(icon.trim());
  if (!primary) return [];
  const out = [primary];
  const m = /\/(?:steamcommunity\/public|community_assets)\/images\/apps\/(\d+\/[^?#]+)/i.exec(primary);
  if (m) {
    const suffix = m[1];
    const mirrors = [
      `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/${suffix}`,
      `https://shared.fastly.steamstatic.com/community_assets/images/apps/${suffix}`,
      `https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/${suffix}`,
    ];
    for (const u of mirrors) {
      if (!out.includes(u)) out.push(u);
    }
  }
  return out;
}

function AchievementIcon({
  icon,
  unlocked,
  index,
  masked = false,
  size = 'md',
}: {
  icon?: string;
  unlocked: boolean;
  index: number;
  masked?: boolean;
  size?: 'sm' | 'md';
}) {
  const srcs = useMemo(() => (masked ? [] : achievementIconSrcs(icon)), [icon, masked]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [icon, masked]);

  const boxCls = size === 'sm' ? 'h-11 w-11 rounded-lg' : 'h-12 w-12 rounded-xl';
  const current = srcs[idx];

  if (current) {
    return (
      <img
        src={imageSrc(current)}
        alt=""
        loading="lazy"
        onError={() => setIdx((i) => i + 1)}
        className={`${boxCls} shrink-0 object-cover ${unlocked ? '' : 'grayscale'}`}
      />
    );
  }

  if (unlocked) {
    return (
      <span
        style={{ background: BADGE_GRADIENTS[index % BADGE_GRADIENTS.length] }}
        className={`flex ${boxCls} shrink-0 items-center justify-center text-on-accent`}
      >
        <Trophy size={size === 'sm' ? 18 : 20} aria-hidden />
      </span>
    );
  }

  return (
    <span className={`flex ${boxCls} shrink-0 items-center justify-center bg-surface-2 text-muted`}>
      <Lock size={16} aria-hidden />
    </span>
  );
}

type AchFilter = 'all' | 'unlocked' | 'locked' | 'rare';
type AchSort = 'recent' | 'rare';

function formatUnlockedAt(iso?: string): string {
  if (!iso) return t('Débloqué');
  const label = formatLastPlayed(iso, 1);
  const played = t('Joué ');
  if (label.startsWith(played)) return t('Débloqué {when}', { when: label.slice(played.length) });
  return t('Débloqué');
}

function formatRarity(pct?: number): string | null {
  if (pct === undefined || !Number.isFinite(pct)) return null;
  return `${pct.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

function unlockTime(a: Achievement): number {
  return a.unlockedAt ? Date.parse(a.unlockedAt) || 0 : 0;
}

export function AchievementRing({
  summary,
  all,
}: {
  summary: AchievementSummary;
  all: Achievement[] | null;
}) {
  const reduced = useReducedMotionPref();
  const [modalOpen, setModalOpen] = useState(false);
  const [filter, setFilter] = useState<AchFilter>('all');
  const [sort, setSort] = useState<AchSort>('recent');
  const [revealAllHidden, setRevealAllHidden] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const ratio = summary.total > 0 ? summary.unlocked / summary.total : 0;
  const pct = Math.round(ratio * 100);
  const remaining = Math.max(0, summary.total - summary.unlocked);
  const dashOffset = CIRCUMFERENCE * (1 - ratio);

  const list = all ?? summary.recent;
  const hasRarity = useMemo(() => list.some((a) => a.globalPercent !== undefined), [list]);

  // N° 22 : plus rare succès débloqué par le joueur (mis en avant sur la carte)
  const rarestUnlocked = useMemo(() => {
    const candidates = list.filter((a) => a.unlocked && a.globalPercent !== undefined);
    if (candidates.length === 0) return null;
    return candidates.reduce((best, cur) => (cur.globalPercent! < best.globalPercent! ? cur : best));
  }, [list]);

  const unlockedCount = useMemo(() => list.filter((a) => a.unlocked).length, [list]);
  const lockedCount = list.length - unlockedCount;
  const rareCount = useMemo(
    () => list.filter((a) => a.globalPercent !== undefined && a.globalPercent < RARE_THRESHOLD).length,
    [list],
  );
  const hiddenLockedCount = useMemo(() => list.filter((a) => !a.unlocked && a.hidden).length, [list]);

  const visibleList = useMemo(() => {
    const filtered = list.filter((a) => {
      if (filter === 'unlocked') return a.unlocked;
      if (filter === 'locked') return !a.unlocked;
      if (filter === 'rare') return a.globalPercent !== undefined && a.globalPercent < RARE_THRESHOLD;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sort === 'rare') {
        const ra = a.globalPercent ?? 101;
        const rb = b.globalPercent ?? 101;
        if (ra !== rb) return ra - rb;
        return Number(b.unlocked) - Number(a.unlocked);
      }
      // Plus récents d'abord : débloqués triés par date décroissante, puis verrouillés
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (a.unlocked) return unlockTime(b) - unlockTime(a);
      return (a.globalPercent ?? 101) - (b.globalPercent ?? 101);
    });
  }, [list, filter, sort]);

  const toggleRevealOne = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pillCls = (active: boolean) =>
    `h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
      active
        ? 'border-text bg-text text-on-light'
        : 'border-fg/10 bg-surface-2/60 text-soft hover:bg-fg/10'
    }`;

  return (
    <>
      <aside className="flex min-w-0 flex-1 basis-[360px] flex-col gap-[22px] rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="m-0 font-display text-2xl font-extrabold">{t('Succès')}</h2>
          {summary.total > 0 && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="cursor-pointer bg-transparent p-0 text-sm font-semibold text-soft hover:text-fg"
            >
              {t('Tous les {total} →', { total: summary.total })}
            </button>
          )}
        </div>

        <div className="flex items-center gap-6">
          <div className="relative h-32 w-32 shrink-0">
            <svg
              width="128"
              height="128"
              viewBox="0 0 128 128"
              role="img"
              aria-label={t('{unlocked} succès sur {total}', { unlocked: summary.unlocked, total: summary.total })}
            >
              <circle cx="64" cy="64" r={RADIUS} fill="none" stroke="color-mix(in srgb, var(--fg) 10%, transparent)" strokeWidth="12" />
              <motion.circle
                cx="64"
                cy="64"
                r={RADIUS}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={CIRCUMFERENCE}
                initial={{ strokeDashoffset: reduced ? dashOffset : CIRCUMFERENCE }}
                animate={{ strokeDashoffset: dashOffset }}
                transition={{ duration: reduced ? 0 : 0.7, ease: 'easeOut' }}
                transform="rotate(-90 64 64)"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-[34px] font-extrabold leading-none">{summary.unlocked}</span>
              <span className="text-xs text-subtle">{t('sur {total}', { total: summary.total })}</span>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-display text-[32px] font-extrabold">{pct} %</span>
            <span className="text-sm text-subtle">
              {remaining === 0 ? t('Tous débloqués !') : t('{remaining} à débloquer', { remaining })}
            </span>
          </div>
        </div>

        {summary.recent.length > 0 && (
          <>
            <div className="text-xs font-bold tracking-[0.1em] text-subtle">{t('DERNIERS DÉBLOQUÉS')}</div>
            <div className="flex flex-col gap-3.5">
              {summary.recent.slice(0, 3).map((a, i) => {
                const rarity = formatRarity(a.globalPercent);
                const isRare = a.globalPercent !== undefined && a.globalPercent < RARE_THRESHOLD;
                return (
                  <div key={a.id} className="flex items-center gap-3.5">
                    <AchievementIcon icon={a.icon} unlocked index={i} size="md" />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-[15px] font-semibold text-text">{a.name}</span>
                      <span className="truncate text-[13px] text-subtle">{formatUnlockedAt(a.unlockedAt)}</span>
                    </div>
                    {rarity && (
                      <span
                        title={t('Part des joueurs Steam ayant ce succès')}
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                          isRare ? 'bg-accent/15 text-accent-ink' : 'bg-fg/[.06] text-subtle'
                        }`}
                      >
                        {rarity}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {rarestUnlocked && (
          <div className="flex items-center gap-3 rounded-[16px] border border-accent/20 bg-accent/[.06] px-3.5 py-2.5">
            <Sparkles size={16} className="shrink-0 text-accent-ink" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-accent-ink">{t('Ton succès le plus rare')}</div>
              <div className="truncate text-sm font-semibold text-text">{rarestUnlocked.name}</div>
            </div>
            <span className="shrink-0 text-xs font-bold tabular-nums text-accent-ink">
              {formatRarity(rarestUnlocked.globalPercent)}
            </span>
          </div>
        )}
      </aside>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
          onMouseDown={(e) => e.target === e.currentTarget && setModalOpen(false)}
        >
          <div
            role="dialog"
            aria-label={t('Succès ({unlocked}/{total})', { unlocked: summary.unlocked, total: summary.total })}
            aria-modal="true"
            className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-[22px] border border-fg/10 bg-surface/98 shadow-[0_30px_80px_rgba(0,0,0,.7)]"
          >
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <h3 className="m-0 font-display text-xl font-extrabold">
                  {t('Succès · {unlocked}/{total} ({pct} %)', { unlocked: summary.unlocked, total: summary.total, pct })}
                </h3>
              </div>
              <button
                type="button"
                aria-label={t('Fermer')}
                onClick={() => setModalOpen(false)}
                className="ghost flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border text-text"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-6 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={() => setFilter('all')} className={pillCls(filter === 'all')}>
                  {t('Tous ({length})', { length: list.length })}
                </button>
                <button type="button" onClick={() => setFilter('unlocked')} className={pillCls(filter === 'unlocked')}>
                  {t('Débloqués ({unlockedCount})', { unlockedCount })}
                </button>
                <button type="button" onClick={() => setFilter('locked')} className={pillCls(filter === 'locked')}>
                  {t('Verrouillés ({lockedCount})', { lockedCount })}
                </button>
                {hasRarity && rareCount > 0 && (
                  <button type="button" onClick={() => setFilter('rare')} className={pillCls(filter === 'rare')}>
                    {t('Rares ({rareCount})', { rareCount })}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {hasRarity && (
                  <>
                    <button type="button" onClick={() => setSort('recent')} className={pillCls(sort === 'recent')}>
                      {t('Plus récents')}
                    </button>
                    <button type="button" onClick={() => setSort('rare')} className={pillCls(sort === 'rare')}>
                      {t('Plus rares')}
                    </button>
                  </>
                )}
                {hiddenLockedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setRevealAllHidden((v) => !v)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-fg/10 bg-surface-2/60 px-3 text-xs font-semibold text-soft transition-colors hover:bg-fg/10 whitespace-nowrap"
                  >
                    {revealAllHidden ? <EyeOff size={13} aria-hidden /> : <Eye size={13} aria-hidden />}
                    {revealAllHidden ? t('Masquer les cachés') : t('Révéler les cachés ({hiddenLockedCount})', { hiddenLockedCount })}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-6">
              {visibleList.length === 0 ? (
                <p className="m-0 py-6 text-center text-sm text-subtle">{t('Aucun succès dans ce filtre.')}</p>
              ) : (
                visibleList.map((a, i) => {
                  const isHiddenMasked = !a.unlocked && a.hidden && !revealAllHidden && !revealedIds.has(a.id);
                  const rarity = formatRarity(a.globalPercent);
                  const isRare = a.globalPercent !== undefined && a.globalPercent < RARE_THRESHOLD;
                  return (
                    <div
                      key={a.id}
                      className={`flex items-center gap-3.5 rounded-[14px] p-3 ${
                        a.unlocked ? 'bg-surface-2/60' : 'bg-fg/[.03] opacity-75'
                      }`}
                    >
                      <AchievementIcon icon={a.icon} unlocked={a.unlocked} index={i} masked={isHiddenMasked} size="sm" />

                      <div className="min-w-0 flex-1">
                        {isHiddenMasked ? (
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-subtle">{t('Succès caché')}</span>
                            <button
                              type="button"
                              onClick={() => toggleRevealOne(a.id)}
                              className="cursor-pointer rounded-full border border-fg/12 bg-surface px-2.5 py-0.5 text-xs font-semibold text-soft hover:bg-fg/10"
                            >
                              {t('Révéler')}
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="truncate text-sm font-semibold text-text">{a.name}</div>
                            {a.description && <div className="truncate text-xs text-subtle">{a.description}</div>}
                          </>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        {rarity && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                              isRare ? 'bg-accent/15 text-accent-ink' : 'bg-fg/[.06] text-subtle'
                            }`}
                          >
                            {rarity}
                          </span>
                        )}
                        {a.unlocked && (
                          <span className="text-[11px] text-subtle">{formatUnlockedAt(a.unlockedAt)}</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
