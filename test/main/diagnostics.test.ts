import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DiagnosticsService,
  isSunshineSessionActiveFromLog,
  sanitizeLogLine,
} from '../../src/main/diagnostics';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-diag-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('DiagnosticsService — télémétrie & rapports d’incident', () => {
  it('nettoie les secrets et IP publiques dans les journaux', () => {
    expect(sanitizeLogLine('api_key=ABCDEF0123456789ABCDEF0123456789 ip=192.168.1.42 local=127.0.0.1')).toBe(
      'api_key=[MASQUÉ] ip=[IP] local=127.0.0.1',
    );
    expect(sanitizeLogLine('token: supersecret password=monpass')).toBe('token=[MASQUÉ] password=[MASQUÉ]');
  });

  it('détecte correctement l’état de session Sunshine depuis sunshine.log', () => {
    expect(isSunshineSessionActiveFromLog(['Info: Starting streaming', 'Info: CLIENT CONNECTED'])).toBe(true);
    expect(
      isSunshineSessionActiveFromLog(['Info: CLIENT CONNECTED', 'Info: CLIENT DISCONNECTED']),
    ).toBe(false);
  });

  it('collecte la télémétrie complète (affichage, CPU/RAM/GPU, Sunshine, jeu actif)', async () => {
    const svc = new DiagnosticsService({
      userDataDir: dir,
      appVersion: '0.3.56',
      platform: 'win32',
      getDisplayInfo: () => ({ width: 3840, height: 2160, scaleFactor: 1.5, refreshRateHz: 60, fullScreen: true }),
      getActiveGameTitle: async () => 'Hollow Knight',
      probeGpu: async () => ({
        name: 'NVIDIA GeForce RTX 4070',
        utilizationPercent: 42,
        temperatureC: 61,
        vramUsedMb: 4120,
        vramTotalMb: 12288,
      }),
      probeSunshine: async () => ({ running: true, latencyMs: 0.7 }),
      readSunshineLogTail: async () => ['[Info] CLIENT CONNECTED from 192.168.1.50'],
      detectNetworkType: () => 'ethernet',
    });

    const snap = await svc.getTelemetry();
    expect(snap.display).toEqual({ width: 3840, height: 2160, scaleFactor: 1.5, refreshRateHz: 60, fullScreen: true });
    expect(snap.system.gpu?.name).toBe('NVIDIA GeForce RTX 4070');
    expect(snap.system.gpu?.temperatureC).toBe(61);
    expect(snap.streaming.sunshineRunning).toBe(true);
    expect(snap.streaming.sunshineSessionActive).toBe(true);
    expect(snap.streaming.localLatencyMs).toBe(0.7);
    expect(snap.streaming.networkType).toBe('ethernet');
    expect(snap.activeGameTitle).toBe('Hollow Knight');
    svc.dispose();
  });

  it('enregistre un incident continu (.json + .md), liste et supprime en toute sécurité', async () => {
    let t = Date.parse('2026-11-29T20:00:00Z');
    const svc = new DiagnosticsService({
      userDataDir: dir,
      appVersion: '0.3.56',
      now: () => new Date(t),
      getDisplayInfo: () => ({ width: 1920, height: 1080, scaleFactor: 1, refreshRateHz: 60, fullScreen: true }),
      probeGpu: async () => ({
        name: 'RTX 4070',
        utilizationPercent: 55,
        temperatureC: 64,
        vramUsedMb: 3500,
        vramTotalMb: 12288,
      }),
      probeSunshine: async () => ({ running: true, latencyMs: 1.2 }),
      readSunshineLogTail: async () => ['CLIENT CONNECTED'],
      detectNetworkType: () => 'ethernet',
    });

    const started = await svc.startRecording('lag', {
      ts: new Date(t).toISOString(),
      fps: 60,
      frameTimeMs: 16.6,
      worstFrameTimeMs: 22.4,
      route: '/salon',
      gamepads: [{ id: 'DualSense Wireless Controller', mapping: 'standard', buttons: 17, axes: 4, maxDrift: 0.01 }],
    });
    expect(started.recording).toBe(true);
    expect(started.category).toBe('lag');

    t += 5_000;
    svc.pushClientSample({
      ts: new Date(t).toISOString(),
      fps: 42,
      frameTimeMs: 23.8,
      worstFrameTimeMs: 48.1,
      route: '/salon',
      gamepads: [{ id: 'DualSense Wireless Controller', mapping: 'standard', buttons: 17, axes: 4, maxDrift: 0.02 }],
    });

    t += 5_000;
    const report = await svc.stopRecording('Micro-saccades sur la télé');
    expect(report.category).toBe('lag');
    expect(report.durationSec).toBe(10);
    expect(report.note).toBe('Micro-saccades sur la télé');
    expect(report.summaryText).toContain('1920×1080');
    expect(report.summaryText).toContain('FPS');
    expect(report.summaryText).toContain('DualSense Wireless Controller');
    expect(report.summaryText).toContain('RTX 4070');

    const files = await readdir(path.join(dir, 'diagnostics'));
    expect(files.some((f) => f === `${report.id}.json`)).toBe(true);
    expect(files.some((f) => f === `${report.id}.md`)).toBe(true);

    const listed = await svc.listReports();
    expect(listed.map((r) => r.id)).toEqual([report.id]);

    await expect(svc.deleteReport('../evil')).rejects.toThrow();
    const afterDelete = await svc.deleteReport(report.id);
    expect(afterDelete).toEqual([]);
    svc.dispose();
  });
});
