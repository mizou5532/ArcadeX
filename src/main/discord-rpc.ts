import { randomUUID } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { platformName } from '@shared/platforms';
import type { LiveSession, Platform } from '@shared/types';
import { t } from '@shared/i18n';

/**
 * N° 76 : client IPC Discord Rich Presence minimal, sans dépendance externe.
 * Parle directement au tube nommé local de Discord (`\\?\pipe\discord-ipc-0..9` sous Windows,
 * socket Unix `discord-ipc-0..9` sous macOS / Linux). Ne lance jamais d'erreur si Discord
 * n'est pas ouvert.
 */

export const DISCORD_OPCODE = {
  HANDSHAKE: 0,
  FRAME: 1,
  CLOSE: 2,
  PING: 3,
  PONG: 4,
} as const;

/** Identifiant d'application Discord par défaut pour ArcadeX (surchargeable via env `ARCADEX_DISCORD_CLIENT_ID`). */
export const DEFAULT_DISCORD_CLIENT_ID = '1312000000000000000';

export interface DiscordActivity {
  details: string;
  state: string;
  timestamps?: { start: number };
}

export interface IpcSocket {
  write(data: Buffer): void;
  destroy(): void;
  on(event: 'data', listener: (chunk: Buffer) => void): unknown;
  on(event: 'close' | 'error', listener: () => void): unknown;
}

/** Encode une trame binaire Discord IPC (en-tête 8 octets little-endian + JSON UTF-8). */
export function encodeDiscordFrame(opcode: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const frame = Buffer.allocUnsafe(8 + body.length);
  frame.writeUInt32LE(opcode, 0);
  frame.writeUInt32LE(body.length, 4);
  body.copy(frame, 8);
  return frame;
}

/** Décode les trames complètes d'un tampon Discord IPC et retourne le reliquat. */
export function decodeDiscordFrames(buf: Buffer): { frames: { opcode: number; data: unknown }[]; rest: Buffer } {
  const frames: { opcode: number; data: unknown }[] = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const opcode = buf.readUInt32LE(offset);
    const len = buf.readUInt32LE(offset + 4);
    if (offset + 8 + len > buf.length) break;
    const raw = buf.subarray(offset + 8, offset + 8 + len).toString('utf8');
    let data: unknown = null;
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw;
    }
    frames.push({ opcode, data });
    offset += 8 + len;
  }
  return { frames, rest: buf.subarray(offset) };
}

/** Chemins candidats du socket IPC Discord local selon le système. */
export function discordIpcPaths(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (platform === 'win32') {
    return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  }
  const base = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || '/tmp';
  return Array.from({ length: 10 }, (_, i) => path.posix.join(base, `discord-ipc-${i}`));
}

/** Construit l'objet d'activité Discord à partir du jeu en cours (n° 42). */
export function buildDiscordActivity(
  game: { title: string; platform: Platform },
  startedAt: string,
): DiscordActivity {
  const platformLabel = platformName(game.platform);
  const activity: DiscordActivity = {
    details: game.title.slice(0, 128),
    state: t('Sur {platformLabel} · via ArcadeX', { platformLabel }),
  };
  const ms = Date.parse(startedAt);
  if (!Number.isNaN(ms)) {
    activity.timestamps = { start: Math.floor(ms / 1000) };
  }
  return activity;
}

function defaultConnect(socketPath: string): Promise<IpcSocket> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(socketPath);
    const onError = (err: Error) => {
      sock.destroy();
      reject(err);
    };
    sock.once('error', onError);
    sock.once('connect', () => {
      sock.off('error', onError);
      resolve(sock);
    });
  });
}

export interface DiscordRpcDeps {
  enabled: () => boolean;
  clientId?: string;
  connect?: (socketPath: string) => Promise<IpcSocket>;
  paths?: () => string[];
  pid?: number;
}

export class DiscordRpcService {
  private socket: IpcSocket | null = null;
  private ready = false;
  private lastKey: string | null = null;
  private connecting: Promise<boolean> | null = null;
  /** Jeton de génération : invalide un sync encore en connexion quand un effacement survient. */
  private generation = 0;
  private readonly clientId: string;
  private readonly connectFn: (socketPath: string) => Promise<IpcSocket>;
  private readonly pathsFn: () => string[];
  private readonly pid: number;

  constructor(private readonly deps: DiscordRpcDeps) {
    this.clientId = deps.clientId || process.env.ARCADEX_DISCORD_CLIENT_ID || DEFAULT_DISCORD_CLIENT_ID;
    this.connectFn = deps.connect ?? defaultConnect;
    this.pathsFn = deps.paths ?? (() => discordIpcPaths());
    this.pid = deps.pid ?? process.pid;
  }

  /** Met à jour ou efface le statut Discord selon l'interrupteur et la session en cours. */
  async sync(
    session: LiveSession | null | undefined,
    game: { title: string; platform: Platform } | null | undefined,
  ): Promise<void> {
    const gen = ++this.generation;
    if (!this.deps.enabled() || !session || !game) {
      this.clearAndDisconnect();
      return;
    }
    const key = `${session.gameId}:${session.startedAt}:${game.title}`;
    if (this.socket && this.ready && this.lastKey === key) return;

    const ok = await this.ensureConnected();
    if (!ok || !this.socket) return;
    // Pendant la connexion, un effacement (ou un sync plus récent) a pu arriver : ne pas
    // réafficher un jeu déjà quitté.
    if (gen !== this.generation) return;

    const activity = buildDiscordActivity(game, session.startedAt);
    try {
      this.socket.write(
        encodeDiscordFrame(DISCORD_OPCODE.FRAME, {
          cmd: 'SET_ACTIVITY',
          args: { pid: this.pid, activity },
          nonce: randomUUID(),
        }),
      );
      this.lastKey = key;
    } catch {
      this.dropSocket();
    }
  }

  disconnect(): void {
    this.clearAndDisconnect();
  }

  private clearAndDisconnect(): void {
    this.generation++;
    if (this.socket) {
      try {
        this.socket.write(
          encodeDiscordFrame(DISCORD_OPCODE.FRAME, {
            cmd: 'SET_ACTIVITY',
            args: { pid: this.pid, activity: null },
            nonce: randomUUID(),
          }),
        );
      } catch {
        // Discord peut déjà être fermé
      }
    }
    this.dropSocket();
  }

  private dropSocket(): void {
    const s = this.socket;
    this.socket = null;
    this.ready = false;
    this.lastKey = null;
    try {
      s?.destroy();
    } catch {
      // ignoré
    }
  }

  private ensureConnected(): Promise<boolean> {
    if (this.socket && this.ready) return Promise.resolve(true);
    if (this.connecting) return this.connecting;
    this.connecting = this.doConnect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async doConnect(): Promise<boolean> {
    for (const p of this.pathsFn()) {
      let sock: IpcSocket;
      try {
        sock = await this.connectFn(p);
      } catch {
        continue;
      }
      const ok = await this.handshake(sock);
      if (ok) {
        this.socket = sock;
        this.ready = true;
        return true;
      }
      try {
        sock.destroy();
      } catch {
        // ignoré
      }
    }
    return false;
  }

  private handshake(sock: IpcSocket): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      let buf = Buffer.alloc(0);
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 1_500);

      sock.on('error', () => {
        if (this.socket === sock) this.dropSocket();
        finish(false);
      });
      sock.on('close', () => {
        if (this.socket === sock) this.dropSocket();
        finish(false);
      });
      sock.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        const { frames, rest } = decodeDiscordFrames(buf);
        buf = Buffer.from(rest);
        for (const f of frames) {
          if (f.opcode === DISCORD_OPCODE.PING) {
            try {
              sock.write(encodeDiscordFrame(DISCORD_OPCODE.PONG, f.data));
            } catch {
              this.dropSocket();
            }
          } else if (f.opcode === DISCORD_OPCODE.CLOSE) {
            if (this.socket === sock) this.dropSocket();
            finish(false);
          } else if (f.opcode === DISCORD_OPCODE.FRAME) {
            const evt = (f.data as { evt?: string } | null)?.evt;
            if (evt === 'READY') finish(true);
          }
        }
      });

      try {
        sock.write(encodeDiscordFrame(DISCORD_OPCODE.HANDSHAKE, { v: 1, client_id: this.clientId }));
      } catch {
        finish(false);
      }
    });
  }
}
