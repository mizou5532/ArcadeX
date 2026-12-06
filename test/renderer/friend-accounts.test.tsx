// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { FriendAccount, LinkedFriend } from '@shared/types';
import { demoFriendLinks } from '@shared/demo-friends';
import { api } from '../../src/renderer/bridge';
import { FriendAccountsCard, TogetherCard } from '../../src/renderer/components/FriendAccounts';

const demo = demoFriendLinks();
const karim = demo.find((p) => p.name === 'Karim')!;

function renderWith(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  await api.setFriendLinks(demoFriendLinks());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const saved = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.at(-1)![0] as LinkedFriend[];
const accountsOf = (list: LinkedFriend[], name: string): FriendAccount[] => list.find((p) => p.name === name)!.accounts;

describe('carte « Ses comptes »', () => {
  it('keeps a change that arrived meanwhile from the other computer', async () => {
    const user = userEvent.setup();
    renderWith(<FriendAccountsCard person={karim} steam={{ steamId: 'demo-karim', name: 'Karim' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    // La synchro vient d'ajouter un compte à Sarah ; la carte affichée ne l'a pas encore relu.
    const synced = demoFriendLinks().map((p) => (p.name === 'Sarah' ? { ...p, accounts: [...p.accounts, { platform: 'gog' as const, id: 'sarah_gog' }] } : p));
    await api.setFriendLinks(synced);
    await user.click(within(card).getByRole('button', { name: 'Retirer Riot ID Karim#EUW' }));
    await vi.waitFor(async () => expect(accountsOf(await api.getFriendLinks(), 'Karim')).not.toContainEqual({ platform: 'riot', id: 'Karim#EUW' }));
    expect(accountsOf(await api.getFriendLinks(), 'Sarah')).toContainEqual({ platform: 'gog', id: 'sarah_gog' });
  });

  it('keeps saving after a failed save', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'setFriendLinks').mockRejectedValueOnce(new Error('disque plein'));
    renderWith(<FriendAccountsCard person={karim} steam={{ steamId: 'demo-karim', name: 'Karim' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    await user.click(within(card).getByRole('button', { name: 'Retirer Riot ID Karim#EUW' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(accountsOf(await api.getFriendLinks(), 'Karim')).toContainEqual({ platform: 'riot', id: 'Karim#EUW' });
    await user.click(within(card).getByRole('button', { name: 'Retirer BattleTag Karim#2194' }));
    await vi.waitFor(async () => expect(accountsOf(await api.getFriendLinks(), 'Karim')).toEqual([{ platform: 'steam', id: 'demo-karim' }, { platform: 'riot', id: 'Karim#EUW' }]));
  });

  it('never undoes a change still being saved (two quick removals)', async () => {
    const user = userEvent.setup();
    const real = api.setFriendLinks;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    // Le premier enregistrement traîne (disque occupé) : la seconde action part pendant ce temps.
    vi.spyOn(api, 'setFriendLinks').mockImplementationOnce(async (list) => {
      await gate;
      return real(list);
    });
    renderWith(<FriendAccountsCard person={karim} steam={{ steamId: 'demo-karim', name: 'Karim' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    await user.click(within(card).getByRole('button', { name: 'Retirer Riot ID Karim#EUW' }));
    await user.click(within(card).getByRole('button', { name: 'Retirer BattleTag Karim#2194' }));
    release();
    await vi.waitFor(async () => expect(accountsOf(await api.getFriendLinks(), 'Karim')).toEqual([{ platform: 'steam', id: 'demo-karim' }]));
    await new Promise((r) => setTimeout(r, 20));
    expect(accountsOf(await api.getFriendLinks(), 'Karim')).toEqual([{ platform: 'steam', id: 'demo-karim' }]);
  });

  it('lists his accounts with copy, and a public profile link only when one exists', async () => {
    const user = userEvent.setup();
    renderWith(<FriendAccountsCard person={karim} steam={{ steamId: 'demo-karim', name: 'Karim' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    expect(within(card).getByText('Karim#EUW')).toBeInTheDocument();
    expect(within(card).getByText('Riot Games')).toBeInTheDocument();
    const riot = within(card).getByRole('link', { name: 'Voir le profil Riot ID Karim#EUW' });
    expect(riot).toHaveAttribute('href', 'https://tracker.gg/valorant/profile/riot/Karim%23EUW/overview');
    expect(riot).toHaveAttribute('target', '_blank');
    expect(riot).toHaveAttribute('rel', 'noreferrer');
    expect(within(card).getByRole('link', { name: 'Voir le profil BattleTag Karim#2194' })).toHaveAttribute('href', 'https://overwatch.blizzard.com/fr-fr/career/Karim-2194/');
    expect(within(card).queryByRole('link', { name: /Compte Steam/ })).toBeNull();
    expect(within(within(card).getByText('demo-karim').closest('li')!).queryByText('Voir le profil')).toBeNull();
    expect(within(card).queryByRole('button', { name: /Retirer Compte Steam/ })).toBeNull();
    // userEvent.setup() installe son propre presse-papiers : on l'espionne.
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(within(card).getByRole('button', { name: 'Copier Riot ID Karim#EUW' }));
    expect(writeText).toHaveBeenCalledWith('Karim#EUW');
  });

  it('adds an account: platform choice, help, plain-words error, then the new list is saved', async () => {
    const user = userEvent.setup();
    const set = vi.spyOn(api, 'setFriendLinks');
    renderWith(<FriendAccountsCard person={karim} steam={{ steamId: 'demo-karim', name: 'Karim' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    await user.click(within(card).getByRole('button', { name: 'Associer un compte' }));
    const platform = within(card).getByRole('combobox', { name: 'Plateforme' });
    expect(within(platform).queryByRole('option', { name: 'Steam' })).toBeNull();
    await user.selectOptions(platform, 'riot');
    expect(within(card).getByText('Son pseudo et son tag, séparés par # (ex. Karim#EUW).')).toBeInTheDocument();
    await user.type(within(card).getByRole('textbox', { name: 'Riot ID' }), 'Karim');
    await user.click(within(card).getByRole('button', { name: 'Associer' }));
    expect(within(card).getByRole('alert')).toHaveTextContent('Un Riot ID s’écrit Pseudo#TAG (ex. Karim#EUW).');
    expect(set).not.toHaveBeenCalled();
    await user.selectOptions(platform, 'xbox');
    await user.clear(within(card).getByRole('textbox', { name: 'Gamertag' }));
    await user.type(within(card).getByRole('textbox', { name: 'Gamertag' }), '  Karim   Plays ');
    await user.click(within(card).getByRole('button', { name: 'Associer' }));
    expect(accountsOf(saved(set), 'Karim')).toContainEqual({ platform: 'xbox', id: 'Karim Plays' });
    expect(await within(card).findByText('Karim Plays')).toBeInTheDocument();
  });

  it('refuses an account already linked to someone else, whatever its case and spaces', async () => {
    const user = userEvent.setup();
    const set = vi.spyOn(api, 'setFriendLinks');
    renderWith(<FriendAccountsCard person={karim} steam={{ steamId: 'demo-karim', name: 'Karim' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    await user.click(within(card).getByRole('button', { name: 'Associer un compte' }));
    await user.selectOptions(within(card).getByRole('combobox', { name: 'Plateforme' }), 'epic');
    await user.type(within(card).getByRole('textbox', { name: 'Pseudo Epic' }), '  SARAH_EPIC ');
    await user.click(within(card).getByRole('button', { name: 'Associer' }));
    expect(within(card).getByRole('alert')).toHaveTextContent('Ce compte est déjà associé à Sarah.');
    expect(set).not.toHaveBeenCalled();
  });

  it('creates the card of a Steam friend with his first other account', async () => {
    const user = userEvent.setup();
    const set = vi.spyOn(api, 'setFriendLinks');
    renderWith(<FriendAccountsCard person={undefined} steam={{ steamId: 'demo-ines', name: 'Inès' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    expect(within(card).getByText('demo-ines')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Associer un compte' }));
    await user.selectOptions(within(card).getByRole('combobox', { name: 'Plateforme' }), 'riot');
    await user.type(within(card).getByRole('textbox', { name: 'Riot ID' }), 'Inès#EUW');
    await user.click(within(card).getByRole('button', { name: 'Associer' }));
    expect(accountsOf(saved(set), 'Inès')).toEqual([{ platform: 'steam', id: 'demo-ines' }, { platform: 'riot', id: 'Inès#EUW' }]);
    // La fiche créée est aussitôt celle de la carte : son nouveau compte se retire.
    expect(await within(card).findByRole('button', { name: 'Retirer Riot ID Inès#EUW' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Retirer Compte Steam/ })).toBeNull();
  });

  it('removes an account', async () => {
    const user = userEvent.setup();
    const set = vi.spyOn(api, 'setFriendLinks');
    renderWith(<FriendAccountsCard person={karim} steam={{ steamId: 'demo-karim', name: 'Karim' }} />);
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    await user.click(within(card).getByRole('button', { name: 'Retirer BattleTag Karim#2194' }));
    expect(accountsOf(saved(set), 'Karim').map((a) => a.platform)).toEqual(['steam', 'riot']);
  });
});

describe('carte « Ensemble »', () => {
  it('shows the platforms we share and my games to launch together there', async () => {
    renderWith(<TogetherCard name="Karim" accounts={karim.accounts} steamFriend />);
    const card = await screen.findByRole('region', { name: 'Ensemble' });
    expect(within(card).getByText('Chargement de ta bibliothèque…')).toBeInTheDocument();
    const shared = await within(card).findByRole('list', { name: 'Plateformes en commun' });
    expect(within(shared).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Steam', 'Riot Games', 'Battle.net']);
    const games = within(card).getByRole('list', { name: 'À lancer ensemble' });
    const titles = within(games).getAllByRole('link').map((a) => a.textContent);
    expect(titles).toEqual(expect.arrayContaining(['VALORANT', 'League of Legends', 'Overwatch 2']));
    expect(titles).toHaveLength(3);
    expect(within(games).getByRole('link', { name: 'Overwatch 2' })).toHaveAttribute('href', '/game/battlenet%3Aprometheus');
  });

  it('counts Steam when he is my Steam friend, even before any account is linked', async () => {
    renderWith(<TogetherCard name="Inès" accounts={[]} steamFriend />);
    const card = await screen.findByRole('region', { name: 'Ensemble' });
    const shared = await within(card).findByRole('list', { name: 'Plateformes en commun' });
    expect(within(shared).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Steam']);
    expect(within(card).getByText(/Associe ses comptes des autres plateformes/)).toBeInTheDocument();
  });

  it('says so when we share no platform yet', async () => {
    renderWith(<TogetherCard name="Mehdi" accounts={[]} steamFriend={false} />);
    const card = await screen.findByRole('region', { name: 'Ensemble' });
    expect(await within(card).findByText(/Pas encore de plateforme en commun avec Mehdi/)).toBeInTheDocument();
    expect(within(card).queryByRole('list', { name: 'À lancer ensemble' })).toBeNull();
  });
});
