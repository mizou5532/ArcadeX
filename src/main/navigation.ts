/** What the main window does with a navigation the renderer started (link click, location change). */
export type NavigationDecision = 'allow' | 'external' | 'block';

/** Only https pages may be handed to the user's browser. */
export function isExternalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname !== '';
  } catch {
    return false;
  }
}

const withoutHash = (url: string): string | null => {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
};

/**
 * The app window only ever shows its own page (dev server URL or the packaged file:// index):
 * reloading it is allowed, https links open in the browser, anything else is blocked — otherwise
 * a plain <a href> would replace the app in its frameless window and get the preload bridge.
 */
export function decideNavigation(current: string, target: string): NavigationDecision {
  const page = withoutHash(current);
  if (page !== null && page === withoutHash(target)) return 'allow';
  return isExternalUrl(target) ? 'external' : 'block';
}

const parseHttps = (url: string): URL | null => {
  try {
    const u = new URL(url);
    // Pas d'identifiants dans l'adresse (« https://x@hôte ») : ils servent à tromper l'œil.
    return u.protocol === 'https:' && u.hostname !== '' && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
};

/** #15 : page https d'Epic, reconnue par l'hôte exact (epicgames.com ou un sous-domaine), jamais par le chemin. */
export function isEpicHostUrl(url: string): boolean {
  const host = parseHttps(url)?.hostname.toLowerCase();
  return !!host && (host === 'epicgames.com' || host.endsWith('.epicgames.com'));
}

/** #15 : page de redirection d'Epic où se lit le code de connexion (seule page dont on lit le contenu). */
export function isEpicRedirectUrl(url: string): boolean {
  return isEpicHostUrl(url) && new URL(url).pathname.startsWith('/id/api/redirect');
}

/**
 * #15 : navigations permises dans la fenêtre de connexion Epic. Seulement du https : la connexion par
 * un compte externe (Google, Xbox, PlayStation, Apple…) passe par d'autres sites, qu'on ne peut pas
 * lister sans risquer de la casser ; le code, lui, n'est lu que sur une page d'Epic.
 */
export function isEpicLoginNavigation(url: string): boolean {
  return parseHttps(url) !== null;
}

/** Sites que l'appli peut ouvrir dans le navigateur (hôtes exacts, port par défaut). */
const EXTERNAL_HOSTS = new Set([
  'store.epicgames.com',
  'store.steampowered.com',
  'isthereanydeal.com',
  'itad.link',
  'www.cheapshark.com',
  'www.gamerpower.com',
  'steamcommunity.com',
  'www.pcgamingwiki.com',
  'moonlight-stream.org',
]);

/** Boutiques PC officielles permises (aucun revendeur de clés gris) : hôte exact ou sous-domaine direct. */
const OFFICIAL_STORE_DOMAINS = [
  'gog.com',
  'humblebundle.com',
  'fanatical.com',
  'greenmangaming.com',
  'ubisoft.com',
  'xbox.com',
  'microsoft.com',
  'ea.com',
  'battle.net',
  'gamesplanet.com',
  'gamersgate.com',
  'wingamestore.com',
  'macgamestore.com',
  'indiegala.com',
  'gamebillet.com',
  'dlgamer.com',
  'dreamgame.com',
  'voidu.com',
  '2game.com',
  'joybuggy.com',
  'nuuvem.com',
  'itch.io',
  'planetplay.com',
  'allyouplay.com',
  'newegg.com',
  'newegg.ca',
  'directg.net',
  'noctre.com',
  'etail.market',
  'firesquid.games',
  'playsum.live',
];

/**
 * Lien que `openExternalUrl` peut ouvrir. L'adresse est décortiquée (protocole https exact, aucun
 * identifiant, hôte exact) : l'ancien contrôle par début de texte laissait passer par exemple
 * « https://localhost:47990@autre-site/ », qui mène en fait à « autre-site ».
 */
export function isAllowedExternalLink(url: string): boolean {
  const u = parseHttps(url);
  if (!u) return false;
  const host = u.hostname.toLowerCase();
  if (EXTERNAL_HOSTS.has(host)) return u.port === '';
  if (u.port === '' && OFFICIAL_STORE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return true;
  // Sunshine (diffusion vers la télé) : sa page GitHub et son interface locale.
  if (host === 'github.com') return u.port === '' && (u.pathname === '/LizardByte/Sunshine' || u.pathname.startsWith('/LizardByte/Sunshine/'));
  if (host === 'localhost') return u.port === '47990';
  return false;
}

