// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { api } from '../../src/renderer/bridge';

describe('aperçu web : compte Xbox', () => {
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
});
