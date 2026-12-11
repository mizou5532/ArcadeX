import { useEffect, useRef, useState } from 'react';
import { Activity, Cpu, Monitor, Radio, Wifi, Cable } from 'lucide-react';
import type { ClientGamepadSample, ClientMetricsSample, DiagnosticRecordingState, TelemetrySnapshot } from '@shared/types';
import { locale, t } from '@shared/i18n';

export interface FpsStats {
  fps: number | null;
  frameTimeMs: number | null;
  worstFrameTimeMs: number | null;
}

/** Mesure les FPS réels et le frametime (moyen + pire pic) via requestAnimationFrame. */
export function useFpsMonitor(active: boolean): FpsStats {
  const [stats, setStats] = useState<FpsStats>({ fps: null, frameTimeMs: null, worstFrameTimeMs: null });
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (!active || typeof requestAnimationFrame !== 'function') {
      setStats({ fps: null, frameTimeMs: null, worstFrameTimeMs: null });
      return;
    }
    let last = performance.now();
    let windowStart = last;
    let frames = 0;
    let worst = 0;

    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (dt > 0 && dt < 2000) {
        frames++;
        if (dt > worst) worst = dt;
      }
      const elapsed = now - windowStart;
      if (elapsed >= 500) {
        const fps = frames > 0 ? Math.round((frames * 1000) / elapsed) : 0;
        const avgFt = frames > 0 ? Math.round((elapsed / frames) * 10) / 10 : null;
        setStats({
          fps,
          frameTimeMs: avgFt,
          worstFrameTimeMs: worst > 0 ? Math.round(worst * 10) / 10 : avgFt,
        });
        windowStart = now;
        frames = 0;
        worst = 0;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, [active]);

  return stats;
}

/** Capture un relevé client léger (FPS, frametime, manettes connectées) pour les rapports de diagnostic. */
export function collectClientMetricsSample(route: string, fpsStats: FpsStats): ClientMetricsSample {
  const gamepads: ClientGamepadSample[] = [];
  if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
    for (const pad of navigator.getGamepads()) {
      if (!pad || !pad.connected) continue;
      let maxDrift = 0;
      for (const axis of pad.axes) {
        const mag = Math.abs(axis);
        if (mag > maxDrift) maxDrift = mag;
      }
      gamepads.push({
        id: pad.id || 'Manette inconnue',
        mapping: pad.mapping || 'non-standard',
        buttons: pad.buttons.length,
        axes: pad.axes.length,
        maxDrift: Math.round(maxDrift * 1000) / 1000,
      });
    }
  }
  return {
    ts: new Date().toISOString(),
    fps: fpsStats.fps,
    frameTimeMs: fpsStats.frameTimeMs,
    worstFrameTimeMs: fpsStats.worstFrameTimeMs,
    route,
    gamepads,
  };
}

function formatDuration(startedAt: string | null): string {
  if (!startedAt) return '00:00';
  const sec = Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/** HUD léger semi-transparent lisible à 3 mètres sur la télé (FPS, résolution, latence, CPU/GPU, Sunshine). */
export function SalonHud({
  telemetry,
  fps,
  recording,
}: {
  telemetry: TelemetrySnapshot | null;
  fps: FpsStats;
  recording: DiagnosticRecordingState | null;
}) {
  const fpsVal = fps.fps;
  const fpsTone =
    fpsVal === null ? 'text-text' : fpsVal >= 55 ? 'text-recent' : fpsVal >= 30 ? 'text-accent-ink' : 'text-red-400';

  const resLabel = telemetry
    ? `${telemetry.display.width}×${telemetry.display.height}${telemetry.display.refreshRateHz ? ` · ${telemetry.display.refreshRateHz} Hz` : ''}`
    : '—';

  const latLabel =
    telemetry?.streaming.localLatencyMs != null
      ? `${telemetry.streaming.localLatencyMs.toLocaleString(locale(), { maximumFractionDigits: 1 })} ms`
      : fps.frameTimeMs != null
        ? `${fps.frameTimeMs.toLocaleString(locale(), { maximumFractionDigits: 1 })} ms`
        : '—';

  const sunshineLabel = telemetry
    ? telemetry.streaming.sunshineSessionActive
      ? t('Stream actif')
      : telemetry.streaming.sunshineRunning
        ? t('Sunshine prêt')
        : telemetry.streaming.sunshineInstalled
          ? t('Sunshine arrêté')
          : t('Sunshine absent')
    : '—';

  return (
    <aside
      aria-label={t('Statistiques en direct')}
      data-testid="salon-hud"
      className="pointer-events-none fixed right-8 top-24 z-30 flex flex-wrap items-center gap-3 rounded-2xl border border-fg/15 bg-bg/85 px-4 py-2.5 text-xs font-semibold text-text shadow-2xl backdrop-blur-md tabular-nums"
    >
      {recording?.recording && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-2.5 py-1 text-red-400">
          <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" aria-hidden />
          {t('REC {startedAt}', { startedAt: formatDuration(recording.startedAt) })}
        </span>
      )}

      <div className="flex items-center gap-1.5">
        <Activity size={14} className={fpsTone} aria-hidden />
        <span className={`font-display text-sm font-extrabold ${fpsTone}`}>
          {fpsVal !== null ? `${fpsVal} FPS` : '— FPS'}
        </span>
        {fps.frameTimeMs !== null && (
          <span className="text-subtle">({fps.frameTimeMs.toFixed(1)} ms)</span>
        )}
      </div>

      <span className="h-4 w-px bg-fg/15" aria-hidden />

      <div className="flex items-center gap-1.5 text-soft">
        <Monitor size={13} className="text-accent-ink" aria-hidden />
        <span>{resLabel}</span>
      </div>

      <span className="h-4 w-px bg-fg/15" aria-hidden />

      <div className="flex items-center gap-1.5 text-soft" title={t('Latence locale / frametime')}>
        <Radio size={13} className="text-accent-ink" aria-hidden />
        <span>{t('Latence {latLabel}', { latLabel })}</span>
      </div>

      {telemetry && (
        <>
          <span className="h-4 w-px bg-fg/15" aria-hidden />
          <div className="flex items-center gap-2 text-soft">
            <Cpu size={13} className="text-accent-ink" aria-hidden />
            <span>CPU {telemetry.system.cpuPercent != null ? `${telemetry.system.cpuPercent} %` : '—'}</span>
            <span>RAM {telemetry.system.ramPercent} %</span>
            {telemetry.system.gpu && (
              <span>
                GPU {telemetry.system.gpu.utilizationPercent != null ? `${telemetry.system.gpu.utilizationPercent} %` : '—'}
                {telemetry.system.gpu.temperatureC != null ? ` · ${telemetry.system.gpu.temperatureC} °C` : ''}
              </span>
            )}
          </div>

          <span className="h-4 w-px bg-fg/15" aria-hidden />

          <div className="flex items-center gap-1.5">
            {telemetry.streaming.networkType === 'wifi' ? (
              <Wifi size={13} className="text-accent-ink" aria-hidden />
            ) : (
              <Cable size={13} className="text-recent" aria-hidden />
            )}
            <span className={telemetry.streaming.sunshineRunning ? 'text-recent' : 'text-subtle'}>
              {sunshineLabel}
            </span>
          </div>
        </>
      )}
    </aside>
  );
}
