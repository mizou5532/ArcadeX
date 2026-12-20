import type { ComponentType } from 'react';
import {
  Bell,
  Check,
  Clock,
  Gamepad2,
  Gift,
  Heart,
  Layers,
  Package,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  TrendingDown,
  Tv,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';
import type { ReleaseNoteTopic } from '@shared/release-notes';
import { t } from '@shared/i18n';

interface TopicStyle {
  icon: ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>;
  /** Variable CSS principale de styles.css (adaptée à chaque thème, clair comme sombre). */
  colorVar: string;
  /** Variable CSS secondaire pour le dégradé de la mini-scène. */
  secondVar: string;
}

const GENERAL_PALETTE = ['var(--accent)', 'var(--steam)', 'var(--recent)', 'var(--gog)'] as const;

const TOPIC_STYLES: Record<ReleaseNoteTopic, TopicStyle> = {
  store: { icon: Tag, colorVar: 'var(--steam)', secondVar: 'var(--ubisoft)' },
  free: { icon: Gift, colorVar: 'var(--recent)', secondVar: 'var(--steam)' },
  bundles: { icon: Package, colorVar: 'var(--gog)', secondVar: 'var(--accent)' },
  search: { icon: Search, colorVar: 'var(--steam)', secondVar: 'var(--battlenet)' },
  wishlist: { icon: Heart, colorVar: 'var(--riot)', secondVar: 'var(--accent)' },
  low: { icon: TrendingDown, colorVar: 'var(--amazon)', secondVar: 'var(--recent)' },
  settings: { icon: SlidersHorizontal, colorVar: 'var(--ubisoft)', secondVar: 'var(--steam)' },
  friends: { icon: Users, colorVar: 'var(--ubisoft)', secondVar: 'var(--recent)' },
  xbox: { icon: Gamepad2, colorVar: 'var(--xbox)', secondVar: 'var(--recent)' },
  gog: { icon: Layers, colorVar: 'var(--gog)', secondVar: 'var(--ubisoft)' },
  epic: { icon: Sparkles, colorVar: 'var(--steam)', secondVar: 'var(--accent)' },
  steam: { icon: Gamepad2, colorVar: 'var(--steam)', secondVar: 'var(--battlenet)' },
  salon: { icon: Tv, colorVar: 'var(--ubisoft)', secondVar: 'var(--accent)' },
  window: { icon: Sparkles, colorVar: 'var(--accent)', secondVar: 'var(--steam)' },
  speed: { icon: Zap, colorVar: 'var(--recent)', secondVar: 'var(--amazon)' },
  fix: { icon: Wrench, colorVar: 'var(--amazon)', secondVar: 'var(--steam)' },
  general: { icon: Sparkles, colorVar: 'var(--accent)', secondVar: 'var(--gog)' },
};

export function topicStyle(topic: ReleaseNoteTopic, index = 0): TopicStyle {
  if (topic !== 'general') return TOPIC_STYLES[topic];
  const colorVar = GENERAL_PALETTE[index % GENERAL_PALETTE.length]!;
  const secondVar = GENERAL_PALETTE[(index + 1) % GENERAL_PALETTE.length]!;
  return { icon: Sparkles, colorVar, secondVar };
}

/** Icône teintée associée à un sujet (utilisée sur les tuiles et dans la liste du bas). */
export function TopicIconBadge({
  topic,
  index = 0,
  size = 'md',
}: {
  topic: ReleaseNoteTopic;
  index?: number;
  size?: 'sm' | 'md';
}) {
  const { icon: Icon, colorVar } = topicStyle(topic, index);
  const box = size === 'sm' ? 'h-6 w-6 rounded-lg' : 'h-9 w-9 rounded-xl';
  const iconSize = size === 'sm' ? 13 : 18;
  const ink = colorVar === 'var(--accent)' ? 'var(--accent-ink, var(--accent))' : colorVar;
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center ${box}`}
      style={{
        background: `color-mix(in srgb, ${colorVar} 18%, transparent)`,
        color: ink,
      }}
    >
      <Icon size={iconSize} aria-hidden />
    </span>
  );
}

/**
 * Mini-scène illustrée (direction A « Cartes illustrées ») : donne tout de suite vie à chaque grande nouveauté
 * sans télécharger d'image externe. Tout passe par les jetons CSS du thème (Néon, Nuit, Clair, etc.).
 */
export function FeatureMiniScene({ topic, index = 0 }: { topic: ReleaseNoteTopic; index?: number }) {
  const { icon: Icon, colorVar, secondVar } = topicStyle(topic, index);
  const ink = colorVar === 'var(--accent)' ? 'var(--accent-ink, var(--accent))' : colorVar;
  const bg = `linear-gradient(135deg, color-mix(in srgb, ${colorVar} 24%, var(--surface)) 0%, color-mix(in srgb, ${secondVar} 18%, var(--surface-2)) 65%, color-mix(in srgb, var(--accent) 12%, var(--surface-2)) 100%)`;

  return (
    <div
      aria-hidden="true"
      data-scene={topic}
      className="relative flex h-[112px] w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-fg/[.08] p-3 select-none"
      style={{ background: bg }}
    >
      {/* Halo lumineux doux dans le coin */}
      <span
        className="pointer-events-none absolute -right-5 -top-5 h-24 w-24 rounded-full opacity-35 blur-2xl"
        style={{ background: colorVar }}
      />

      {topic === 'store' ? (
        <div className="relative mx-auto flex w-full max-w-[230px] flex-col gap-1.5">
          <div
            className="flex items-center justify-between rounded-lg bg-surface/92 px-2.5 py-1.5 shadow-sm"
            style={{ border: '1px solid color-mix(in srgb, var(--recent) 45%, transparent)' }}
          >
            <div className="flex items-center gap-1.5">
              <span
                className="grid h-5 w-5 place-items-center rounded-md text-[11px] font-black"
                style={{ background: 'color-mix(in srgb, var(--gog) 20%, transparent)', color: 'var(--gog)' }}
              >
                G
              </span>
              <span className="text-[11px] font-bold text-text">GOG</span>
              <span
                className="rounded px-1.5 py-0.5 text-[11px] font-extrabold leading-none"
                style={{ background: 'color-mix(in srgb, var(--recent) 20%, transparent)', color: 'var(--recent)' }}
              >
                −65 %
              </span>
            </div>
            <span className="text-xs font-extrabold tabular-nums text-text">27,99 $</span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-surface/65 px-2.5 py-1">
            <div className="flex items-center gap-1.5">
              <span
                className="grid h-5 w-5 place-items-center rounded-md text-[11px] font-black"
                style={{ background: 'color-mix(in srgb, var(--steam) 20%, transparent)', color: 'var(--steam)' }}
              >
                S
              </span>
              <span className="text-[11px] font-semibold text-soft">Steam</span>
            </div>
            <span className="text-[11px] font-bold tabular-nums text-subtle">31,99 $</span>
          </div>
        </div>
      ) : topic === 'free' ? (
        <div className="relative flex flex-col items-center gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className="grid h-11 w-11 place-items-center rounded-2xl bg-surface/92 shadow-sm"
              style={{ color: 'var(--recent)', border: '1px solid color-mix(in srgb, var(--recent) 38%, transparent)' }}
            >
              <Gift size={22} aria-hidden />
            </span>
            <div className="flex flex-col gap-1">
              <span className="inline-flex self-start rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-extrabold leading-tight text-on-accent">
                {t('Gratuit')}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-text">
                <Clock size={12} aria-hidden />
                {t('Cette semaine')}
              </span>
            </div>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-fg/10 bg-surface/88 px-2.5 py-0.5 text-[11px] font-bold shadow-sm"
            style={{ color: 'var(--amazon)' }}
          >
            <Bell size={11} aria-hidden />
            {t('Rappel · 19:00')}
          </span>
        </div>
      ) : topic === 'bundles' ? (
        <div className="relative flex flex-col items-center gap-2">
          <div className="flex items-end justify-center -space-x-2">
            <span
              className="flex h-11 w-9 -rotate-6 items-center justify-center rounded-[8px] border border-fg/20 text-xs font-black shadow-md"
              style={{ background: 'linear-gradient(145deg, var(--battlenet), var(--steam))', color: 'var(--on-art)' }}
            >
              H
            </span>
            <span
              className="z-10 flex h-12 w-10 items-center justify-center rounded-[8px] border border-fg/25 shadow-lg"
              style={{ background: 'linear-gradient(145deg, var(--ubisoft), var(--gog))', color: 'var(--on-art)' }}
            >
              <Package size={18} aria-hidden />
            </span>
            <span
              className="flex h-11 w-9 rotate-6 items-center justify-center rounded-[8px] border border-fg/20 text-xs font-black shadow-md"
              style={{ background: 'linear-gradient(145deg, var(--amazon), var(--ea))', color: 'var(--on-art)' }}
            >
              F
            </span>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-fg/10 bg-surface/90 px-2.5 py-0.5 text-[11px] font-bold shadow-sm"
            style={{ color: 'var(--riot)' }}
          >
            <Heart size={11} aria-hidden />
            {t('Dans ta liste')}
          </span>
        </div>
      ) : topic === 'friends' ? (
        <div className="relative flex flex-col items-center gap-2">
          <div className="flex items-center -space-x-2">
            {(['K', 'S', 'L'] as const).map((letter, idx) => {
              const ring = idx === 0 ? 'var(--ubisoft)' : idx === 1 ? 'var(--steam)' : 'var(--gog)';
              return (
                <span
                  key={letter}
                  className="relative grid h-10 w-10 place-items-center rounded-full border-2 border-surface text-xs font-extrabold text-text shadow-sm"
                  style={{ background: `color-mix(in srgb, ${ring} 28%, var(--surface-2))` }}
                >
                  {letter}
                  <span
                    className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border border-surface"
                    style={{ background: 'var(--recent)' }}
                  />
                </span>
              );
            })}
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-fg/10 bg-surface/90 px-2.5 py-0.5 text-[11px] font-bold shadow-sm"
            style={{ color: 'var(--recent)' }}
          >
            <Users size={11} aria-hidden />
            {t('En jeu')}
          </span>
        </div>
      ) : topic === 'gog' || topic === 'xbox' || topic === 'epic' || topic === 'steam' ? (
        <div className="relative flex flex-col items-center gap-2">
          <span
            className="grid h-12 w-12 place-items-center rounded-2xl bg-surface/92 shadow-sm"
            style={{ color: ink, border: `1px solid color-mix(in srgb, ${colorVar} 40%, transparent)` }}
          >
            <Icon size={24} aria-hidden />
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-full border border-fg/10 bg-surface/90 px-2.5 py-0.5 text-[11px] font-bold shadow-sm"
            style={{ color: ink }}
          >
            <Check size={11} aria-hidden />
            {topic === 'gog' ? 'GOG Galaxy' : topic === 'xbox' ? 'Xbox' : topic === 'epic' ? 'Epic Games' : 'Steam'}
          </span>
        </div>
      ) : topic === 'search' ? (
        <div className="relative mx-auto flex w-full max-w-[220px] flex-col gap-2">
          <div className="flex items-center gap-2 rounded-full border border-fg/12 bg-surface/92 px-3 py-1.5 shadow-sm">
            <Search size={13} aria-hidden style={{ color: 'var(--steam)' }} />
            <span className="flex-1 truncate text-[11px] font-semibold text-soft">Ctrl+K</span>
            <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-extrabold leading-none text-on-accent">
              −65 %
            </span>
          </div>
        </div>
      ) : topic === 'window' ? (
        <div className="relative mx-auto flex w-full max-w-[210px] flex-col gap-1.5 rounded-xl border border-fg/12 bg-surface/92 p-2.5 shadow-sm">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--accent)' }} />
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--recent)' }} />
            <span className="h-2 w-2 rounded-full" style={{ background: 'var(--steam)' }} />
            <span className="ml-auto h-2 w-12 rounded-full bg-fg/15" />
          </div>
          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <span className="h-10 rounded-lg" style={{ background: 'color-mix(in srgb, var(--steam) 28%, transparent)' }} />
            <span className="h-10 rounded-lg" style={{ background: 'color-mix(in srgb, var(--recent) 28%, transparent)' }} />
            <span className="h-10 rounded-lg" style={{ background: 'color-mix(in srgb, var(--gog) 28%, transparent)' }} />
          </div>
        </div>
      ) : (
        <div className="relative flex flex-col items-center gap-2">
          <span
            className="grid h-12 w-12 place-items-center rounded-2xl bg-surface/92 shadow-sm"
            style={{ color: ink, border: `1px solid color-mix(in srgb, ${colorVar} 38%, transparent)` }}
          >
            <Icon size={24} aria-hidden />
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-full border border-fg/10 bg-surface/88 px-2.5 py-0.5 text-[11px] font-bold"
            style={{ color: ink }}
          >
            {topic === 'wishlist'
              ? t('Dans ta liste')
              : topic === 'low'
                ? t('Plus bas')
                : topic === 'salon'
                  ? t('Mode salon')
                  : t('Nouveau')}
          </span>
        </div>
      )}
    </div>
  );
}
