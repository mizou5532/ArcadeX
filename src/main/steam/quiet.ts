import { execFile } from 'node:child_process';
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
function Get-SteamPids {
  $s = New-Object 'System.Collections.Generic.HashSet[uint32]'
  Get-Process steam, steamwebhelper | ForEach-Object { [void]$s.Add([uint32]$_.Id) }
  return ,$s
}
$before = New-Object 'System.Collections.Generic.HashSet[long]'
foreach ($h in [SteammmWin]::Visible((Get-SteamPids))) { [void]$before.Add($h) }
$running = $env:STEAMMM_STEAM_RUNNING -eq '1'
if ($running) { $argList = @($env:STEAMMM_URL) } else { $argList = @('-silent', $env:STEAMMM_URL) }
Start-Process -FilePath $env:STEAMMM_STEAM_EXE -ArgumentList $argList
$seconds = 12
if (-not $running) { $seconds = 40 }
$end = (Get-Date).AddSeconds($seconds)
while ((Get-Date) -lt $end) {
  Start-Sleep -Milliseconds 200
  foreach ($h in [SteammmWin]::Visible((Get-SteamPids))) {
    if (-not $before.Contains($h)) { [void][SteammmWin]::ShowWindowAsync([IntPtr]$h, 6) }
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
}

const runHidden = (cmd: string, args: string[], env: Record<string, string>): Promise<void> =>
  new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, env: { ...process.env, ...env }, timeout: 60_000 }, () => resolve());
  });

/** Accepte seulement les commandes Steam attendues (aucun texte libre). */
export function isAllowedSteamUrl(url: string): boolean {
  return /^steam:\/\/(validate|install|rungameid|open\/[a-z]+)\/?\d*$/.test(url);
}

/**
 * Lance la commande discrètement. La promesse se résout dès que la commande est partie ; la
 * surveillance des fenêtres continue en arrière-plan quelques secondes.
 */
export async function openSteamQuietly(url: string, steamPath: string, steamRunning: boolean, deps: QuietDeps = {}): Promise<void> {
  if (!isAllowedSteamUrl(url)) throw new Error('Commande Steam non autorisée');
  const env = { STEAMMM_URL: url, STEAMMM_STEAM_EXE: steamExePath(steamPath), STEAMMM_STEAM_RUNNING: steamRunning ? '1' : '0' };
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encodedQuietScript()];
  void (deps.run ?? runHidden)('powershell.exe', args, env);
  // Laisse le temps à PowerShell de compiler l'aide et d'envoyer la commande.
  await new Promise((r) => setTimeout(r, deps.run ? 0 : 2500));
}
