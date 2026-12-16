// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Game } from '../../src/shared/types';
import { plural, setLanguage, t } from '../../src/shared/i18n';
import { formatBytes } from '../../src/shared/format';
import { api } from '../../src/renderer/bridge';
import { formatCoverMeta } from '../../src/renderer/components/GameCover';
import { TopBar } from '../../src/renderer/components/TopBar';
import { DiagnosticModal } from '../../src/renderer/components/DiagnosticModal';
import { formatRate } from '../../src/renderer/components/UpdatesPanel';
import { resetGameGroupingCache } from '../../src/renderer/game-grouping';
import Home from '../../src/renderer/pages/Home';

/**
 * Régressions de l'audit du 16 déc. 2026, mineurs d'interface m12 à m21 :
 * des textes qui contournaient la traduction ou figeaient la mauvaise langue.
 */

function makeGame(partial: Partial<Game> & { id: string; title: string }): Game {
  return {
    platform: 'steam',
    platformId: partial.id.split(':')[1] ?? partial.id,
    installed: true,
    installPath: 'C:/Games/' + partial.title,
    sizeOnDisk: 10_000_000_000,
    playtimeMinutes: 0,
    lastPlayed: '2026-11-28T10:00:00Z',
    art: {},
    meta: { genres: ['Action'], tags: ['Solo'], screenshots: [], fetchedAt: '2026-11-28T10:00:00Z' },
    achievements: null,
    update: { status: 'up-to-date' },
    collections: [],
    favorite: false,
    ...partial,
  };
}

function renderAt(path: string, ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  resetGameGroupingCache();
  setLanguage('fr');
});

describe('audit 16 déc. — textes d’interface (m12 à m21)', () => {
  it('m12 : la méta d’une jaquette jamais jouée suit la langue active', () => {
    const never = makeGame({ id: 'steam:1', title: 'Never', lastPlayed: null, playtimeMinutes: 0 });
    expect(formatCoverMeta(never)).toBe('Jamais joué');
    setLanguage('en');
    expect(formatCoverMeta(never)).toBe('Never played');
  });

  it('m13 : le compteur de la barre de recherche égale l’ensemble de la palette (masqués exclus, doublons regroupés)', async () => {
    const gtaSteam = makeGame({ id: 'steam:271590', title: 'Grand Theft Auto V', playtimeMinutes: 1200 });
    const gtaEpic = makeGame({ id: 'epic:gta-enh', title: 'Grand Theft Auto V Enhanced', platform: 'epic', playtimeMinutes: 180 });
    const hidden = makeGame({ id: 'steam:999', title: 'Hidden Game', hidden: true });
    const other = makeGame({ id: 'steam:42', title: 'Other Game' });
    vi.spyOn(api, 'getLibrary').mockResolvedValue({
      games: [gtaSteam, gtaEpic, hidden, other],
      refreshedAt: '2026-11-29T10:00:00Z',
      refreshing: false,
      errors: [],
      demo: false,
      steamRunning: true,
      collections: [],
      smartCollections: [],
    });
    renderAt('/library', <TopBar overlay={false} onOpenSearch={() => undefined} />);
    // 4 jeux bruts → 2 entrées cherchables : le groupe GTA + Other Game (le masqué est exclu).
    expect(await screen.findByText('Rechercher parmi tes 2 jeux')).toBeInTheDocument();
  });

  it('m14 : la rangée Favoris affiche le total réel et un « Tout voir » quand elle est tronquée à 12', async () => {
    const favorites = Array.from({ length: 13 }, (_, i) =>
      makeGame({
        id: `steam:fav${i + 1}`,
        title: `Fav ${String(i + 1).padStart(2, '0')}`,
        favorite: true,
        playtimeMinutes: 60,
        lastPlayed: `2026-11-${String(28 - i).padStart(2, '0')}T10:00:00Z`,
      }),
    );
    vi.spyOn(api, 'getLibrary').mockResolvedValue({
      games: favorites,
      refreshedAt: '2026-11-29T10:00:00Z',
      refreshing: false,
      errors: [],
      demo: false,
      steamRunning: true,
      collections: [],
      smartCollections: [],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="*" element={<div>Autre page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const section = await screen.findByRole('region', { name: 'Favoris' });
    expect(within(section).getByRole('link', { name: 'Tout voir (13) →' })).toBeInTheDocument();
    expect(within(section).queryByText('13 jeux')).toBeNull();
  });

  it('m15 : les pluriels des Stats passent par plural(), jamais un « s »/« x » collé après traduction', () => {
    setLanguage('en');
    expect(
      plural(2, '{neverPlayedCount} jamais lancé', '{neverPlayedCount} jamais lancés', { neverPlayedCount: '2' }),
    ).toBe('2 never launched');
    expect(
      plural(2, 'Temps non communiqué pour {unknownPlaytimeCount} jeu', 'Temps non communiqué pour {unknownPlaytimeCount} jeux', { unknownPlaytimeCount: '2' }),
    ).toBe('Playtime unknown for 2 games');
    expect(
      plural(1, 'Temps non communiqué pour {unknownPlaytimeCount} jeu', 'Temps non communiqué pour {unknownPlaytimeCount} jeux', { unknownPlaytimeCount: '1' }),
    ).toBe('Playtime unknown for 1 game');
  });

  it('m16 à m19 : les libellés passés par t() ont leur traduction anglaise', () => {
    setLanguage('en');
    expect(t('soit {duration}', { duration: '45 min' })).toBe('i.e. 45 min');
    expect(t('Moyenne / session')).toBe('Average / session');
    expect(t('vers {hour} h', { hour: 22 })).toBe('around 22:00');
    expect(t('Valeur actuelle : {value}', { value: '10 €' })).toBe('Current value: 10 €');
    expect(t('Inclinaison {pct} %', { pct: 42 })).toBe('Tilt 42 %');
  });

  it('m20 : le libellé de catégorie d’un rapport de diagnostic se résout dans la langue active au rendu', async () => {
    // Le module a été importé en français (langue de démarrage des tests) :
    // un libellé figé à l'import resterait en français après le changement de langue.
    setLanguage('en');
    vi.spyOn(api, 'listDiagnosticReports').mockResolvedValue([
      {
        id: 'r1',
        fileName: 'diag-r1.json',
        createdAt: '2026-12-10T10:00:00Z',
        category: 'launch',
        durationSec: 30,
        sampleCount: 12,
        summaryText: '',
      },
    ]);
    renderAt('/', (
      <DiagnosticModal
        onClose={() => undefined}
        recordingState={{ recording: false, startedAt: null, category: 'launch', sampleCount: 0 }}
        onRecordingStateChange={() => undefined}
      />
    ));
    expect(await screen.findByText('Game won’t start')).toBeInTheDocument();
    expect(screen.queryByText('Jeu ne se lance pas')).toBeNull();
  });

  it('m21 : un débit nul utilise l’unité localisée de formatBytes', () => {
    expect(formatRate(0)).toBe(`${formatBytes(0)}/s`);
    setLanguage('en');
    expect(formatRate(0)).toBe(`${formatBytes(0)}/s`);
    expect(formatRate(0)).not.toContain(' o/s');
  });
});
