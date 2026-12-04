import { execFile, spawn } from 'node:child_process';
import path from 'node:path';

/**
 * Envoie une commande `steam://…` à Steam **sans le mettre au premier plan**.
 *
 * Steam n'a pas de mode « sans fenêtre » pour ses commandes : `steam://validate/<id>` affiche sa
 * fenêtre. On lance donc la commande par `steam.exe` (avec `-silent` si Steam est fermé, pour qu'il
 * démarre dans la zone de notification), puis, pendant quelques secondes, on **réduit seulement les
 * fenêtres Steam qui viennent d'apparaître** : une fenêtre Steam déjà ouverte avant reste telle quelle.
 * Tout se fait dans un PowerShell caché ; les valeurs passent par des variables d'environnement
 * (jamais insérées dans le script).
 *
 * Fiabilité : le script confirme le lancement (`STEAMMM_LAUNCHED`) ; si PowerShell tarde (> 4 s) ou
 * échoue, on lance directement `steam.exe` en détaché pour garantir que Steam reçoive toujours l'ordre.
 */
const SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class SteammmWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int cmd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  public static string Title(long h) { var s = new System.Text.StringBuilder(256); GetWindowText(new IntPtr(h), s, 256); return s.ToString(); }
  public static List<long> Visible(HashSet<uint> pids) {
    var r = new List<long>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (pids.Contains(p) && IsWindowVisible(h) && !IsIconic(h) && GetWindowTextLength(h) > 0) r.Add(h.ToInt64());
      return true;
    }, IntPtr.Zero);
    return r;
  }
}
"@
$procs = ($env:STEAMMM_PROCS -split ',') | Where-Object { $_ }
function Get-SteamPids {
  $s = New-Object 'System.Collections.Generic.HashSet[uint32]'
  Get-Process -Name $procs | ForEach-Object { [void]$s.Add([uint32]$_.Id) }
  return ,$s
}
$before = New-Object 'System.Collections.Generic.HashSet[long]'
if ($env:STEAMMM_EXISTING -ne '1') {
  foreach ($h in [SteammmWin]::Visible((Get-SteamPids))) { [void]$before.Add($h) }
}
if ($env:STEAMMM_EXISTING -eq '1') {
  # Rien à lancer : réduire les fenêtres déjà ouvertes.
} elseif ($env:STEAMMM_LAUNCH_EXE) {
  if ($env:STEAMMM_SILENT -eq '1') { $argList = @('-silent', $env:STEAMMM_URL) } else { $argList = @($env:STEAMMM_URL) }
  Start-Process -FilePath $env:STEAMMM_LAUNCH_EXE -ArgumentList $argList
} else {
  Start-Process $env:STEAMMM_URL
}
Write-Output 'STEAMMM_LAUNCHED'
$end = (Get-Date).AddSeconds([int]$env:STEAMMM_SECONDS)
while ((Get-Date) -lt $end) {
  Start-Sleep -Milliseconds 200
  foreach ($h in [SteammmWin]::Visible((Get-SteamPids))) {
    if ($before.Contains($h)) { continue }
    if ($env:STEAMMM_TITLE -and ([SteammmWin]::Title($h) -notmatch $env:STEAMMM_TITLE)) { continue }
    [void][SteammmWin]::ShowWindowAsync([IntPtr]$h, 6)
  }
}
`;

/** Script encodé pour `powershell -EncodedCommand` (UTF-16LE puis base64). */
export const encodedQuietScript = (): string => Buffer.from(SCRIPT, 'utf16le').toString('base64');

export function steamExePath(steamPath: string): string {
  return path.join(steamPath, 'steam.exe');
}

export interface QuietDeps {
  run?: (cmd: string, args: string[], env: Record<string, string>) => Promise<void>;
  spawn?: typeof spawn;
  spawnDirect?: (exe: string, args: string[]) => void;
  launchTimeoutMs?: number;
}

const runHidden = (cmd: string, args: string[], env: Record<string, string>): Promise<void> =>
  new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, env: { ...process.env, ...env }, timeout: 60_000 }, () => resolve());
  });

const spawnDetached = (exe: string, args: string[]): void => {
  const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => undefined);
  child.unref();
};

/** Accepte seulement les commandes Steam attendues (aucun texte libre). */
export function isAllowedSteamUrl(url: string): boolean {
  return /^steam:\/\/(validate|install|rungameid|open\/[a-z]+)\/?\d*$/.test(url);
}

/** Lien de lancement Epic accepté (identifiants encodés, aucun texte libre). */
export function isAllowedEpicUrl(url: string): boolean {
  return /^com\.epicgames\.launcher:\/\/apps\/[\w.%-]+\?action=launch&silent=true$/.test(url);
}

async function runQuiet(env: Record<string, string>, deps: QuietDeps, fallback?: () => void): Promise<void> {
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encodedQuietScript()];
  if (deps.run) {
    void deps.run('powershell.exe', args, env);
    return;
  }
  const spawner = deps.spawn ?? spawn;
  await new Promise<void>((resolve) => {
    let settled = false;
    let launched = false;
    const finish = (useFallback: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (useFallback && !launched && fallback) fallback();
      resolve();
    };
    const timer = setTimeout(() => finish(true), deps.launchTimeoutMs ?? 4_000);
    try {
      const child = spawner('powershell.exe', args, {
        windowsHide: true,
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      let out = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8');
        if (out.includes('STEAMMM_LAUNCHED')) {
          launched = true;
          finish(false);
        }
      });
      child.on('error', () => finish(true));
      child.on('close', () => finish(!launched));
      // Garde-fou : tue le watcher s'il traîne au-delà de 65 s.
      setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* déjà terminé */
        }
      }, 65_000).unref?.();
    } catch {
      finish(true);
    }
  });
}

export interface QuietOptions {
  /** « Jouer » : ne réduire que la fenêtre principale (une fenêtre qui pose une question reste visible). */
  mainWindowOnly?: boolean;
}

/**
 * Lance la commande discrètement. La promesse se résout dès que la commande est effectivement partie ;
 * la surveillance des fenêtres continue en arrière-plan quelques secondes.
 */
export async function openSteamQuietly(url: string, steamPath: string, steamRunning: boolean, deps: QuietDeps = {}, opts: QuietOptions = {}): Promise<void> {
  if (!isAllowedSteamUrl(url)) throw new Error('Commande Steam non autorisée');
  const exe = steamExePath(steamPath);
  const directArgs = steamRunning ? [url] : ['-silent', url];
  await runQuiet(
    {
      STEAMMM_URL: url,
      STEAMMM_LAUNCH_EXE: exe,
      STEAMMM_SILENT: steamRunning ? '0' : '1',
      STEAMMM_PROCS: 'steam,steamwebhelper',
      STEAMMM_SECONDS: steamRunning ? '12' : '40',
      STEAMMM_TITLE: opts.mainWindowOnly ? '^(Steam|Amis|Friends List|Liste d.amis)$' : '',
    },
    deps,
    () => (deps.spawnDirect ?? spawnDetached)(exe, directArgs),
  );
}

/**
 * Mac : envoie la commande à Steam sans le mettre au premier plan (`open -g`). Le PowerShell de
 * Windows n'existe pas sur Mac.
 */
export async function openSteamOnMac(url: string, deps: QuietDeps = {}): Promise<void> {
  if (!isAllowedSteamUrl(url)) throw new Error('Commande Steam non autorisée');
  await (deps.run ?? runHidden)('open', ['-g', url], {});
}

/**
 * Réduit la fenêtre principale de Steam déjà ouverte (ex. après sa boîte de dialogue d'installation,
 * quand le téléchargement a commencé). Les fenêtres qui posent une question restent visibles.
 */
export async function minimizeSteamMainWindow(deps: QuietDeps = {}): Promise<void> {
  await runQuiet(
    {
      STEAMMM_URL: '',
      STEAMMM_LAUNCH_EXE: '',
      STEAMMM_EXISTING: '1',
      STEAMMM_SILENT: '0',
      STEAMMM_PROCS: 'steam,steamwebhelper',
      STEAMMM_SECONDS: '3',
      STEAMMM_TITLE: '^(Steam|Amis|Friends List|Liste d.amis)$',
    },
    deps,
  );
}

/**
 * « Jouer » un jeu Epic sans que le lanceur Epic passe au premier plan : sa fenêtre principale est
 * réduite si elle apparaît (le jeu, lui, s'ouvre normalement).
 */
export async function openEpicQuietly(url: string, epicRunning: boolean, deps: QuietDeps = {}): Promise<void> {
  if (!isAllowedEpicUrl(url)) throw new Error('Commande Epic non autorisée');
  await runQuiet(
    {
      STEAMMM_URL: url,
      STEAMMM_LAUNCH_EXE: '',
      STEAMMM_SILENT: '0',
      STEAMMM_PROCS: 'EpicGamesLauncher,EpicWebHelper',
      STEAMMM_SECONDS: epicRunning ? '15' : '60',
      STEAMMM_TITLE: '^(Epic Games Launcher|Lanceur Epic Games)$',
    },
    deps,
  );
}
