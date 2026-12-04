import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { encodedQuietScript, isAllowedSteamUrl, openSteamQuietly } from '../../../src/main/steam/quiet';

function makeFakeChild(behavior?: (child: EventEmitter & { stdout: EventEmitter; kill: ReturnType<typeof vi.fn>; unref: ReturnType<typeof vi.fn> }) => void) {
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    kill: vi.fn(),
    unref: vi.fn(),
  });
  if (behavior) queueMicrotask(() => behavior(child));
  return child;
}

describe('openSteamQuietly', () => {
  it('inclut le marqueur STEAMMM_LAUNCHED dans le script PowerShell encodé', () => {
    const decoded = Buffer.from(encodedQuietScript(), 'base64').toString('utf16le');
    expect(decoded).toContain("Write-Output 'STEAMMM_LAUNCHED'");
    expect(decoded).toContain('Start-Process');
  });

  it('rejette les URL non autorisées', async () => {
    expect(isAllowedSteamUrl('steam://validate/960090')).toBe(true);
    expect(isAllowedSteamUrl('steam://install/960090')).toBe(true);
    expect(isAllowedSteamUrl('steam://rungameid/960090')).toBe(true);
    expect(isAllowedSteamUrl('https://evil.example')).toBe(false);
    await expect(openSteamQuietly('https://evil.example', 'C:\\Steam', true)).rejects.toThrow('Commande Steam non autorisée');
    await expect(openSteamQuietly('steam://validate/abc', 'C:\\Steam', true)).rejects.toThrow('Commande Steam non autorisée');
  });

  it('se termine dès que PowerShell confirme STEAMMM_LAUNCHED sans recourir au lancement direct', async () => {
    const spawnDirect = vi.fn();
    await openSteamQuietly('steam://validate/960090', 'C:\\Steam', true, {
      spawn: (() =>
        makeFakeChild((c) => {
          c.stdout.emit('data', Buffer.from('STEAMMM_LAUNCHED\r\n'));
          c.emit('close', 0);
        })) as unknown as typeof import('node:child_process').spawn,
      spawnDirect,
    });
    expect(spawnDirect).not.toHaveBeenCalled();
  });

  it('bascule automatiquement sur spawnDirect si PowerShell se ferme sans confirmer', async () => {
    const spawnDirect = vi.fn();
    await openSteamQuietly('steam://validate/960090', 'C:\\Steam', true, {
      spawn: (() =>
        makeFakeChild((c) => {
          c.emit('close', 1);
        })) as unknown as typeof import('node:child_process').spawn,
      spawnDirect,
    });
    expect(spawnDirect).toHaveBeenCalledWith(expect.stringMatching(/steam\.exe$/i), ['steam://validate/960090']);
  });

  it('bascule automatiquement sur spawnDirect avec -silent si Steam est fermé et PowerShell échoue', async () => {
    const spawnDirect = vi.fn();
    await openSteamQuietly('steam://validate/2767030', 'C:\\Steam', false, {
      spawn: (() =>
        makeFakeChild((c) => {
          c.emit('error', new Error('ENOENT'));
        })) as unknown as typeof import('node:child_process').spawn,
      spawnDirect,
    });
    expect(spawnDirect).toHaveBeenCalledWith(expect.stringMatching(/steam\.exe$/i), ['-silent', 'steam://validate/2767030']);
  });

  it('bascule automatiquement sur spawnDirect si PowerShell dépasse le délai d’attente', async () => {
    const spawnDirect = vi.fn();
    await openSteamQuietly('steam://validate/960090', 'C:\\Steam', true, {
      spawn: (() => makeFakeChild()) as unknown as typeof import('node:child_process').spawn,
      spawnDirect,
      launchTimeoutMs: 25,
    });
    expect(spawnDirect).toHaveBeenCalledWith(expect.stringMatching(/steam\.exe$/i), ['steam://validate/960090']);
  });
});
