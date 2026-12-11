// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { lazyPage } from '../../src/renderer/lazy-page';

afterEach(cleanup);

const Hello = () => <p>Page chargée</p>;

function show(Page: ReturnType<typeof lazyPage>) {
  return render(
    <Suspense fallback={<p>En attente</p>}>
      <Page />
    </Suspense>,
  );
}

describe('lazyPage (n° 19)', () => {
  it('charge la page à la première visite, avec l’écran d’attente le temps du chargement', async () => {
    const load = vi.fn(async () => ({ default: Hello }));
    const Page = lazyPage(load);
    expect(load).not.toHaveBeenCalled();
    show(Page);
    expect(screen.getByText('En attente')).toBeInTheDocument();
    expect(await screen.findByText('Page chargée')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('une page chargée d’avance s’affiche tout de suite, sans écran d’attente', async () => {
    const load = vi.fn(async () => ({ default: Hello }));
    const Page = lazyPage(load);
    await Page.preload();
    await Page.preload();
    show(Page);
    expect(screen.getByText('Page chargée')).toBeInTheDocument();
    expect(screen.queryByText('En attente')).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('un échec de chargement peut être réessayé', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('illisible')).mockResolvedValue({ default: Hello });
    const Page = lazyPage(load);
    await expect(Page.preload()).rejects.toThrow('illisible');
    await Page.preload();
    show(Page);
    expect(screen.getByText('Page chargée')).toBeInTheDocument();
  });
});
