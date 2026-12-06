import type { Game, GameLaunch } from '@shared/types';
import { joinFor, nativePath, type StoreEnv } from './env';
import { storeGame, type StoreDetector } from './game';
import { cleanExePath, splitCommandLine } from './registry';

/**
 * Connecteur Battle.net : l'agent Blizzard tient la liste des jeux installés dans
 * `ProgramData\Battle.net\Agent\product.db` (Mac : `/Users/Shared/Battle.net`), un fichier protobuf.
 * Lancement : `Battle.net.exe --exec="launch <CODE>"` (Mac : `battlenet://<CODE>`).
 */

export type ProtoField = { field: number; wire: 0; value: bigint } | { field: number; wire: 2; bytes: Buffer };

/** Champs d'un message protobuf (nombres et blocs) ; les champs de taille fixe sont sautés. Lève une erreur si le message est abîmé. */
export function readProtoFields(buf: Buffer): ProtoField[] {
  const fields: ProtoField[] = [];
  let pos = 0;
  const varint = (): bigint => {
    let value = 0n;
    for (let i = 0; i < 10; i++) {
      if (pos >= buf.length) throw new Error('protobuf tronqué');
      const b = buf[pos++];
      value |= BigInt(b & 0x7f) << BigInt(7 * i);
      if (!(b & 0x80)) return value;
    }
    throw new Error('protobuf : nombre trop long');
  };
  const skip = (n: number) => {
    if (pos + n > buf.length) throw new Error('protobuf tronqué');
    pos += n;
  };
  while (pos < buf.length) {
    const key = varint();
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);
    if (field === 0) throw new Error('protobuf : champ 0');
    if (wire === 0) fields.push({ field, wire, value: varint() });
    else if (wire === 2) {
      const len = varint();
      if (len > BigInt(buf.length - pos)) throw new Error('protobuf tronqué');
      fields.push({ field, wire, bytes: buf.subarray(pos, pos + Number(len)) });
      pos += Number(len);
    } else if (wire === 1) skip(8);
    else if (wire === 5) skip(4);
    else throw new Error(`protobuf : type ${wire} inconnu`);
  }
  return fields;
}

export interface BnetInstall {
  uid: string;
  productCode?: string;
  installPath?: string;
  /** État connu de l'agent (absent : inconnu). */
  state?: { installed: boolean; playable: boolean };
}

const text = (f: ProtoField) => (f.wire === 2 ? f.bytes.toString('utf8') : undefined);
const flag = (f: ProtoField) => (f.wire === 0 ? f.value !== 0n : undefined);

function decodeInstall(buf: Buffer): Partial<BnetInstall> {
  const out: Partial<BnetInstall> = {};
  for (const f of readProtoFields(buf)) {
    if (f.field === 1) out.uid = text(f) ?? out.uid;
    else if (f.field === 2) out.productCode = text(f) ?? out.productCode;
    else if (f.field === 3 && f.wire === 2) {
      // settings.install_path
      for (const s of readProtoFields(f.bytes)) if (s.field === 1) out.installPath = text(s) ?? out.installPath;
    } else if (f.field === 4 && f.wire === 2) {
      // cached_product_state.base_product_state.{installed, playable}
      for (const c of readProtoFields(f.bytes)) {
        if (c.field !== 1 || c.wire !== 2) continue;
        const state = { installed: false, playable: false };
        for (const b of readProtoFields(c.bytes)) {
          if (b.field === 1) state.installed = flag(b) ?? state.installed;
          else if (b.field === 2) state.playable = flag(b) ?? state.playable;
        }
        out.state = state;
      }
    }
  }
  return out;
}

/** `product.db` → installations connues de l'agent (`product_installs`, champ 1). Lève une erreur si le fichier est abîmé. */
export function decodeProductDb(buf: Buffer): BnetInstall[] {
  const installs: BnetInstall[] = [];
  for (const f of readProtoFields(buf)) {
    if (f.field !== 1 || f.wire !== 2) continue;
    const i = decodeInstall(f.bytes);
    if (i.uid) installs.push(i as BnetInstall);
  }
  return installs;
}

/** Jeux Blizzard (et Activision) connus : identifiant de l'agent → titre et code de lancement. */
export const BATTLENET_GAMES: Readonly<Record<string, { title: string; code: string }>> = {
  prometheus: { title: 'Overwatch 2', code: 'Pro' },
  fenris: { title: 'Diablo IV', code: 'Fen' },
  diablo3: { title: 'Diablo III', code: 'D3' },
  osi: { title: 'Diablo II: Resurrected', code: 'OSI' },
  anbs: { title: 'Diablo Immortal', code: 'ANBS' },
  wow: { title: 'World of Warcraft', code: 'WoW' },
  wow_classic: { title: 'World of Warcraft Classic', code: 'WoW_wow_classic' },
  hs_beta: { title: 'Hearthstone', code: 'WTCG' },
  heroes: { title: 'Heroes of the Storm', code: 'Hero' },
  s1: { title: 'StarCraft: Remastered', code: 'S1' },
  s2: { title: 'StarCraft II', code: 'S2' },
  w3: { title: 'Warcraft III: Reforged', code: 'W3' },
  rtro: { title: 'Blizzard Arcade Collection', code: 'RTRO' },
  viper: { title: 'Call of Duty: Black Ops 4', code: 'VIPR' },
  odin: { title: 'Call of Duty: Modern Warfare', code: 'ODIN' },
  lazarus: { title: 'Call of Duty: Modern Warfare 2 Campaign Remastered', code: 'LAZR' },
  zeus: { title: 'Call of Duty: Black Ops Cold War', code: 'ZEUS' },
  cb4: { title: 'Crash Bandicoot 4: It’s About Time', code: 'CB4' },
};

const known = (uid: string) => (Object.hasOwn(BATTLENET_GAMES, uid) ? BATTLENET_GAMES[uid] : undefined);

/** Code de lancement : celui de la table, sinon le code produit de l'agent. */
export function battleNetLaunchCode(i: Pick<BnetInstall, 'uid' | 'productCode'>): string {
  return known(i.uid)?.code ?? i.productCode ?? i.uid;
}

/** L'agent, l'appli Battle.net elle-même : pas des jeux. */
const IGNORED = new Set(['agent', 'bna', 'battle.net']);
const SAFE_CODE = /^[A-Za-z0-9_]{1,40}$/;

const lastFolder = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || undefined;

/** Battle.net.exe : icône de son entrée de désinstallation. */
async function launcherExe(env: StoreEnv): Promise<string | undefined> {
  const entry = (await env.registry()).uninstall.find((e) => e.key.toLowerCase() === 'battle.net' || e.displayName === 'Battle.net');
  return cleanExePath(entry?.displayIcon);
}

/** Désinstalleur Blizzard du jeu : l'entrée dont la commande porte `--uid=<uid>`. */
async function uninstallCommand(env: StoreEnv, uid: string): Promise<GameLaunch['uninstall']> {
  const wanted = `--uid=${uid}`.toLowerCase();
  for (const e of (await env.registry()).uninstall) {
    const cmd = splitCommandLine(e.uninstallString);
    if (cmd?.args.some((a) => a.toLowerCase() === wanted)) return cmd;
  }
  return undefined;
}

export const detectBattleNet: StoreDetector = async (env) => {
  if (env.platform !== 'win32' && env.platform !== 'darwin') return { games: [], detected: false };
  const root = env.platform === 'win32' ? joinFor(env, env.programData, 'Battle.net') : '/Users/Shared/Battle.net';
  const db = await env.readBytes(joinFor(env, root, 'Agent', 'product.db'));
  if (!db) return { games: [], detected: false };
  const installs = decodeProductDb(db);
  const exe = env.platform === 'win32' ? await launcherExe(env) : undefined;

  const games: Game[] = [];
  for (const i of installs) {
    if (IGNORED.has(i.uid.toLowerCase()) || IGNORED.has((i.productCode ?? '').toLowerCase())) continue;
    const installPath = i.installPath ? nativePath(env, i.installPath) : undefined;
    const title = known(i.uid)?.title ?? (installPath && lastFolder(installPath)) ?? i.productCode ?? i.uid;
    const code = battleNetLaunchCode(i);
    const launch: GameLaunch = {};
    if (SAFE_CODE.test(code)) {
      if (env.platform === 'darwin') {
        launch.play = { url: `battlenet://${code}` };
        launch.install = launch.play;
      } else if (exe) {
        launch.play = { exe, args: [`--exec=launch ${code}`] };
        launch.install = { exe, args: [`--game=${code}`] };
      }
    }
    if (env.platform === 'win32') {
      const uninstall = await uninstallCommand(env, i.uid);
      if (uninstall) launch.uninstall = uninstall;
    }
    const stateOk = i.state ? i.state.installed || i.state.playable : true;
    const installed = stateOk && !!installPath && (await env.exists(installPath));
    games.push(storeGame('battlenet', i.uid, title, { installed, ...(installPath ? { installPath } : {}), launch }));
  }
  return { games, detected: true };
};
