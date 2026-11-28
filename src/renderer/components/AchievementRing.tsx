import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Lock, Trophy, X } from 'lucide-react';
import { formatLastPlayed } from '@shared/format';
import type { Achievement, AchievementSummary } from '@shared/types';
import { imageSrc } from '../image-src';
import { useReducedMotionPref } from '../appearance';

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const BADGE_GRADIENTS = [
  'linear-gradient(135deg, color-mix(in srgb, var(--accent) 22%, black), var(--accent))',
  'linear-gradient(135deg, color-mix(in srgb, var(--score-low) 20%, black), var(--score-low))',
  'linear-gradient(135deg, color-mix(in srgb, var(--recent) 20%, black), var(--recent))',
];

function formatUnlockedAt(iso?: string): string {
  if (!iso) return 'Débloqué';
  const label = formatLastPlayed(iso, 1);
  if (label.startsWith('Joué ')) return `Débloqué ${label.slice(5)}`;
  return 'Débloqué';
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
  const unlockedList = list.filter((a) => a.unlocked);
  const lockedList = list.filter((a) => !a.unlocked);

  return (
    <>
      <aside className="flex min-w-0 flex-1 basis-[360px] flex-col gap-[22px] rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="m-0 font-display text-2xl font-extrabold">Succès</h2>
          {summary.total > 0 && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="cursor-pointer bg-transparent p-0 text-sm font-semibold text-soft hover:text-fg"
            >
              Tous les {summary.total} →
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
              aria-label={`${summary.unlocked} succès sur ${summary.total}`}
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
              <span className="text-xs text-subtle">sur {summary.total}</span>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-display text-[32px] font-extrabold">{pct} %</span>
            <span className="text-sm text-subtle">
              {remaining === 0 ? 'Tous débloqués !' : `${remaining} à débloquer`}
            </span>
          </div>
        </div>

        {summary.recent.length > 0 && (
          <>
            <div className="text-xs font-bold tracking-[0.1em] text-subtle">DERNIERS DÉBLOQUÉS</div>
            <div className="flex flex-col gap-3.5">
              {summary.recent.slice(0, 3).map((a, i) => (
                <div key={a.id} className="flex items-center gap-3.5">
                  {a.icon ? (
                    <img src={imageSrc(a.icon)} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span
                      style={{ background: BADGE_GRADIENTS[i % BADGE_GRADIENTS.length] }}
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-on-accent"
                    >
                      <Trophy size={20} aria-hidden />
                    </span>
                  )}
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[15px] font-semibold text-text">{a.name}</span>
                    <span className="truncate text-[13px] text-subtle">{formatUnlockedAt(a.unlockedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </aside>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
          onMouseDown={(e) => e.target === e.currentTarget && setModalOpen(false)}
        >
          <div
            role="dialog"
            aria-label={`Succès (${summary.unlocked}/${summary.total})`}
            aria-modal="true"
            className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-[22px] border border-fg/10 bg-surface/98 shadow-[0_30px_80px_rgba(0,0,0,.7)]"
          >
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <h3 className="m-0 font-display text-xl font-extrabold">
                  Succès · {summary.unlocked}/{summary.total} ({pct} %)
                </h3>
              </div>
              <button
                type="button"
                aria-label="Fermer"
                onClick={() => setModalOpen(false)}
                className="ghost flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border text-text"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-6">
              {unlockedList.length > 0 && (
                <div className="flex flex-col gap-3">
                  <div className="text-xs font-bold tracking-[0.1em] text-accent">
                    DÉBLOQUÉS ({unlockedList.length})
                  </div>
                  {unlockedList.map((a, i) => (
                    <div key={a.id} className="flex items-center gap-3.5 rounded-[14px] bg-surface-2/60 p-3">
                      {a.icon ? (
                        <img src={imageSrc(a.icon)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <span
                          style={{ background: BADGE_GRADIENTS[i % BADGE_GRADIENTS.length] }}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-on-accent"
                        >
                          <Trophy size={18} aria-hidden />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-text">{a.name}</div>
                        {a.description && <div className="truncate text-xs text-subtle">{a.description}</div>}
                      </div>
                      <span className="shrink-0 text-xs text-subtle">{formatUnlockedAt(a.unlockedAt)}</span>
                    </div>
                  ))}
                </div>
              )}

              {lockedList.length > 0 && (
                <div className="flex flex-col gap-3">
                  <div className="text-xs font-bold tracking-[0.1em] text-subtle">
                    VERROUILLÉS ({lockedList.length})
                  </div>
                  {lockedList.map((a) => (
                    <div key={a.id} className="flex items-center gap-3.5 rounded-[14px] bg-fg/[.03] p-3 opacity-70">
                      {a.icon ? (
                        <img src={imageSrc(a.icon)} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover grayscale" />
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                          <Lock size={16} aria-hidden />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-text">{a.name}</div>
                        {a.description && <div className="truncate text-xs text-subtle">{a.description}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
