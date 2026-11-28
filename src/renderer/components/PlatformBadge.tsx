import type { Platform } from '@shared/types';

const STYLE: Record<Platform, { label: string; color: string }> = {
  steam: { label: 'Steam', color: 'var(--steam)' },
  epic: { label: 'Epic', color: 'var(--epic)' },
};

export function PlatformBadge({ platform }: { platform: Platform }) {
  const { label, color } = STYLE[platform];
  return (
    <span
      className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
      style={{ color, background: 'color-mix(in srgb, var(--fg) 8%, transparent)' }}
    >
      {label}
    </span>
  );
}
