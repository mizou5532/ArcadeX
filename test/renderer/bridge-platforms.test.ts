// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { api } from '../../src/renderer/bridge';

describe('aperçu web : comptes Xbox et Riot', () => {
  it('shows the demo Xbox account, signs out and back in', async () => {
    expect(await api.getXboxStatus()).toMatchObject({ state: 'ok', demo: true });
    expect((await api.getXboxFriends()).friends).toHaveLength(4);
    expect((await api.getXboxFriendProfile('demo-x-sarah'))?.friend.gamertag).toBe('SarahPlays');
    expect((await api.xboxLogout()).state).toBe('signed-out');
    expect((await api.getXboxFriends()).state).toBe('signed-out');
    expect(await api.getXboxFriendProfile('demo-x-sarah')).toBeNull();
    expect((await api.xboxLogin()).state).toBe('ok');
    expect((await api.getXboxFriends()).state).toBe('ok');
  });

  it('shows Riot friends and Valorant, and nothing once Riot reading is off', async () => {
    expect(await api.getRiotStatus()).toMatchObject({ state: 'ok', demo: true });
    expect((await api.getRiotFriends()).friends).toHaveLength(4);
    expect((await api.getValorant())?.matches).toHaveLength(30);
    await api.setSystemPrefs({ riotRead: false });
    expect((await api.getRiotStatus()).state).toBe('off');
    expect((await api.getRiotFriends()).state).toBe('off');
    expect(await api.getValorant()).toBeNull();
    await api.setSystemPrefs({ riotRead: true });
    expect((await api.getRiotStatus()).state).toBe('ok');
  });
});
