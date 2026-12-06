// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { demoFriendLinks } from '../../src/shared/demo-friends';
import type { FriendsSnapshot } from '../../src/shared/types';
import { api } from '../../src/renderer/bridge';
import { TopBar } from '../../src/renderer/components/TopBar';
import { BrumeSidebar } from '../../src/renderer/components/BrumeSidebar';

/** Entrée « Amis » de la navigation : la page sert aussi aux amis des autres plateformes (spec §5.2). */

function renderAt(path: string, ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const NAVS: [string, () => ReactNode][] = [
  ['la barre du haut', () => <TopBar overlay={false} onOpenSearch={() => undefined} />],
  ['la barre latérale', () => <BrumeSidebar />],
];

function friendsState(state: FriendsSnapshot['state']) {
  return vi.spyOn(api, 'getFriends').mockResolvedValue({ state, friends: [], updatedAt: null });
}

/** Attend que la liste d'amis et les fiches soient lues, puis que React ait rendu. */
async function settled(spies: { mock: { results: { value: unknown }[] } }[]) {
  await waitFor(() => spies.forEach((s) => expect(s.mock.results.length).toBeGreaterThan(0)));
  await Promise.all(spies.flatMap((s) => s.mock.results.map((r) => r.value)));
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(async () => {
  await api.setFriendLinks(demoFriendLinks());
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('entrée « Amis » de la barre du haut selon la largeur de la fenêtre', () => {
  // Sous 1 280 px (xl), la pastille peut se cacher seulement si le bouton « Amis Steam » est là : il mène à la page.
  const pillClasses = async () => {
    renderAt('/library', <TopBar overlay={false} onOpenSearch={() => undefined} />);
    const link = await within(screen.getByRole('navigation', { name: 'Navigation' })).findByRole('link', { name: 'Amis' });
    return link.className.split(/\s+/);
  };

  it('stays at every width when Steam is not set up (no « Amis Steam » button)', async () => {
    friendsState('unconfigured');
    expect(await pillClasses()).not.toContain('hidden');
  });

  it('stays at every width when Steam friends are turned off but friend cards exist', async () => {
    friendsState('disabled');
    expect(await pillClasses()).not.toContain('hidden');
  });

  it('may hide on a narrow window when the « Amis Steam » button is shown', async () => {
    vi.spyOn(api, 'getFriends').mockResolvedValue({ state: 'ok', friends: [], updatedAt: null });
    renderAt('/library', <TopBar overlay={false} onOpenSearch={() => undefined} />);
    await screen.findByRole('button', { name: /^Amis Steam/ });
    const link = within(screen.getByRole('navigation', { name: 'Navigation' })).getByRole('link', { name: 'Amis' });
    expect(link.className.split(/\s+/)).toEqual(expect.arrayContaining(['hidden', 'xl:inline-block']));
  });
});

describe.each(NAVS)('entrée « Amis » dans %s', (_where, ui) => {
  it('shows when Steam is not configured: the page is where friends from other platforms are added', async () => {
    friendsState('unconfigured');
    vi.spyOn(api, 'getFriendLinks').mockResolvedValue([]);
    renderAt('/library', ui());
    expect(await within(screen.getByRole('navigation', { name: 'Navigation' })).findByRole('link', { name: 'Amis' })).toHaveAttribute('href', '/friends');
  });

  it('hides when Steam friends are turned off and no friend card exists', async () => {
    const snap = friendsState('disabled');
    const links = vi.spyOn(api, 'getFriendLinks').mockResolvedValue([]);
    renderAt('/library', ui());
    await settled([snap, links]);
    expect(screen.queryByRole('link', { name: 'Amis' })).not.toBeInTheDocument();
  });

  it('shows when Steam friends are turned off but friend cards exist', async () => {
    friendsState('disabled');
    renderAt('/library', ui());
    expect(await screen.findByRole('link', { name: 'Amis' })).toBeInTheDocument();
  });

  it("is the current page on a friend's card", async () => {
    const classAt = async (path: string) => {
      renderAt(path, ui());
      // Apparence seulement : « active » est la marque de React Router, qu'aucun style n'utilise.
      const c = (await screen.findByRole('link', { name: 'Amis' })).className.replace(/\bactive\b/, '').trim();
      cleanup();
      return c;
    };
    const active = await classAt('/friends');
    expect(await classAt('/library')).not.toBe(active);
    expect(await classAt('/ami/ami%3Ade0000000004')).toBe(active);
  });
});
