// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { STORE_PLATFORMS } from '@shared/platforms';
import { createDemoApi } from '../../src/renderer/bridge';
import { demoMessage, onToast } from '../../src/renderer/toast';

let unsubscribe: () => void = () => undefined;
afterEach(() => unsubscribe());

describe('connecteurs du mode démo (aperçu web)', () => {
  it('donne l’état de chaque plateforme et simule les changements', async () => {
    const api = createDemoApi();
    const toasts: string[] = [];
    unsubscribe = onToast((m) => toasts.push(m));
    const status = await api.getStoreStatus();
    expect(status.map((s) => s.platform)).toEqual([...STORE_PLATFORMS]);
    expect(status.every((s) => s.enabled)).toBe(true);
    expect(await api.setStoreEnabled('xbox', false)).toEqual(status);
    expect(await api.chooseManualGame()).toBeNull();
    await api.addManualGame({ title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe' });
    await api.removeManualGame('manual:0123456789ab');
    expect(toasts).toEqual([demoMessage(), demoMessage(), demoMessage(), demoMessage()]);
  });
});
