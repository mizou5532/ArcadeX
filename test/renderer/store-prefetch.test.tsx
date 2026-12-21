// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { StoreGameDetail } from '@shared/store';
import { api } from '../../src/renderer/bridge';
import { usePrefetchStoreGame, useStoreGameDetail, useStoreGamePreview } from '../../src/renderer/hooks';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const setup = () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => usePrefetchStoreGame(), { wrapper });
  return { client, prefetch: result.current };
};

const detail = (status: StoreGameDetail['status']) => ({ status, id: 'cs:1', title: 'Jeu', screenshots: [], tags: [], developers: [], publishers: [], reviews: [], offers: [], bundles: [] }) as StoreGameDetail;

describe('Boutique : fiche préparée au survol d’une carte', () => {
  it('se prépare quand la souris s’arrête sur la carte, pas quand elle ne fait que passer', async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(api, 'storeDetails').mockResolvedValue(detail('ok'));
    const { prefetch } = setup();

    const passing = prefetch('cs:1');
    passing.onMouseEnter();
    await act(async () => void vi.advanceTimersByTime(100));
    passing.onMouseLeave();
    await act(async () => void vi.advanceTimersByTime(500));
    expect(spy).not.toHaveBeenCalled();

    const staying = prefetch('cs:2');
    staying.onMouseEnter();
    await act(async () => void vi.advanceTimersByTime(200));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('cs:2');
  });

  it('une panne passagère n’est pas gardée comme fiche (la vraie ouverture redemande)', async () => {
    vi.useFakeTimers();
    vi.spyOn(api, 'storeDetails').mockResolvedValue(detail('error'));
    const { client, prefetch } = setup();
    prefetch('cs:3').onFocus();
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(client.getQueryData(['store-game', 'cs:3'])).toBeUndefined();
  });

  it('garde le titre et l’image de la carte cliquée pour les montrer pendant le chargement', () => {
    const { client, prefetch } = setup();
    prefetch('cs:4', { title: 'Final Fantasy VII Rebirth', appId: '2909400', image: 'https://x/capsule.jpg' }).onPointerDown();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useStoreGamePreview('cs:4'), { wrapper });
    expect(result.current).toEqual({ title: 'Final Fantasy VII Rebirth', appId: '2909400', image: 'https://x/capsule.jpg' });
    const { result: none } = renderHook(() => useStoreGamePreview('cs:5'), { wrapper });
    expect(none.current).toBeUndefined();
  });

  it('montre la fiche express d’abord (partielle), puis la complète la remplace', async () => {
    let finishFull: (d: StoreGameDetail) => void = () => {};
    vi.spyOn(api, 'storeDetails').mockImplementation((_id: string, opts?: { quick?: boolean }) =>
      opts?.quick
        ? Promise.resolve({ ...detail('ok'), partial: true, offers: [{ shopId: 1, shop: 'Steam', price: 1004, regular: 6699, cut: 85, currency: 'CAD', url: 'https://s' }] })
        : new Promise<StoreGameDetail>((r) => (finishFull = r)),
    );
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useStoreGameDetail('cs:9'), { wrapper });
    await waitFor(() => expect(result.current.data?.partial).toBe(true));
    expect(result.current.partial).toBe(true);
    expect(result.current.isLoading).toBe(false);
    await act(async () => finishFull({ ...detail('ok'), offers: [] }));
    await waitFor(() => expect(result.current.partial).toBe(false));
    expect(result.current.data?.partial).toBeUndefined();
  });
});
