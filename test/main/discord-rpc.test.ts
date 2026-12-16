import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  DISCORD_OPCODE,
  DiscordRpcService,
  buildDiscordActivity,
  decodeDiscordFrames,
  discordIpcPaths,
  encodeDiscordFrame,
  type IpcSocket,
} from '../../src/main/discord-rpc';

function makeMockSocket() {
  const ee = new EventEmitter();
  const sent: { opcode: number; data: unknown }[] = [];
  let destroyed = false;
  const sock: IpcSocket = {
    write: (buf: Buffer) => {
      const { frames } = decodeDiscordFrames(buf);
      for (const f of frames) {
        sent.push(f);
        if (f.opcode === DISCORD_OPCODE.HANDSHAKE) {
          queueMicrotask(() => {
            ee.emit('data', encodeDiscordFrame(DISCORD_OPCODE.FRAME, { evt: 'READY', data: {} }));
          });
        }
      }
    },
    destroy: () => {
      destroyed = true;
      ee.emit('close');
    },
    on: ee.on.bind(ee) as IpcSocket['on'],
  };
  return { sock, sent, isDestroyed: () => destroyed };
}

describe('Discord Rich Presence IPC (n° 76)', () => {
  it('encode et décode correctement les trames binaires IPC', () => {
    const f1 = encodeDiscordFrame(DISCORD_OPCODE.HANDSHAKE, { v: 1, client_id: '123' });
    const f2 = encodeDiscordFrame(DISCORD_OPCODE.FRAME, { cmd: 'SET_ACTIVITY', nonce: 'abc' });
    const { frames, rest } = decodeDiscordFrames(Buffer.concat([f1, f2]));
    expect(rest.length).toBe(0);
    expect(frames).toEqual([
      { opcode: DISCORD_OPCODE.HANDSHAKE, data: { v: 1, client_id: '123' } },
      { opcode: DISCORD_OPCODE.FRAME, data: { cmd: 'SET_ACTIVITY', nonce: 'abc' } },
    ]);
  });

  it('construit les chemins IPC Windows et Unix et formate l’activité', () => {
    expect(discordIpcPaths('win32')[0]).toBe('\\\\?\\pipe\\discord-ipc-0');
    expect(discordIpcPaths('darwin', { TMPDIR: '/var/tmp' })[0]).toBe('/var/tmp/discord-ipc-0');

    const act = buildDiscordActivity({ title: 'Hollow Knight: Silksong', platform: 'steam' }, '2026-11-29T12:00:00Z');
    expect(act).toEqual({
      details: 'Hollow Knight: Silksong',
      state: 'Sur Steam · via ArcadeX',
      timestamps: { start: Math.floor(Date.parse('2026-11-29T12:00:00Z') / 1000) },
    });
  });

  it('nomme la plateforme du jeu en cours, quelle qu’elle soit', () => {
    expect(buildDiscordActivity({ title: 'VALORANT', platform: 'riot' }, 'x').state).toBe('Sur Riot Games · via ArcadeX');
    expect(buildDiscordActivity({ title: 'Forza Horizon 5', platform: 'xbox' }, 'x').state).toBe('Sur Xbox · via ArcadeX');
  });

  it('ne se connecte pas quand l’option est désactivée, puis envoie et efface l’activité quand activée', async () => {
    let enabled = false;
    const mock = makeMockSocket();
    const connect = vi.fn(async () => mock.sock);
    const rpc = new DiscordRpcService({
      enabled: () => enabled,
      clientId: '999',
      connect,
      paths: () => ['/tmp/discord-ipc-0'],
      pid: 4242,
    });

    const session = { gameId: 'steam:1030300', startedAt: '2026-11-29T12:00:00Z' };
    const game = { title: 'Hollow Knight: Silksong', platform: 'steam' as const };

    // Désactivé par défaut : aucune tentative de connexion
    await rpc.sync(session, game);
    expect(connect).not.toHaveBeenCalled();

    // Activé : handshake + SET_ACTIVITY
    enabled = true;
    await rpc.sync(session, game);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(mock.sent[0]).toEqual({ opcode: DISCORD_OPCODE.HANDSHAKE, data: { v: 1, client_id: '999' } });
    expect(mock.sent[1].opcode).toBe(DISCORD_OPCODE.FRAME);
    expect(mock.sent[1].data).toMatchObject({
      cmd: 'SET_ACTIVITY',
      args: {
        pid: 4242,
        activity: { details: 'Hollow Knight: Silksong', state: 'Sur Steam · via ArcadeX' },
      },
    });

    // Même session : pas de renvoi inutile
    await rpc.sync(session, game);
    expect(mock.sent).toHaveLength(2);

    // Fin de partie : efface l'activité et ferme le socket
    await rpc.sync(null, null);
    expect(mock.sent[2].data).toMatchObject({
      cmd: 'SET_ACTIVITY',
      args: { pid: 4242, activity: null },
    });
    expect(mock.isDestroyed()).toBe(true);
  });

  it('un effacement pendant une connexion lente empêche l’envoi de l’activité (audit m1)', async () => {
    const mock = makeMockSocket();
    let resolveConnect: ((s: typeof mock.sock) => void) | null = null;
    const connect = vi.fn(() => new Promise<typeof mock.sock>((res) => { resolveConnect = res; }));
    const rpc = new DiscordRpcService({
      enabled: () => true,
      clientId: '999',
      connect,
      paths: () => ['/tmp/discord-ipc-0'],
      pid: 4242,
    });
    const session = { gameId: 'steam:1030300', startedAt: '2026-11-29T12:00:00Z' };
    const game = { title: 'Hollow Knight: Silksong', platform: 'steam' as const };

    const pending = rpc.sync(session, game);
    // Le jeu est quitté avant même que la connexion aboutisse.
    await rpc.sync(null, null);
    resolveConnect!(mock.sock);
    await pending;

    const activities = mock.sent.filter((f) => (f.data as { cmd?: string })?.cmd === 'SET_ACTIVITY');
    expect(activities).toEqual([]);
  });
});
