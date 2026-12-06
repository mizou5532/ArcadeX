import { platformColor, platformName, PLATFORMS } from '@shared/platforms';
import type { Platform } from '@shared/types';

/**
 * Logos des plateformes (dessinés à la main, simplifiés) : plus compacts que le nom écrit.
 * Le nom reste lisible par les lecteurs d'écran et dans l'infobulle.
 */
export const PLATFORM_NAME = Object.fromEntries(PLATFORMS.map((p) => [p, platformName(p)])) as Record<Platform, string>;

export function PlatformIcon({ platform, size = 14, className = '' }: { platform: Platform; size?: number; className?: string }) {
  if (platform === 'steam') {
    // Disque plein, piston découpé : anneau en haut à droite relié à un petit disque en bas à gauche.
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden>
        <mask id="steammm-steam-mask">
          <circle cx="12" cy="12" r="11.5" fill="white" />
          <circle cx="15.4" cy="8.8" r="4.4" fill="black" />
          <circle cx="15.4" cy="8.8" r="2.6" fill="white" />
          <path d="M1 13.2 8.6 16.4l3.4-4.9 1.6 1.2-3.6 5.1Z" fill="black" />
          <circle cx="8.4" cy="16.6" r="3" fill="black" />
          <circle cx="8.4" cy="16.6" r="1.5" fill="white" />
        </mask>
        <circle cx="12" cy="12" r="11.5" fill="currentColor" mask="url(#steammm-steam-mask)" />
      </svg>
    );
  }
  // Écusson avec un « E ».
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="currentColor" aria-hidden>
      <path d="M4.5 2h15a1 1 0 0 1 1 1v14.2a1 1 0 0 1-.55.9L12 22.3l-7.95-4.2a1 1 0 0 1-.55-.9V3a1 1 0 0 1 1-1Zm3 4v10h6.5v-2H9.6v-2.1h3.9V9.9H9.6V8H14V6H7.5Z" fillRule="evenodd" />
    </svg>
  );
}

/** Pastille de plateforme : logo seul (le nom est dans l'infobulle et pour les lecteurs d'écran). */
export function PlatformBadge({ platform, size = 13 }: { platform: Platform; size?: number }) {
  return (
    <span
      title={PLATFORM_NAME[platform]}
      className="inline-flex items-center justify-center rounded-md p-1"
      style={{ color: platformColor(platform), background: 'color-mix(in srgb, var(--fg) 8%, transparent)' }}
    >
      <PlatformIcon platform={platform} size={size} />
      <span className="sr-only">{PLATFORM_NAME[platform]}</span>
    </span>
  );
}
