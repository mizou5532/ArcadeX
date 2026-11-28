// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLibrary, useLibrarySync } from '../../src/renderer/hooks';
import { CustomArtHost } from '../../src/renderer/components/CustomArtModal';
import { api } from '../../src/renderer/bridge';
import { onToast } from '../../src/renderer/toast';
import Library from '../../src/renderer/pages/Library';

const SILKSONG = 'steam:1030300';

function Page() {
  useLibrarySync();
  const { data } = useLibrary();
  return (
    <>
      <Library />
      <CustomArtHost games={data?.games} />
    </>
  );
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const silksong = async () => (await api.getLibrary()).games.find((g) => g.id === SILKSONG)!;

beforeEach(() => localStorage.clear());
afterEach(async () => {
  cleanup();
  for (const k of ['cover', 'hero', 'logo'] as const) await api.setCustomArt(SILKSONG, k, null);
});

async function openEditor(user: ReturnType<typeof userEvent.setup>) {
  const card = await screen.findByText('Hollow Knight: Silksong');
  await user.pointer({ keys: '[MouseRight]', target: card });
  await user.click(await screen.findByRole('menuitem', { name: 'Personnaliser les images…' }));
  return screen.findByRole('dialog', { name: 'Images de Hollow Knight: Silksong' });
}

describe('images personnalisées (n° 35)', () => {
  it('choisit une jaquette dans le catalogue puis rétablit l’originale', async () => {
    const user = userEvent.setup();
    setup();
    const original = (await silksong()).art.cover;
    const dialog = await openEditor(user);
    expect(within(dialog).queryByRole('button', { name: /Rétablir/ })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Chercher' }));
    const choices = await within(dialog).findAllByRole('button', { name: /Utiliser cette image/ });
    await user.click(choices[0]);

    expect(await within(dialog).findByRole('button', { name: /Rétablir l.original/ })).toBeInTheDocument();
    const g = await silksong();
    expect(g.customArt).toEqual(['cover']);
    expect(g.art.cover).not.toBe(original);

    await user.click(within(dialog).getByRole('button', { name: /Rétablir l.original/ }));
    expect((await silksong()).art.cover).toBe(original);
    expect(within(dialog).queryByRole('button', { name: /Rétablir/ })).toBeNull();
  });

  it('utilise un fichier du PC pour le logo et refuse un fichier qui n’est pas une image', async () => {
    const user = userEvent.setup();
    setup();
    const dialog = await openEditor(user);
    await user.click(within(dialog).getByRole('tab', { name: 'Logo' }));
    const input = within(dialog).getByTestId('art-file') as HTMLInputElement;

    await user.upload(input, new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' }));
    expect(await within(dialog).findByRole('button', { name: /Rétablir l.original/ })).toBeInTheDocument();
    expect((await silksong()).art.logo).toMatch(/^data:image\/png;base64,/);

    const toasts: string[] = [];
    const off = onToast((m) => toasts.push(m));
    await userEvent.setup({ applyAccept: false }).upload(input, new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    off();
    expect(toasts.some((m) => m.startsWith('Image refusée'))).toBe(true);
  });

  it('sans clé SteamGridDB, invite à ouvrir les Réglages', async () => {
    const user = userEvent.setup();
    await api.saveSteamGridDb('');
    setup();
    const dialog = await openEditor(user);
    await user.click(within(dialog).getByRole('button', { name: 'Chercher' }));
    expect(await within(dialog).findByText(/Ajoute une clé SteamGridDB/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Ouvrir les Réglages' })).toBeInTheDocument();
    await api.saveSteamGridDb('demo');
  });
});
