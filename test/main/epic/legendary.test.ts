import { describe, expect, it, vi } from 'vitest';
import { LegendaryUpdater, parseLegendaryLine, type SpawnFn } from '../../../src/main/epic/legendary';

describe('Legendary (n° 69)', () => {
  it('lit la progression dans la sortie de Legendary', () => {
    expect(parseLegendaryLine('[DLManager] INFO: = Progress: 12.34% (123/1000), Running for 00:00:10, ETA: 00:01:20')).toEqual({ phase: 'downloading', percent: 12.34, etaSec: 80 });
    expect(parseLegendaryLine('[DLManager] INFO:  - Downloaded: 120.50 MiB, Written: 150.00 MiB')).toEqual({ bytesDone: Math.round(120.5 * 1024 * 1024) });
    expect(parseLegendaryLine('[DLManager] INFO:  + Download\t- 12.00 MiB/s (raw) / 20.00 MiB/s (decompressed)')).toEqual({ bytesPerSecond: 12 * 1024 * 1024 });
    expect(parseLegendaryLine('[cli] INFO: Finished installation process in 12.3 seconds.')).toEqual({ phase: 'finishing' });
    expect(parseLegendaryLine('bonjour')).toBeNull();
  });

  function fakeSpawn(lines: Record<string, string[]>, codes: Record<string, number> = {}) {
    const calls: { args: string[]; env: Record<string, string> }[] = [];
    const spawn: SpawnFn = (_exe, args, env, onLine) => {
      calls.push({ args, env });
      const key = args.filter((a) => a !== '-y')[0];
      for (const l of lines[key] ?? []) onLine(l);
      return { done: Promise.resolve(codes[key] ?? 0), kill: vi.fn() };
    };
    return { spawn, calls };
  }

  const CFG = 'C:\\data\\legendary';
  const EGL_DIR = 'C:\\ProgramData\\Epic\\Manifests';
  const GUID = 'C9C73281DC3DFC68F22BFFC2616B743B';
  const ITEM = `${EGL_DIR}\\${GUID}.item`;
  const INSTALLED = `${CFG}\\installed.json`;

  /** Faux disque + faux Legendary qui modifie installed.json comme le vrai (import, uninstall, repair). */
  function world(opts: { installed?: Record<string, unknown>; eglVersion?: string; codes?: Record<string, number>; importPath?: string } = {}) {
    const files = new Map<string, string>();
    files.set(ITEM, JSON.stringify({ AppName: 'Sol', InstallationGuid: GUID, InstallLocation: 'D:\\Epic Games\\Sol', AppVersionString: opts.eglVersion ?? '1.0', MainGameAppName: '' }));
    files.set(`${EGL_DIR}\\autre.txt`, 'x');
    if (opts.installed) files.set(INSTALLED, JSON.stringify(opts.installed));
    const copies: [string, string][] = [];
    const fs = {
      readFile: async (f: string) => {
        const v = files.get(f);
        if (v === undefined) throw new Error('ENOENT');
        return v;
      },
      writeFile: async (f: string, d: string) => void files.set(f, d),
      readdir: async (d: string) => (d === EGL_DIR ? [`${GUID}.item`, 'autre.txt'] : d === `${CFG}\\manifests` ? ['Sol_Windows_1.1.manifest', 'Sol_Windows_1.0.manifest'] : []),
      copyFile: async (a: string, b: string) => void copies.push([a, b]),
    };
    const calls: string[][] = [];
    const installed = () => JSON.parse(files.get(INSTALLED) ?? '{}') as Record<string, Record<string, unknown>>;
    const spawn: SpawnFn = (_exe, args, _env, onLine) => {
      calls.push(args);
      const a = args.filter((x) => x !== '-y');
      const all = installed();
      if (a[0] === 'uninstall') delete all[a[2]];
      if (a[0] === 'import') all[a[2]] = { install_path: opts.importPath ?? a[3], version: '1.1' };
      if (a[0] === 'update' || a[0] === 'repair') onLine('= Progress: 50.00% (5/10), Running for 00:00:05, ETA: 00:00:05');
      files.set(INSTALLED, JSON.stringify(all));
      return { done: Promise.resolve(opts.codes?.[a[0]] ?? 0), kill: vi.fn() };
    };
    const u = new LegendaryUpdater({ exePath: 'C:\\app\\legendary.exe', configDir: CFG, getAccessToken: async () => 'ACC', spawn, exchange: async () => 'EX', exists: async () => true, eglManifestsDir: EGL_DIR, fs });
    return { u, calls, files, copies, installed };
  }

  it("importe le dossier du lanceur Epic, répare en place, puis met le lanceur Epic à jour", async () => {
    const w = world();
    const progress: unknown[] = [];
    await w.u.update('Sol', (p) => progress.push(p));
    expect(w.calls).toEqual([
      ['list-games', '--json'],
      ['-y', 'import', '--skip-dlcs', 'Sol', 'D:\\Epic Games\\Sol'],
      ['-y', 'repair', 'Sol', '--skip-sdl'],
    ]);
    expect(w.installed().Sol.egl_guid).toBe(GUID);
    expect(w.copies).toEqual([[`${CFG}\\manifests\\Sol_Windows_1.1.manifest`, `D:\\Epic Games\\Sol\\.egstore\\${GUID}.manifest`]]);
    expect(JSON.parse(w.files.get(ITEM)!).AppVersionString).toBe('1.1');
    expect(progress).toContainEqual(expect.objectContaining({ phase: 'downloading', percent: 50 }));
    expect(progress.at(-1)).toMatchObject({ phase: 'finishing', percent: 100 });
  });

  it("oublie (sans supprimer les fichiers) une fiche Legendary installée ailleurs — cas de la 2ᵉ copie", async () => {
    const w = world({ installed: { Sol: { install_path: 'C:\\Users\\x\\Games\\Sol', version: '1.1' } } });
    await w.u.update('Sol', () => undefined);
    expect(w.calls[1]).toEqual(['-y', 'uninstall', '--keep-files', 'Sol']);
    expect(w.calls[2]).toEqual(['-y', 'import', '--skip-dlcs', 'Sol', 'D:\\Epic Games\\Sol']);
    expect(w.installed().Sol.install_path).toBe('D:\\Epic Games\\Sol');
  });

  it('fait une simple mise à jour quand Legendary est déjà lié au même dossier et à la même version', async () => {
    const w = world({ installed: { Sol: { install_path: 'd:\\epic games\\sol\\', version: '1.0', egl_guid: GUID } } });
    await w.u.update('Sol', () => undefined);
    expect(w.calls).toEqual([['list-games', '--json'], ['-y', 'update', 'Sol', '--skip-sdl']]);
  });

  it("ne télécharge rien si Legendary ne pointe pas sur le dossier d'Epic", async () => {
    const w = world({ importPath: 'C:\\ailleurs' });
    await expect(w.u.update('Sol', () => undefined)).rejects.toThrow('legendary-path');
    expect(w.calls.some((c) => c.includes('repair') || c.includes('update'))).toBe(false);
  });

  it("refuse un jeu que le lanceur Epic n'a pas installé", async () => {
    const w = world();
    await expect(w.u.update('Inconnu', () => undefined)).rejects.toThrow('epic-not-installed');
    expect(w.calls).toEqual([]);
  });

  it("se connecte avec un code d'échange quand Legendary n'a pas de session", async () => {
    const w = world();
    const calls: string[][] = [];
    const exchange = vi.fn(async () => 'EXCHANGE');
    const u = new LegendaryUpdater({
      exePath: 'x', configDir: CFG, getAccessToken: async () => 'ACC', exchange, exists: async () => false, eglManifestsDir: EGL_DIR,
      fs: { readFile: async () => { throw new Error('x'); }, writeFile: async () => undefined, readdir: async () => [], copyFile: async () => undefined },
      spawn: (_e, args) => { calls.push(args); return { done: Promise.resolve(0), kill: vi.fn() }; },
    });
    void w;
    await expect(u.update('Sol', () => undefined)).rejects.toThrow('epic-not-installed');
    expect(exchange).not.toHaveBeenCalled();
    const u2 = new LegendaryUpdater({ exePath: 'x', configDir: CFG, getAccessToken: async () => 'ACC', exchange, exists: async () => false, eglManifestsDir: EGL_DIR, fs: world().u['deps'].fs, spawn: (_e, args) => { calls.push(args); return { done: Promise.resolve(args[0] === 'import' || args[1] === 'import' ? 1 : 0), kill: vi.fn() }; } });
    await expect(u2.update('Sol', () => undefined)).rejects.toThrow('legendary-import');
    expect(exchange).toHaveBeenCalledWith('ACC');
    expect(calls[0]).toEqual(['auth', '--token', 'EXCHANGE']);
  });

  it('refuse un nom de jeu suspect et signale un échec', async () => {
    const w = world({ codes: { repair: 1 } });
    await expect(w.u.update('a b; rm', () => undefined)).rejects.toThrow('Argument invalide');
    await expect(w.u.update('Sol', () => undefined)).rejects.toThrow('legendary-update');
    expect(JSON.parse(w.files.get(ITEM)!).AppVersionString).toBe('1.0');
    expect(new LegendaryUpdater({ exePath: null, configDir: 'd', getAccessToken: async () => null }).available).toBe(false);
  });
  it('list-games en échec ne fige pas synced : la tentative suivante réessaie (audit m5)', async () => {
    const codes: Record<string, number> = { 'list-games': 1 };
    const w = world({ codes, installed: { Sol: { install_path: 'D:\\Epic Games\\Sol', version: '1.0', egl_guid: GUID } } });
    await w.u.update('Sol', () => undefined);
    codes['list-games'] = 0;
    await w.u.update('Sol', () => undefined);
    expect(w.calls.filter((c) => c[0] === 'list-games')).toHaveLength(2);
  });

  it('annulation suivie d’un succès : l’échec franc suivant n’est pas rapporté « cancelled » (audit m6)', async () => {
    const files = new Map<string, string>();
    files.set(ITEM, JSON.stringify({ AppName: 'Sol', InstallationGuid: GUID, InstallLocation: 'D:\\Epic Games\\Sol', AppVersionString: '1.0', MainGameAppName: '' }));
    files.set(INSTALLED, JSON.stringify({ Sol: { install_path: 'D:\\Epic Games\\Sol', version: '1.0', egl_guid: GUID } }));
    const fs = {
      readFile: async (f: string) => {
        const v = files.get(f);
        if (v === undefined) throw new Error('ENOENT');
        return v;
      },
      writeFile: async (f: string, d: string) => void files.set(f, d),
      readdir: async (d: string) => (d === EGL_DIR ? [`${GUID}.item`] : d === `${CFG}\\manifests` ? ['Sol_Windows_1.0.manifest'] : []),
      copyFile: async () => undefined,
    };
    let mainStarted: (() => void) | null = null;
    let finishMain: ((code: number) => void) | null = null;
    let mainCode: number | null = null;
    const spawn: SpawnFn = (_exe, args, _env, onLine) => {
      const a = args.filter((x) => x !== '-y');
      if (a[0] === 'update' || a[0] === 'repair') {
        onLine('= Progress: 50.00% (5/10), Running for 00:00:05, ETA: 00:00:05');
        if (mainCode !== null) return { done: Promise.resolve(mainCode), kill: vi.fn() };
        const started = new Promise<void>((res) => { mainStarted = res; });
        void started;
        return { done: new Promise<number>((res) => { finishMain = res; mainStarted?.(); }), kill: vi.fn() };
      }
      return { done: Promise.resolve(0), kill: vi.fn() };
    };
    const u = new LegendaryUpdater({ exePath: 'C:\\app\\legendary.exe', configDir: CFG, getAccessToken: async () => 'ACC', spawn, exchange: async () => 'EX', exists: async () => true, eglManifestsDir: EGL_DIR, fs });

    const first = u.update('Sol', () => undefined);
    await vi.waitFor(() => expect(finishMain).not.toBeNull());
    u.cancel('Sol'); // l'utilisateur annule…
    finishMain!(0); // …mais le processus se termine quand même en succès (course kill/fin normale)
    await first;

    mainCode = 1;
    await expect(u.update('Sol', () => undefined)).rejects.toThrow('legendary-update');
  });

  it('déconnexion Epic (#6) : déconnecte Legendary et efface son user.json (jeton de rafraîchissement)', async () => {
    const calls: { args: string[]; env: Record<string, string> }[] = [];
    const unlink = vi.fn(async (_f: string) => undefined);
    const u = new LegendaryUpdater({
      exePath: 'C:\\app\\legendary.exe', configDir: CFG, getAccessToken: async () => 'ACC', unlink,
      spawn: (_e, args, env) => { calls.push({ args, env }); return { done: Promise.resolve(0), kill: vi.fn() }; },
    });
    await u.logout();
    expect(calls).toEqual([{ args: ['auth', '--delete'], env: { LEGENDARY_CONFIG_PATH: CFG } }]);
    expect(unlink).toHaveBeenCalledWith(`${CFG}\\user.json`);
  });

  it("déconnexion Epic (#6) : efface user.json même sans Legendary ou si Legendary échoue", async () => {
    const unlink = vi.fn(async (_f: string) => undefined);
    await new LegendaryUpdater({ exePath: null, configDir: CFG, getAccessToken: async () => null, unlink }).logout();
    expect(unlink).toHaveBeenCalledWith(`${CFG}\\user.json`);
    const unlink2 = vi.fn(async (_f: string) => { throw Object.assign(new Error('absent'), { code: 'ENOENT' }); });
    const u = new LegendaryUpdater({
      exePath: 'x', configDir: CFG, getAccessToken: async () => null, unlink: unlink2,
      spawn: () => ({ done: Promise.reject(new Error('boom')), kill: vi.fn() }),
    });
    await expect(u.logout()).resolves.toBeUndefined();
    expect(unlink2).toHaveBeenCalledWith(`${CFG}\\user.json`);
  });
});
