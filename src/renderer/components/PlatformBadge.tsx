import type { ReactNode } from 'react';
import { platformColor, platformName, PLATFORMS } from '@shared/platforms';
import type { Platform } from '@shared/types';

/**
 * Logos des plateformes (dessinés à la main, simplifiés) : plus compacts que le nom écrit.
 * Le nom reste lisible par les lecteurs d'écran et dans l'infobulle.
 */
export const PLATFORM_NAME = Object.fromEntries(PLATFORMS.map((p) => [p, platformName(p)])) as Record<Platform, string>;

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Dessins 24 × 24 (couleur du texte) des plateformes autres que Steam. */
const DRAWINGS: Record<Exclude<Platform, 'steam'>, ReactNode> = {
  // Écusson avec un « E ».
  epic: (
    <path d="M4.5 2h15a1 1 0 0 1 1 1v14.2a1 1 0 0 1-.55.9L12 22.3l-7.95-4.2a1 1 0 0 1-.55-.9V3a1 1 0 0 1 1-1Zm3 4v10h6.5v-2H9.6v-2.1h3.9V9.9H9.6V8H14V6H7.5Z" fillRule="evenodd" fill="currentColor" />
  ),
  // Disque plein traversé d'un « X ».
  xbox: (
    <path d="M12 1.5a10.5 10.5 0 1 1 0 21 10.5 10.5 0 0 1 0-21ZM5 7l5 5-5 5 2 2 5-5 5 5 2-2-5-5 5-5-2-2-5 5-5-5Z" fillRule="evenodd" fill="currentColor" />
  ),
  // « R » anguleux.
  riot: (
    <path d="M5 3h9.5a5 5 0 0 1 1.7 9.7L19.5 21h-4.3l-3-7.6H9V21H5Zm4 3.6v3.4h5.2a1.7 1.7 0 0 0 0-3.4Z" fillRule="evenodd" fill="currentColor" />
  ),
  // Deux orbites croisées autour d'un noyau.
  battlenet: (
    <>
      <ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-50 12 12)" {...stroke} />
      <ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(50 12 12)" {...stroke} />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </>
  ),
  // Anneau et spirale.
  ubisoft: (
    <>
      <circle cx="12" cy="12" r="9.2" {...stroke} strokeWidth={2.4} />
      <path d="M12 7.4a4.6 4.6 0 1 0 4.6 4.6" {...stroke} strokeWidth={2.4} />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
    </>
  ),
  // Cercle avec « E » (trois barres) et « A ».
  ea: (
    <>
      <circle cx="12" cy="12" r="10" {...stroke} strokeWidth={1.8} />
      <path d="M5.8 8.2h4.4M5.8 12h3.6M5.8 15.8h4.4" {...stroke} strokeWidth={1.9} />
      <path d="M12.4 15.8 15.3 8.2l2.9 7.6M13.6 13h3.4" {...stroke} strokeWidth={1.9} />
    </>
  ),
  // Carré arrondi et « G ».
  gog: (
    <>
      <rect x="2.6" y="2.6" width="18.8" height="18.8" rx="5" {...stroke} strokeWidth={2} />
      <path d="M15.6 9.2A4.2 4.2 0 1 0 16.2 13h-3.6" {...stroke} />
    </>
  ),
  // Sourire en flèche sous une manette stylisée.
  amazon: (
    <>
      <path d="M8 5.5h8a3 3 0 0 1 3 3v.8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-.8a3 3 0 0 1 3-3Z" {...stroke} strokeWidth={1.9} />
      <path d="M3.5 15c4.8 3.4 12.2 3.4 17 0" {...stroke} />
      <path d="M17.2 14.1 20.6 15l-.9 3.4" {...stroke} strokeWidth={1.9} />
    </>
  ),
  // Carré plein percé d'une étoile.
  rockstar: (
    <path d="M5 2h14a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Zm7 4.2-1.47 4.18-4.43.1 3.52 2.69-1.26 4.25L12 14.9l3.64 2.52-1.26-4.25 3.52-2.69-4.43-.1Z" fillRule="evenodd" fill="currentColor" />
  ),
  // Manette : jeu ajouté à la main.
  manual: (
    <>
      <path d="M7.2 7h9.6a4.4 4.4 0 0 1 4.2 5.7l-1 3.3a2.3 2.3 0 0 1-3.9.9L14.4 15H9.6l-1.7 1.9A2.3 2.3 0 0 1 4 16l-1-3.3A4.4 4.4 0 0 1 7.2 7Z" {...stroke} strokeWidth={1.9} />
      <path d="M8 9.6v3.2M6.4 11.2h3.2" {...stroke} strokeWidth={1.8} />
      <circle cx="15.6" cy="10.2" r="1" fill="currentColor" />
      <circle cx="17.4" cy="12.2" r="1" fill="currentColor" />
    </>
  ),
};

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
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden>
      {DRAWINGS[platform] ?? DRAWINGS.manual}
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
