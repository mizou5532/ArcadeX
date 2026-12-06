/**
 * Connecteurs : tout ce que les lanceurs inscrivent dans le registre Windows, lu en UN seul
 * passage PowerShell par actualisation (désinstallation, Ubisoft, GOG, Rockstar, disques).
 * Le script ne fait que lire ; sa sortie JSON est vérifiée champ par champ.
 */

export interface UninstallEntry {
  /** Nom de la clé (ex. « Uplay Install 5059 », « 1207658930_is1 »). */
  key: string;
  hive: 'HKLM' | 'HKLM32' | 'HKCU';
  displayName?: string;
  publisher?: string;
  installLocation?: string;
  uninstallString?: string;
  displayIcon?: string;
  displayVersion?: string;
}

export interface RegistrySnapshot {
  uninstall: UninstallEntry[];
  /** HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<id> */
  ubisoftInstalls: { id: string; installDir: string }[];
  /** HKLM\SOFTWARE\WOW6432Node\GOG.com\Games\<id> */
  gogGames: { id: string; name?: string; path?: string; exe?: string; launchParam?: string; workingDir?: string }[];
  /** HKLM\SOFTWARE\WOW6432Node\Rockstar Games\<Nom> */
  rockstarGames: { name: string; installFolder: string }[];
  launchers: { ubisoft?: string; gogGalaxy?: string; rockstar?: string };
  /** Disques fixes prêts (« C:\ »). */
  drives: string[];
}

/** Instantané vide (gelé en profondeur : à ne jamais modifier, copier avec `emptySnapshot`). */
export const EMPTY_REGISTRY: RegistrySnapshot = Object.freeze({
  uninstall: Object.freeze([]),
  ubisoftInstalls: Object.freeze([]),
  gogGames: Object.freeze([]),
  rockstarGames: Object.freeze([]),
  launchers: Object.freeze({}),
  drives: Object.freeze([]),
}) as unknown as RegistrySnapshot;

const emptySnapshot = (): RegistrySnapshot => ({ uninstall: [], ubisoftInstalls: [], gogGames: [], rockstarGames: [], launchers: {}, drives: [] });

export const REGISTRY_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false',
  'function Props($p) { Get-ItemProperty -LiteralPath $p }',
  '$hives = @(',
  "  @('HKLM', 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'),",
  "  @('HKLM32', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'),",
  "  @('HKCU', 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'))",
  '$u = @(foreach ($h in $hives) { foreach ($k in (Get-ChildItem -LiteralPath $h[1])) {',
  '  $p = Props $k.PSPath',
  '  if ($p.DisplayName) { [pscustomobject]@{ key = $k.PSChildName; hive = $h[0]; displayName = $p.DisplayName; publisher = $p.Publisher; installLocation = $p.InstallLocation; uninstallString = $p.UninstallString; displayIcon = $p.DisplayIcon; displayVersion = $p.DisplayVersion } }',
  '} })',
  "$ubi = @(foreach ($k in (Get-ChildItem -LiteralPath 'HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs')) { [pscustomobject]@{ id = $k.PSChildName; installDir = (Props $k.PSPath).InstallDir } })",
  "$gog = @(foreach ($k in (Get-ChildItem -LiteralPath 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games')) { $p = Props $k.PSPath; [pscustomobject]@{ id = $k.PSChildName; name = $p.gameName; path = $p.path; exe = $p.exe; launchParam = $p.launchParam; workingDir = $p.workingDir } })",
  "$rs = @(foreach ($k in (Get-ChildItem -LiteralPath 'HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games')) { [pscustomobject]@{ name = $k.PSChildName; installFolder = (Props $k.PSPath).InstallFolder } })",
  '$launchers = [pscustomobject]@{',
  "  ubisoft = (Props 'HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher').InstallDir",
  "  gogGalaxy = (Props 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient\\paths').client",
  "  rockstar = (Props 'HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Launcher').InstallFolder }",
  "$drives = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object { $_.Name })",
  '[pscustomobject]@{ uninstall = $u; ubisoftInstalls = $ubi; gogGames = $gog; rockstarGames = $rs; launchers = $launchers; drives = $drives } | ConvertTo-Json -Depth 4 -Compress',
].join('\n');

type Run = (cmd: string, args: string[]) => Promise<string>;

/** PowerShell replie une liste d'un seul élément en objet : on remet toujours une liste. */
function list(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  return v !== null && v !== undefined ? [v] : [];
}

function str(v: unknown): string | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t : undefined;
}

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

const HIVES = new Set(['HKLM', 'HKLM32', 'HKCU']);

function uninstallEntry(raw: unknown): UninstallEntry | null {
  const o = obj(raw);
  const key = str(o?.key);
  const hive = str(o?.hive);
  if (!o || !key || !hive || !HIVES.has(hive)) return null;
  const e: UninstallEntry = { key, hive: hive as UninstallEntry['hive'] };
  for (const f of ['displayName', 'publisher', 'installLocation', 'uninstallString', 'displayIcon', 'displayVersion'] as const) {
    const v = typeof o[f] === 'string' ? str(o[f]) : undefined;
    if (v) e[f] = v;
  }
  return e;
}

function drive(raw: unknown): string | null {
  const m = typeof raw === 'string' ? /^([A-Za-z]):\\?$/.exec(raw.trim()) : null;
  return m ? `${m[1].toUpperCase()}:\\` : null;
}

/** Sortie JSON du script → instantané vérifié (vide si illisible). */
export function parseRegistryJson(out: string): RegistrySnapshot {
  let data: unknown;
  try {
    data = JSON.parse(out.replace(/^\uFEFF/, '').trim());
  } catch {
    return emptySnapshot();
  }
  const root = obj(data);
  if (!root) return emptySnapshot();
  const snap = emptySnapshot();
  for (const raw of list(root.uninstall)) {
    const e = uninstallEntry(raw);
    if (e) snap.uninstall.push(e);
  }
  for (const raw of list(root.ubisoftInstalls)) {
    const o = obj(raw);
    const id = str(o?.id);
    const installDir = str(o?.installDir);
    if (id && installDir) snap.ubisoftInstalls.push({ id, installDir });
  }
  for (const raw of list(root.gogGames)) {
    const o = obj(raw);
    const id = str(o?.id);
    if (!o || !id) continue;
    const g: RegistrySnapshot['gogGames'][number] = { id };
    for (const f of ['name', 'path', 'exe', 'launchParam', 'workingDir'] as const) {
      const v = typeof o[f] === 'string' ? str(o[f]) : undefined;
      if (v) g[f] = v;
    }
    snap.gogGames.push(g);
  }
  for (const raw of list(root.rockstarGames)) {
    const o = obj(raw);
    const name = str(o?.name);
    const installFolder = str(o?.installFolder);
    if (name && installFolder) snap.rockstarGames.push({ name, installFolder });
  }
  const launchers = obj(root.launchers);
  for (const f of ['ubisoft', 'gogGalaxy', 'rockstar'] as const) {
    const v = typeof launchers?.[f] === 'string' ? str(launchers[f]) : undefined;
    if (v) snap.launchers[f] = v;
  }
  for (const raw of list(root.drives)) {
    const d = drive(raw);
    if (d && !snap.drives.includes(d)) snap.drives.push(d);
  }
  return snap;
}

/** Instantané du registre (Windows seulement ; vide ailleurs ou en cas d'échec). */
export async function readRegistrySnapshot(platform: NodeJS.Platform, run: Run): Promise<RegistrySnapshot> {
  if (platform !== 'win32') return emptySnapshot();
  try {
    const encoded = Buffer.from(REGISTRY_SCRIPT, 'utf16le').toString('base64');
    return parseRegistryJson(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded]));
  } catch (err) {
    console.warn('[connecteurs] lecture du registre impossible :', err instanceof Error ? err.message : err);
    return emptySnapshot();
  }
}

/** « "C:\a b\x.exe",0 » → « C:\a b\x.exe » (icône ou programme inscrit dans le registre). */
export function cleanExePath(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let s = raw.trim();
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1);
    s = end > 0 ? s.slice(1, end) : s.slice(1);
  } else {
    s = s.replace(/,\s*-?\d+$/, '');
  }
  s = s.trim();
  return s ? s : undefined;
}

/** Découpe des arguments séparés par des espaces, les guillemets regroupant (et disparaissant). */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  let has = false;
  for (const ch of s) {
    if (ch === '"') {
      inQuotes = !inQuotes;
      has = true;
    } else if (/\s/.test(ch) && !inQuotes) {
      if (has) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has) out.push(cur);
  return out;
}

/** Ligne de commande du registre → programme + arguments (programme entre guillemets ou finissant par .exe). */
export function splitCommandLine(s: string | undefined): { exe: string; args: string[] } | null {
  const t = s?.trim();
  if (!t) return null;
  if (t.startsWith('"')) {
    const end = t.indexOf('"', 1);
    if (end < 0) return null;
    const exe = t.slice(1, end).trim();
    return exe ? { exe, args: splitArgs(t.slice(end + 1)) } : null;
  }
  const m = /^(.*?\.exe)(?=\s|$)/i.exec(t);
  if (m) return { exe: m[1], args: splitArgs(t.slice(m[1].length)) };
  const [exe, ...args] = splitArgs(t);
  return exe ? { exe, args } : null;
}
