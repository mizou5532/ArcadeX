// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LinkedFriend } from '@shared/types';
import { demoFriendLinks } from '@shared/demo-friends';
import { api } from '../../src/renderer/bridge';
import PersonProfile from '../../src/renderer/pages/PersonProfile';
import FriendProfilePage from '../../src/renderer/pages/FriendProfile';
import { personPath } from '../../src/renderer/hooks';

function Where() {
  return <div data-testid="where">{decodeURIComponent(useLocation().pathname)}</div>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/ami/:id" element={<><PersonProfile /><Where /></>} />
          <Route path="/friend/:steamId" element={<><FriendProfilePage /><Where /></>} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const demo = demoFriendLinks();
const idOf = (name: string) => demo.find((p) => p.name === name)!.id;
const saved = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.at(-1)![0] as LinkedFriend[];
const GONE: LinkedFriend = { id: 'ami:00000000a11e', name: 'Ancien', accounts: [{ platform: 'steam', id: '76561198000000009' }, { platform: 'riot', id: 'Ancien#EUW' }], createdAt: '2026-11-01T10:00:00.000Z' };

beforeEach(async () => {
  await api.setFriendLinks(demoFriendLinks());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('fiche d’un ami hors Steam', () => {
  it('shows the name, the accounts and « Ensemble »', async () => {
    renderAt(personPath(idOf('Mehdi')));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mehdi' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Ses comptes' })).getByText('Mehdi#7777')).toBeInTheDocument();
    const shared = await within(screen.getByRole('region', { name: 'Ensemble' })).findByRole('list', { name: 'Plateformes en commun' });
    expect(within(shared).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Riot Games', 'Ubisoft Connect']);
  });

  it('opens the Steam profile instead when the card belongs to a current Steam friend', async () => {
    renderAt(personPath(idOf('Karim')));
    expect(await screen.findByText('/friend/demo-karim')).toBeInTheDocument();
  });

  it('keeps showing the card when its Steam account is no longer a friend, without a loop', async () => {
    await api.setFriendLinks([...demoFriendLinks(), GONE]);
    renderAt(personPath(GONE.id));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ancien' })).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(`/ami/${GONE.id}`);
    expect(screen.queryByRole('region', { name: 'C’est aussi un ami Steam ?' })).toBeNull();
  });

  it('links the card to a Steam friend (same name suggested first), then opens his profile', async () => {
    const user = userEvent.setup();
    const set = vi.spyOn(api, 'setFriendLinks');
    renderAt(personPath(idOf('Nora')));
    const link = await screen.findByRole('region', { name: 'C’est aussi un ami Steam ?' });
    expect(within(link).getByRole('combobox', { name: 'Ami Steam' })).toHaveValue('demo-nora');
    await user.click(within(link).getByRole('button', { name: 'Relier' }));
    expect(saved(set).find((p) => p.id === idOf('Nora'))!.accounts).toEqual([{ platform: 'ea', id: 'NoraEA' }, { platform: 'steam', id: 'demo-nora' }]);
    expect(await screen.findByText('/friend/demo-nora')).toBeInTheDocument();
  });

  it('asks for a second click before removing the friend', async () => {
    const user = userEvent.setup();
    const set = vi.spyOn(api, 'setFriendLinks');
    renderAt(personPath(idOf('Jade')));
    await user.click(await screen.findByRole('button', { name: 'Retirer cet ami' }));
    expect(set).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirmer le retrait de Jade' }));
    expect(saved(set).some((p) => p.id === idOf('Jade'))).toBe(false);
    expect(await screen.findByText('/friends')).toBeInTheDocument();
  });

  it('says when the card does not exist', async () => {
    renderAt(personPath('ami:000000000000'));
    expect(await screen.findByRole('heading', { name: 'Ami introuvable' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tes amis' })).toHaveAttribute('href', '/friends');
  });
});

describe('profil Steam introuvable', () => {
  it('opens the card of a current Steam friend whose profile cannot load, and stays there', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getFriendProfile').mockResolvedValue(null);
    renderAt('/friend/demo-karim');
    await user.click(await screen.findByRole('link', { name: 'Voir la fiche de Karim' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Karim' })).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(`/ami/${idOf('Karim')}`);
  });


  it('leads to his card when one is linked to that Steam account', async () => {
    await api.setFriendLinks([...demoFriendLinks(), GONE]);
    renderAt('/friend/76561198000000009');
    expect(await screen.findByRole('heading', { name: 'Profil introuvable' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Voir la fiche de Ancien' })).toHaveAttribute('href', '/ami/ami%3A00000000a11e');
  });
});

describe('renommer une fiche d’ami', () => {
  it('renomme la fiche (nom nettoyé, vide refusé)', async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(api, 'setFriendLinks');
    renderAt(personPath(idOf('Mehdi')));
    await user.click(await screen.findByRole('button', { name: 'Renommer' }));
    const input = screen.getByRole('textbox', { name: 'Nouveau nom' });
    expect(input).toHaveAttribute('maxLength', '40');
    await user.clear(input);
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Donne-lui un nom.')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
    await user.type(input, '  Mehdi le boss  ');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mehdi le boss' })).toBeInTheDocument();
    expect(saved(spy).find((p) => p.id === idOf('Mehdi'))!.name).toBe('Mehdi le boss');
  });

  it('donne un nom à un ami Steam depuis « Ses comptes », même sans fiche', async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(api, 'setFriendLinks');
    renderAt('/friend/demo-lucas');
    const card = await screen.findByRole('region', { name: 'Ses comptes' });
    await user.click(within(card).getByRole('button', { name: 'Renommer' }));
    const field = within(card).getByRole('textbox', { name: 'Nouveau nom' });
    expect(field).toHaveValue('Lucas');
    await user.clear(field);
    await user.type(field, 'Lulu');
    await user.click(within(card).getByRole('button', { name: 'Enregistrer' }));
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    const card2 = saved(spy).find((p) => p.accounts.some((a) => a.platform === 'steam' && a.id === 'demo-lucas'));
    expect(card2?.name).toBe('Lulu');
    // Le profil affiche tout de suite le nouveau nom, et rappelle le pseudo Steam.
    expect(await screen.findByRole('heading', { level: 1, name: 'Lulu' })).toBeInTheDocument();
    expect(screen.getByText('Pseudo Steam : Lucas')).toBeInTheDocument();
  });
});
