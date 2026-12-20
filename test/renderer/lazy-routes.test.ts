import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// N° 19 (audit du 11 déc.) : le rendu tenait en un seul fichier de 3,76 Mo, non compressé, et toutes
// les pages se chargeaient au démarrage. Les pages lourdes qu'on n'ouvre pas au lancement se
// chargent maintenant à la demande (React.lazy), et la construction de l'appli compresse le code.
const app = readFileSync(join(__dirname, '../../src/renderer/App.tsx'), 'utf8');

const LAZY_PAGES = ['GameDetail', 'Stats', 'Salon', 'Settings', 'Wishlist', 'Store', 'StoreGame', 'FriendProfile', 'FriendsHub', 'PersonProfile'];
const EAGER_PAGES = ['Home', 'Library'];

describe('chargement des pages à la demande (n° 19)', () => {
  it.each(LAZY_PAGES)('la page %s se charge à la demande', (page) => {
    expect(app).not.toMatch(new RegExp(`^import ${page} from './pages/${page}';`, 'm'));
    expect(app).toMatch(new RegExp(`const ${page} = lazyPage\\(\\(\\) => import\\('./pages/${page}'\\)\\);`));
  });

  it.each(EAGER_PAGES)('la page %s (ouverte au lancement) reste dans le fichier principal', (page) => {
    expect(app).toMatch(new RegExp(`^import ${page} from './pages/${page}';`, 'm'));
  });

  it('preloadPages charge d’avance chacune des pages à la demande', () => {
    const body = app.slice(app.indexOf('export function preloadPages'), app.indexOf('/** Pages dont la barre'));
    for (const page of LAZY_PAGES) expect(body, page).toMatch(new RegExp(`\\b${page}\\b`));
  });

  it('les pages sont enveloppées dans un Suspense avec un écran d’attente léger', () => {
    expect(app).toMatch(/<Suspense fallback=\{<PageFallback \/>\}>/);
  });

  it('la construction de l’appli compresse le code du rendu', async () => {
    const config = (await import('../../electron.vite.config')).default as { renderer?: { build?: { minify?: unknown } } };
    expect(config.renderer?.build?.minify).toBe(true);
  });
});
