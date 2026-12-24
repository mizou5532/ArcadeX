// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { checkAccount } from '../../src/shared/friend-links';
import { demoFriendLinks } from '../../src/shared/demo-friends';
import { api } from '../../src/renderer/bridge';
import FriendsHub, { ALL_FRIENDS_OPEN_KEY, IGNORED_SUGGESTIONS_KEY } from '../../src/renderer/pages/FriendsHub';
import { PLANNER_KEY } from '../../src/renderer/components/FriendsShowcase';
import { timeAgo } from '../../src/renderer/components/FriendActivity';
import { setLanguage } from '../../src/shared/i18n';

/** Page de destination d'une fiche : affiche l'identifiant décodé. */
function CardPage() {
  return <p data-testid="card-page">{useParams().id}</p>;
}

function renderHub() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/friends']}>
        <Routes>
          <Route path="/friends" element={<FriendsHub />} />
          <Route path="/ami/:id" element={<CardPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  localStorage.clear();
  await api.setFriendLinks(demoFriendLinks());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('page « Tes amis »', () => {
  it('shows the five leaderboards with me in them', async () => {
    renderHub();
    const boards = await screen.findByRole('region', { name: 'Classements' });
    for (const t of ['Heures sur 2 semaines', 'Heures au total', 'Jeux possédés', 'Jeux lancés', 'Affinité avec toi']) {
      expect(within(boards).getByRole('region', { name: t })).toBeInTheDocument();
    }
    const total = within(boards).getByRole('region', { name: 'Heures au total' });
    expect(within(total).getByText('Toi')).toBeInTheDocument();
    expect(within(total).getByRole('link', { name: 'Karim' })).toHaveAttribute('href', '/friend/demo-karim');
    expect(within(within(boards).getByRole('region', { name: 'Affinité avec toi' })).queryByText('Toi')).not.toBeInTheDocument();
  });

  it('shows the activity feed with readable sentences', async () => {
    renderHub();
    const feed = await screen.findByRole('region', { name: 'Activité de tes amis' });
    expect(within(feed).getAllByRole('listitem').length).toBeGreaterThanOrEqual(10);
    expect(within(feed).getAllByText(/a lancé/).map((e) => e.textContent)).toContain('Sarah a lancé Hades II pour la première fois');
    expect(within(feed).getAllByText(/à sa bibliothèque/).length).toBeGreaterThan(0);
    expect(within(feed).getAllByRole('link', { name: 'Hollow Knight: Silksong' })[0]).toHaveAttribute('href', '/game/steam%3A1030300');
  });

  it('lists every friend, in game first, linking to profiles', async () => {
    renderHub();
    const all = await screen.findByRole('region', { name: 'Tous tes amis' });
    expect(within(all).getByRole('heading', { name: 'Tous tes amis (7)' })).toBeInTheDocument();
    const links = within(all).getAllByRole('link');
    // En jeu d'abord, triés par jeu : Hades II (Sarah) avant Silksong (Karim).
    expect(links[0]).toHaveTextContent('Sarah');
    expect(links[1]).toHaveAttribute('href', '/friend/demo-karim');
    expect(within(all).getByText('Profil privé')).toBeInTheDocument();
  });

  it('explains when friends are unavailable', async () => {
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ status: 'unavailable', friends: [], events: [] });
    renderHub();
    expect(await screen.findByText(/Amis indisponibles/)).toBeInTheDocument();
  });

  it('expands a long feed', async () => {
    const base = await api.getFriendsOverview();
    const events = Array.from({ length: 20 }, (_, i) => ({ ...base.events[0], appId: String(i), at: new Date(Date.now() - i * 60_000).toISOString() }));
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ ...base, events });
    renderHub();
    const feed = await screen.findByRole('region', { name: 'Activité de tes amis' });
    expect(within(feed).getAllByRole('listitem')).toHaveLength(15);
    await userEvent.click(within(feed).getByRole('button', { name: 'Voir les 5 autres' }));
    expect(within(feed).getAllByRole('listitem')).toHaveLength(20);
  });
});

describe('amis des autres plateformes', () => {
  async function openAddForm() {
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un ami' }));
    return screen.getByRole('region', { name: 'Ajouter un ami' });
  }

  it('adds a friend with a first account and opens the new card', async () => {
    renderHub();
    const form = await openAddForm();
    await userEvent.type(within(form).getByLabelText('Nom'), '  Léa  ');
    await userEvent.selectOptions(within(form).getByLabelText('Plateforme'), 'riot');
    await userEvent.type(within(form).getByLabelText('Riot ID'), ' Léa #EUW ');
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }));
    const page = await screen.findByTestId('card-page');
    const lea = (await api.getFriendLinks()).find((p) => p.name === 'Léa');
    expect(lea?.accounts).toEqual([{ platform: 'riot', id: 'Léa#EUW' }]);
    expect(page).toHaveTextContent(lea!.id);
  });

  it('never offers Steam in the form', async () => {
    renderHub();
    const form = await openAddForm();
    const options = within(within(form).getByLabelText('Plateforme')).getAllByRole('option').map((o) => o.textContent);
    expect(options).not.toContain('Steam');
    expect(options).toContain('Riot Games');
  });

  it('asks for a name', async () => {
    renderHub();
    const form = await openAddForm();
    expect(within(form).getByLabelText('Nom')).toHaveFocus();
    await userEvent.type(within(form).getByLabelText('Nom'), '   ');
    await userEvent.selectOptions(within(form).getByLabelText('Plateforme'), 'riot');
    await userEvent.type(within(form).getByLabelText('Riot ID'), 'Léa#EUW');
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Donne-lui un nom.');
    expect(await api.getFriendLinks()).toHaveLength(6);
  });

  it('explains a malformed identifier', async () => {
    renderHub();
    const form = await openAddForm();
    await userEvent.type(within(form).getByLabelText('Nom'), 'Léa');
    await userEvent.selectOptions(within(form).getByLabelText('Plateforme'), 'riot');
    await userEvent.type(within(form).getByLabelText('Riot ID'), 'Lea');
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }));
    expect(within(form).getByRole('alert')).toHaveTextContent((checkAccount('riot', 'Lea') as { error: string }).error);
  });

  it("refuses an account already on someone's card", async () => {
    renderHub();
    const form = await openAddForm();
    await userEvent.type(within(form).getByLabelText('Nom'), 'Karim bis');
    await userEvent.selectOptions(within(form).getByLabelText('Plateforme'), 'riot');
    await userEvent.type(within(form).getByLabelText('Riot ID'), 'karim#euw');
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Ce compte est déjà associé à Karim.');
    expect(screen.queryByTestId('card-page')).not.toBeInTheDocument();
    expect(await api.getFriendLinks()).toEqual(demoFriendLinks());
  });

  it('refuses a 301st friend', async () => {
    const many = Array.from({ length: 300 }, (_, i) => ({
      id: `ami:${i.toString(16).padStart(12, '0')}`,
      name: `Ami ${i}`,
      accounts: [{ platform: 'gog' as const, id: `joueur_${i}` }],
      createdAt: '2026-11-01T20:00:00.000Z',
    }));
    await api.setFriendLinks(many);
    renderHub();
    await screen.findByRole('heading', { name: 'Sur d’autres plateformes (300)' });
    const form = await openAddForm();
    await userEvent.type(within(form).getByLabelText('Nom'), 'Léa');
    await userEvent.selectOptions(within(form).getByLabelText('Plateforme'), 'riot');
    await userEvent.type(within(form).getByLabelText('Riot ID'), 'Léa#EUW');
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Tu as déjà 300 amis enregistrés : retire une fiche pour en ajouter une.');
    expect(await api.getFriendLinks()).toHaveLength(300);
  });

  it('says so when the new friend cannot be saved', async () => {
    vi.spyOn(api, 'setFriendLinks').mockRejectedValue(new Error('disque plein'));
    renderHub();
    const form = await openAddForm();
    await userEvent.type(within(form).getByLabelText('Nom'), 'Léa');
    await userEvent.selectOptions(within(form).getByLabelText('Plateforme'), 'riot');
    await userEvent.type(within(form).getByLabelText('Riot ID'), 'Léa#EUW');
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Impossible d’enregistrer cet ami. Réessaie.');
    expect(screen.queryByTestId('card-page')).not.toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Ajouter' })).toBeEnabled();
  });

  it('closes the form on « Annuler »', async () => {
    renderHub();
    const form = await openAddForm();
    expect(screen.queryByRole('button', { name: 'Ajouter un ami' })).not.toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('region', { name: 'Ajouter un ami' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajouter un ami' })).toBeInTheDocument();
  });

  it('lists the friends who are not Steam friends, with their platforms', async () => {
    renderHub();
    const others = await screen.findByRole('region', { name: 'Sur d’autres plateformes' });
    expect(within(others).getByRole('heading', { name: 'Sur d’autres plateformes (3)' })).toBeInTheDocument();
    const cards = within(others).getAllByRole('link');
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['/ami/ami%3Ade0000000005', '/ami/ami%3Ade0000000004', '/ami/ami%3Ade0000000006']);
    expect(cards[1]).toHaveTextContent('Mehdi');
    expect(within(cards[1]).getByText('Riot Games')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Ubisoft Connect')).toBeInTheDocument();
  });

  it("shows a Steam friend's other platforms on his card", async () => {
    renderHub();
    const all = await screen.findByRole('region', { name: 'Tous tes amis' });
    const karim = within(all).getByRole('link', { name: /Karim/ });
    expect(within(karim).getByText('Riot Games')).toBeInTheDocument();
    expect(within(karim).getByText('Battle.net')).toBeInTheDocument();
    expect(within(karim).queryByText('Steam')).not.toBeInTheDocument();
    const ines = within(all).getByRole('link', { name: /Inès/ });
    expect(within(ines).queryByText('Riot Games')).not.toBeInTheDocument();
  });

  it('links a card to the Steam friend with the same name', async () => {
    renderHub();
    const same = await screen.findByRole('region', { name: 'Même personne ?' });
    expect(within(same).getAllByRole('listitem')).toHaveLength(1);
    await userEvent.click(within(same).getByRole('button', { name: /^Associer Nora/ }));
    await screen.findByRole('heading', { name: 'Sur d’autres plateformes (2)' });
    expect(screen.queryByRole('region', { name: 'Même personne ?' })).not.toBeInTheDocument();
    const nora = (await api.getFriendLinks()).find((p) => p.id === 'ami:de0000000006');
    expect(nora?.accounts).toEqual([{ platform: 'ea', id: 'NoraEA' }, { platform: 'steam', id: 'demo-nora' }]);
    const all = screen.getByRole('region', { name: 'Tous tes amis' });
    expect(within(within(all).getByRole('link', { name: /Nora/ })).getByText('EA app')).toBeInTheDocument();
  });

  it('remembers an ignored suggestion on this computer', async () => {
    renderHub();
    const same = await screen.findByRole('region', { name: 'Même personne ?' });
    await userEvent.click(within(same).getByRole('button', { name: /^Ignorer/ }));
    expect(screen.queryByRole('region', { name: 'Même personne ?' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(IGNORED_SUGGESTIONS_KEY) ?? '[]')).toEqual(['ami:de0000000006|demo-nora']);
    cleanup();
    renderHub();
    await screen.findByRole('region', { name: 'Tous tes amis' });
    expect(screen.queryByRole('region', { name: 'Même personne ?' })).not.toBeInTheDocument();
    expect((await api.getFriendLinks()).find((p) => p.id === 'ami:de0000000006')?.accounts).toEqual([{ platform: 'ea', id: 'NoraEA' }]);
  });

  it('keeps the last 200 ignored suggestions', async () => {
    const old = Array.from({ length: 200 }, (_, i) => `ami:old${i}|demo-x`);
    localStorage.setItem(IGNORED_SUGGESTIONS_KEY, JSON.stringify(old));
    renderHub();
    const same = await screen.findByRole('region', { name: 'Même personne ?' });
    await userEvent.click(within(same).getByRole('button', { name: /^Ignorer/ }));
    const kept: string[] = JSON.parse(localStorage.getItem(IGNORED_SUGGESTIONS_KEY) ?? '[]');
    expect(kept).toHaveLength(200);
    expect(kept[0]).toBe('ami:old1|demo-x');
    expect(kept.at(-1)).toBe('ami:de0000000006|demo-nora');
  });

  it('survives a damaged list of ignored suggestions', async () => {
    localStorage.setItem(IGNORED_SUGGESTIONS_KEY, '{oops');
    renderHub();
    expect(await screen.findByRole('region', { name: 'Même personne ?' })).toBeInTheDocument();
  });

  it('counts friends per platform', async () => {
    renderHub();
    const summary = await screen.findByRole('region', { name: 'Tes amis par plateforme' });
    await within(summary).findByText('Steam');
    expect(within(summary).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Steam 7',
      'Epic Games 2',
      // Fiche de Sarah + 3 amis du compte Xbox de démo sans fiche (Noa, TheoRush, InesK).
      'Xbox 4',
      'Riot Games 2',
      'Battle.net 2',
      'Ubisoft Connect 1',
      'EA app 1',
      'GOG 1',
    ]);
  });

  it('works without Steam: Steam message, cards under other platforms or Xbox friends, adding still possible', async () => {
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ status: 'unavailable', friends: [], events: [] });
    vi.spyOn(api, 'getFriends').mockResolvedValue({ state: 'unconfigured', friends: [], updatedAt: null });
    renderHub();
    expect(await screen.findByText(/Amis indisponibles/)).toBeInTheDocument();
    // Sarah est aussi une amie Xbox (compte Xbox de démo connecté) : sa fiche est dans « Amis Xbox », pas répétée.
    expect(await screen.findByRole('heading', { name: 'Sur d’autres plateformes (5)' })).toBeInTheDocument();
    const xbox = screen.getByRole('region', { name: 'Amis Xbox' });
    expect(within(xbox).getByRole('heading', { name: 'Amis Xbox (4)' })).toBeInTheDocument();
    expect(within(xbox).getByRole('listitem', { name: 'Sarah' })).toHaveTextContent('SarahPlays');
    expect(within(screen.getByRole('region', { name: 'Sur d’autres plateformes' })).queryByText('Sarah')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Même personne ?' })).not.toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Tes amis par plateforme' });
    expect(within(summary).getAllByRole('listitem')[0]).toHaveTextContent('Steam 3');
    const form = await openAddForm();
    expect(within(form).getByLabelText('Nom')).toBeInTheDocument();
  });

  it('ranks Xbox friends with Steam friends, by card', async () => {
    renderHub();
    const boards = await screen.findByRole('region', { name: 'Classements' });
    const total = within(boards).getByRole('region', { name: 'Heures au total' });
    // Noa (Xbox seul, sans fiche) a sa ligne, sans lien vers un profil Steam ; TheoRush (jeux privés) n'en a pas.
    expect(await within(total).findByText('Noa')).toBeInTheDocument();
    expect(within(total).queryByRole('link', { name: 'Noa' })).toBeNull();
    expect(within(total).queryByText('TheoRush')).toBeNull();
    // Sarah (Steam + Xbox sur la même fiche) n'apparaît qu'une fois.
    expect(within(total).getAllByText('Sarah')).toHaveLength(1);
    // Les jeux lancés restent sur Steam.
    expect(within(within(boards).getByRole('region', { name: 'Jeux lancés' })).queryByText('Noa')).toBeNull();
  });

  it('shows hours and games rankings without Steam when Xbox friends have known hours', async () => {
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ status: 'unavailable', friends: [], events: [] });
    vi.spyOn(api, 'getFriends').mockResolvedValue({ state: 'unconfigured', friends: [], updatedAt: null });
    renderHub();
    const boards = await screen.findByRole('region', { name: 'Classements' });
    expect(within(boards).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Heures au total', 'Jeux possédés']);
    const total = within(boards).getByRole('region', { name: 'Heures au total' });
    expect(within(total).getByText('Toi')).toBeInTheDocument();
    // Sarah a une fiche : son nom mène à sa fiche.
    expect(within(total).getByRole('link', { name: 'Sarah' }).getAttribute('href')).toMatch(/^\/ami\//);
  });

  it('keeps cards with a Steam account out of « other platforms » while Steam friends load', async () => {
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ status: 'loading', friends: [], events: [] });
    vi.spyOn(api, 'getFriends').mockResolvedValue({ state: 'loading', friends: [], updatedAt: null });
    renderHub();
    expect(await screen.findByText(/Chargement de tes amis/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Sur d’autres plateformes (3)' })).toBeInTheDocument();
  });

  it('never lists a friend shown among the Steam friends a second time', async () => {
    // La liste en direct est en erreur, l'aperçu (plus ancien) a encore les amis Steam.
    vi.spyOn(api, 'getFriends').mockResolvedValue({ state: 'error', friends: [], updatedAt: null });
    renderHub();
    const all = await screen.findByRole('region', { name: 'Tous tes amis' });
    expect(within(all).getByRole('link', { name: /Karim/ })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Sur d’autres plateformes (3)' })).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Tes amis par plateforme' });
    expect(within(summary).getAllByRole('listitem')[0]).toHaveTextContent('Steam 7');
  });

  it('invites to add a friend when no card exists yet', async () => {
    await api.setFriendLinks([]);
    renderHub();
    const others = await screen.findByRole('region', { name: 'Sur d’autres plateformes' });
    expect(within(others).getByText(/Ajoute un ami avec son pseudo/)).toBeInTheDocument();
  });
});

describe('page « Tes amis », mise en page Vitrine', () => {
  it('shows friends in game right now, with a launch button for my copy', async () => {
    const play = vi.spyOn(api, 'play').mockResolvedValue(undefined);
    renderHub();
    const live = await screen.findByRole('region', { name: 'En ce moment' });
    const items = within(live).getAllByRole('listitem');
    expect(items.map((li) => within(li).getAllByRole('link')[1]?.textContent)).toEqual(['Karim', 'Sarah']);
    // Karim joue à Silksong et Sarah à Hades II, deux jeux installés chez moi : « Lancer ».
    await userEvent.click(within(items[0]!).getByRole('button', { name: 'Lancer Hollow Knight: Silksong' }));
    expect(play).toHaveBeenCalledWith('steam:1030300');
    expect(within(items[1]!).getByRole('button', { name: 'Lancer Hades II' })).toBeInTheDocument();
  });

  it('says so when nobody is playing', async () => {
    vi.spyOn(api, 'getFriends').mockResolvedValue({ state: 'ok', friends: [], updatedAt: null });
    const real = await api.getFriendsOverview();
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ ...real, friends: real.friends.map((f) => ({ ...f, presence: { ...f.presence, status: 'offline' as const } })) });
    renderHub();
    const live = await screen.findByRole('region', { name: 'En ce moment' });
    expect(within(live).getByText(/Aucun ami ne joue en ce moment/)).toBeInTheDocument();
  });

  it('finds games for the ticked friends and remembers the choice', async () => {
    renderHub();
    const plan = await screen.findByRole('region', { name: 'On joue à quoi ce soir ?' });
    const chips = within(plan).getByRole('group', { name: 'Amis avec qui jouer' });
    // Tom (profil privé) ne peut pas être coché.
    expect(within(chips).queryByRole('button', { name: /Tom/ })).not.toBeInTheDocument();
    for (const b of within(chips).getAllByRole('button')) if (b.getAttribute('aria-pressed') === 'true') await userEvent.click(b);
    expect(within(plan).getByText(/Choisis au moins un ami/)).toBeInTheDocument();
    await userEvent.click(within(chips).getByRole('button', { name: /Karim/ }));
    expect(within(plan).getByRole('heading', { name: /Vous l’avez tous/ })).toBeInTheDocument();
    expect(within(plan).getByRole('link', { name: 'Hollow Knight: Silksong' })).toHaveAttribute('href', '/game/steam%3A1030300');
    expect(JSON.parse(localStorage.getItem(PLANNER_KEY) ?? '[]')).toEqual(['demo-karim']);
  });

  it('shows every game in common on demand, then folds back', async () => {
    renderHub();
    const plan = await screen.findByRole('region', { name: 'On joue à quoi ce soir ?' });
    const chips = within(plan).getByRole('group', { name: 'Amis avec qui jouer' });
    for (const b of within(chips).getAllByRole('button')) if (b.getAttribute('aria-pressed') === 'true') await userEvent.click(b);
    await userEvent.click(within(chips).getByRole('button', { name: /Lucas/ }));
    // Lucas et toi : plus de 3 jeux qui ne manquent qu'à une personne.
    const heading = within(plan).getByRole('heading', { name: /Il manque à une personne \((\d+)\)/ });
    const total = Number(/\((\d+)\)/.exec(heading.textContent ?? '')![1]);
    expect(total).toBeGreaterThan(3);
    const rows = () => within(plan).getAllByText(/Il manque à |Il te manque|Tout le monde l’a/).length;
    const before = rows();
    await userEvent.click(within(plan).getByRole('button', { name: `Voir les ${total - 3} autres` }));
    expect(rows()).toBe(before + total - 3);
    await userEvent.click(within(plan).getByRole('button', { name: 'Voir moins' }));
    expect(rows()).toBe(before);
  });

  // Date fixée : Sarah fête toujours ses 5 ans « aujourd’hui », mais Lucas aussi chaque 24 décembre
  // (la publication de la 0.3.87, lancée ce soir-là, a échoué sur un seul « Aujourd’hui » attendu).
  it.each([
    ['un jour ordinaire', new Date(2026, 9, 15, 18), 1],
    ['le 24 décembre, deux anniversaires le même jour', new Date(2026, 11, 24, 18), 2],
  ])('hands out titles of the moment and shows the friendship anniversary and close races (%s)', async (_nom, date, today) => {
    vi.useFakeTimers({ toFake: ['Date'], now: date });
    renderHub();
    const titles = await screen.findByRole('region', { name: 'Titres du moment' });
    expect(within(titles).getAllByRole('listitem').length).toBeGreaterThanOrEqual(3);
    expect(within(titles).getByRole('heading', { name: 'Le nolife du moment' })).toBeInTheDocument();
    const moments = screen.getByRole('region', { name: 'À ne pas manquer' });
    expect(within(moments).getAllByText('5 ans d’amitié').length).toBeGreaterThan(0);
    const sarah = within(moments).getAllByRole('listitem').find((li) => /5 ans d’amitié avec Sarah/.test(li.textContent ?? ''));
    expect(within(sarah!).getByText('Aujourd’hui')).toBeInTheDocument();
    expect(within(moments).getAllByText('Aujourd’hui')).toHaveLength(today);
    expect(within(moments).getAllByText(/pour toi,/).length).toBeGreaterThanOrEqual(2);
  });

  it('groups the activity feed by day', async () => {
    renderHub();
    const feed = await screen.findByRole('region', { name: 'Activité de tes amis' });
    expect(within(feed).getAllByRole('heading', { level: 3 }).length).toBeGreaterThanOrEqual(3);
  });

  it('keeps the list title a heading, with its fold button inside', async () => {
    renderHub();
    const all = await screen.findByRole('region', { name: 'Tous tes amis' });
    const heading = within(all).getByRole('heading', { level: 2 });
    expect(within(heading).getByRole('button', { expanded: true })).toBeInTheDocument();
  });

  it('folds and unfolds the list of all friends, and remembers it', async () => {
    renderHub();
    const all = await screen.findByRole('region', { name: 'Tous tes amis' });
    const toggle = within(all).getByRole('button', { expanded: true });
    expect(within(all).getAllByRole('link').length).toBe(7);
    await userEvent.click(toggle);
    expect(within(all).queryAllByRole('link')).toHaveLength(0);
    expect(localStorage.getItem(ALL_FRIENDS_OPEN_KEY)).toBe('0');
    await userEvent.click(within(all).getByRole('button', { expanded: false }));
    expect(within(all).getAllByRole('link').length).toBe(7);
  });
});

describe('timeAgo', () => {
  it('reads like a sentence start', () => {
    expect(timeAgo('2026-11-29T09:00:00.000Z', new Date('2026-11-29T12:00:00.000Z'))).toBe('Il y a 3 h');
  });
  it('is translated in English (it used to read « Seen 3 h ago »)', () => {
    setLanguage('en');
    try {
      expect(timeAgo('2026-11-29T09:00:00.000Z', new Date('2026-11-29T12:00:00.000Z'))).toBe('3 h ago');
      expect(timeAgo('2026-11-27T09:00:00.000Z', new Date('2026-11-29T12:00:00.000Z'))).toBe('2 d ago');
    } finally {
      setLanguage('fr');
    }
  });
});
