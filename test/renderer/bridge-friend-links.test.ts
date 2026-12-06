// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { LinkedFriend } from '@shared/types';
import { cleanFriendLinks } from '@shared/friend-links';
import { demoFriendLinks, demoFriends } from '@shared/demo-friends';
import { api } from '../../src/renderer/bridge';

const KARIM: LinkedFriend = { id: 'ami:0123456789ab', name: 'Karim', accounts: [{ platform: 'riot', id: 'Karim#EUW' }], createdAt: '2026-12-01T10:00:00.000Z' };

describe('aperçu web : fiches d’amis', () => {
  it('starts from valid demo cards: three Steam friends with other accounts, three people outside Steam', async () => {
    const demo = demoFriendLinks();
    expect(cleanFriendLinks(demo)).toEqual(demo);
    expect(demo.map((p) => [p.name, p.accounts.map((a) => a.platform)])).toEqual([
      ['Karim', ['steam', 'riot', 'battlenet']],
      ['Sarah', ['steam', 'xbox', 'epic']],
      ['Lucas', ['steam', 'epic']],
      ['Mehdi', ['riot', 'ubisoft']],
      ['Jade', ['battlenet', 'gog']],
      ['Nora', ['ea']],
    ]);
    const steamIds = new Set(demoFriends().map((f) => f.steamId));
    for (const p of demo) for (const a of p.accounts) if (a.platform === 'steam') expect(steamIds.has(a.id)).toBe(true);
    expect(demoFriends().some((f) => f.name === 'Nora')).toBe(true);
    expect(await api.getFriendLinks()).toEqual(demo);
  });

  it('cleans what it saves, like the app', async () => {
    expect(await api.setFriendLinks([KARIM, { id: 'x' } as unknown as LinkedFriend])).toEqual([KARIM]);
    expect(await api.getFriendLinks()).toEqual([KARIM]);
  });
});
