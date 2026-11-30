import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Gamepad2, Gauge, RotateCcw, Vibrate, X, AlertTriangle } from 'lucide-react';
import { suspendGamepadNav } from '../gamepad';

interface PadSnapshot {
  index: number;
  id: string;
  mapping: string;
  isPlayStation: boolean;
  buttons: { pressed: boolean; value: number }[];
  axes: number[];
  canVibrate: boolean;
}

const PS_LABELS: Record<number, string> = {
  0: '✕',
  1: '○',
  2: '□',
  3: '△',
  4: 'L1',
  5: 'R1',
  6: 'L2',
  7: 'R2',
  8: 'Create',
  9: 'Options',
  10: 'L3',
  11: 'R3',
  12: '↑',
  13: '↓',
  14: '←',
  15: '→',
  16: 'PS',
};

const XBOX_LABELS: Record<number, string> = {
  0: 'A',
  1: 'B',
  2: 'X',
  3: 'Y',
  4: 'LB',
  5: 'RB',
  6: 'LT',
  7: 'RT',
  8: 'View',
  9: 'Menu',
  10: 'LS',
  11: 'RS',
  12: '↑',
  13: '↓',
  14: '←',
  15: '→',
  16: 'Home',
};

export function isPlayStationPad(id: string): boolean {
  return /dualsense|dualshock|054c|playstation|wireless controller|ps[345]/i.test(id);
}

function StickVisual({ label, x, y, pressed }: { label: string; x: number; y: number; pressed: boolean }) {
  const cx = 56 + Math.max(-1, Math.min(1, x)) * 42;
  const cy = 56 + Math.max(-1, Math.min(1, y)) * 42;
  const mag = Math.hypot(x, y);
  const driftWarn = mag > 0.08 && mag < 0.35;
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-fg/10 bg-surface-2/60 p-4">
      <div className="flex w-full items-center justify-between text-xs font-bold text-soft">
        <span>{label}</span>
        <span className="tabular-nums text-subtle">
          {x.toFixed(2)} / {y.toFixed(2)}
        </span>
      </div>
      <svg width="112" height="112" viewBox="0 0 112 112" aria-label={label}>
        <circle cx="56" cy="56" r="46" fill="none" stroke="color-mix(in srgb, var(--fg) 15%, transparent)" strokeWidth="2" />
        <circle cx="56" cy="56" r="8" fill="none" stroke="color-mix(in srgb, var(--fg) 22%, transparent)" strokeDasharray="2 2" strokeWidth="1" />
        <line x1="56" y1="10" x2="56" y2="102" stroke="color-mix(in srgb, var(--fg) 10%, transparent)" strokeWidth="1" />
        <line x1="10" y1="56" x2="102" y2="56" stroke="color-mix(in srgb, var(--fg) 10%, transparent)" strokeWidth="1" />
        <line x1="56" y1="56" x2={cx} y2={cy} stroke="var(--accent)" strokeWidth="2" />
        <circle
          cx={cx}
          cy={cy}
          r={pressed ? 10 : 8}
          fill={pressed ? 'var(--recent)' : 'var(--accent)'}
        />
      </svg>
      <span className={`text-[11px] font-semibold ${driftWarn ? 'text-accent' : 'text-subtle'}`}>
        {pressed
          ? 'Clic stick actif'
          : driftWarn
            ? `Léger décalage au repos (${mag.toFixed(2)})`
            : mag <= 0.08
              ? 'Centré OK'
              : `Inclinaison ${Math.round(Math.min(1, mag) * 100)} %`}
      </span>
    </div>
  );
}

type ReactionPhase = 'idle' | 'waiting' | 'go' | 'tooSoon' | 'result';

/** Modale « Test manette & latence » : vérifie tous les boutons, sticks, gâchettes, vibrations, polling rate et réactivité. */
export function GamepadTesterModal({ onClose }: { onClose: () => void }) {
  const [pads, setPads] = useState<PadSnapshot[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [pollHz, setPollHz] = useState<number | null>(null);
  const [lastIntervalMs, setLastIntervalMs] = useState<number | null>(null);
  const [vibrateMsg, setVibrateMsg] = useState<string | null>(null);

  // Mini-test de réactivité / latence d'entrée
  const [phase, setPhase] = useState<ReactionPhase>('idle');
  const [lastReactionMs, setLastReactionMs] = useState<number | null>(null);
  const [historyMs, setHistoryMs] = useState<number[]>([]);
  const goAtRef = useRef<number>(0);
  const waitTimerRef = useRef<number | null>(null);
  const prevAnyPressedRef = useRef<boolean>(false);
  const phaseRef = useRef<ReactionPhase>('idle');
  phaseRef.current = phase;

  // Suspend la navigation par manette pendant tout le test pour tester tous les boutons librement.
  useEffect(() => {
    suspendGamepadNav(true);
    return () => suspendGamepadNav(false);
  }, []);

  // Touche Échap ferme la modale au clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.code === 'Space' && (phaseRef.current === 'waiting' || phaseRef.current === 'go')) {
        e.preventDefault();
        handleReactionInput(performance.now());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
    };
  }, []);

  const handleReactionInput = (now: number) => {
    if (phaseRef.current === 'waiting') {
      if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
      setPhase('tooSoon');
      return;
    }
    if (phaseRef.current === 'go') {
      const ms = Math.max(1, Math.round(now - goAtRef.current));
      setLastReactionMs(ms);
      setHistoryMs((prev) => [ms, ...prev].slice(0, 5));
      setPhase('result');
    }
  };

  const startReactionTest = () => {
    if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
    setPhase('waiting');
    const delay = 1200 + Math.round(Math.random() * 1800);
    waitTimerRef.current = window.setTimeout(() => {
      goAtRef.current = performance.now();
      setPhase('go');
    }, delay);
  };

  // Boucle de lecture 60 FPS des manettes + mesure fréquence de sondage (Hz) + maintien L1+R1 pour fermer
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    let raf = 0;
    let lastSig = '';
    let lastChangeAt = 0;
    const changeTimes: number[] = [];
    let closeHoldStart: number | null = null;

    const tick = () => {
      const now = performance.now();
      const rawPads = [...navigator.getGamepads()].filter((p): p is Gamepad => Boolean(p && p.connected));
      const snaps: PadSnapshot[] = rawPads.map((p) => ({
        index: p.index,
        id: p.id || `Manette #${p.index + 1}`,
        mapping: p.mapping || 'non-standard',
        isPlayStation: isPlayStationPad(p.id || ''),
        buttons: p.buttons.map((b) => ({ pressed: b.pressed, value: b.value })),
        axes: [...p.axes],
        canVibrate: Boolean((p as Gamepad & { vibrationActuator?: { playEffect?: unknown } }).vibrationActuator?.playEffect),
      }));
      setPads(snaps);

      const active = snaps[selectedIdx] ?? snaps[0];
      if (active) {
        const sig = `${active.buttons.map((b) => (b.pressed ? '1' : '0')).join('')}|${active.axes.map((a) => Math.round(a * 200)).join(',')}`;
        if (sig !== lastSig) {
          if (lastChangeAt > 0) {
            const dt = now - lastChangeAt;
            if (dt > 0 && dt < 250) {
              setLastIntervalMs(Math.round(dt * 10) / 10);
              changeTimes.push(now);
              while (changeTimes.length > 0 && now - changeTimes[0] > 1000) changeTimes.shift();
              if (changeTimes.length >= 3) {
                setPollHz(Math.round(changeTimes.length));
              }
            }
          }
          lastSig = sig;
          lastChangeAt = now;
        }

        const anyPressed = active.buttons.some((b) => b.pressed);
        if (anyPressed && !prevAnyPressedRef.current && (phaseRef.current === 'waiting' || phaseRef.current === 'go')) {
          handleReactionInput(now);
        }
        prevAnyPressedRef.current = anyPressed;

        // Maintenir L1 + R1 pendant 1 seconde permet de fermer le testeur depuis le divan
        const l1 = active.buttons[4]?.pressed;
        const r1 = active.buttons[5]?.pressed;
        if (l1 && r1) {
          if (closeHoldStart === null) closeHoldStart = now;
          else if (now - closeHoldStart >= 1000) {
            onClose();
            return;
          }
        } else {
          closeHoldStart = null;
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [selectedIdx, onClose]);

  const active = pads[selectedIdx] ?? pads[0] ?? null;
  const labels = active?.isPlayStation ? PS_LABELS : XBOX_LABELS;

  const triggerVibration = async () => {
    if (!active || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    const raw = navigator.getGamepads()[active.index] as (Gamepad & {
      vibrationActuator?: {
        playEffect?: (type: string, params: Record<string, number>) => Promise<string>;
      };
    }) | null;
    if (!raw?.vibrationActuator?.playEffect) {
      setVibrateMsg('Vibration non supportée par ce pilote / navigateur.');
      return;
    }
    try {
      await raw.vibrationActuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: 400,
        weakMagnitude: 0.45,
        strongMagnitude: 0.75,
      });
      setVibrateMsg('Vibration envoyée (400 ms) ✓');
    } catch {
      setVibrateMsg('Impossible de déclencher la vibration sur cette manette.');
    }
  };

  const avgReaction = historyMs.length > 0 ? Math.round(historyMs.reduce((s, n) => s + n, 0) / historyMs.length) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Test manette et latence"
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg/85 p-6 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col gap-5 overflow-y-auto rounded-[28px] border border-fg/12 bg-surface p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent">
              <Gamepad2 size={22} aria-hidden />
            </span>
            <div>
              <h2 className="m-0 font-display text-2xl font-extrabold">Test manette & latence</h2>
              <p className="m-0 text-sm text-subtle">
                Navigation manette suspendue pendant le test · Maintiens <strong>L1 + R1</strong> (1 s) ou appuie sur <strong>Échap</strong> pour fermer.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le test manette"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-fg/10 text-text hover:bg-fg/20"
          >
            <X size={18} />
          </button>
        </div>

        {!active ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-fg/10 bg-surface-2/50 px-6 py-12 text-center">
            <Gamepad2 size={40} className="text-accent" aria-hidden />
            <p className="m-0 text-lg font-bold text-text">Aucune manette détectée pour le moment</p>
            <p className="m-0 max-w-lg text-sm text-subtle">
              Allume ta manette PS5 (ou Xbox) en Bluetooth et <strong>appuie sur n&apos;importe quel bouton</strong> pour qu&apos;elle apparaisse ici automatiquement.
            </p>
          </div>
        ) : (
          <>
            {/* Sélecteur & infos manette */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-fg/10 bg-surface-2/60 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5">
                {pads.length > 1 && (
                  <div className="flex gap-1.5">
                    {pads.map((p, i) => (
                      <button
                        key={p.index}
                        type="button"
                        onClick={() => setSelectedIdx(i)}
                        className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold ${
                          i === selectedIdx ? 'bg-accent text-on-accent' : 'bg-fg/10 text-soft'
                        }`}
                      >
                        Manette {i + 1}
                      </button>
                    ))}
                  </div>
                )}
                <span className="text-sm font-bold text-text">{active.id}</span>
                {active.mapping === 'standard' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-recent/15 px-2.5 py-0.5 text-xs font-semibold text-recent">
                    <CheckCircle2 size={12} aria-hidden />
                    Mapping standard ({active.isPlayStation ? 'PlayStation' : 'Xbox / PC'})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-semibold text-accent">
                    <AlertTriangle size={12} aria-hidden />
                    Mapping non standard ({active.mapping})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-soft tabular-nums">
                <span>Fréquence : {pollHz ? `~${pollHz} Hz` : 'Bouge un stick'}</span>
                <span>Intervalle : {lastIntervalMs ? `${lastIntervalMs} ms` : '—'}</span>
                <button
                  type="button"
                  onClick={() => void triggerVibration()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-fg/15 bg-surface px-3 py-1.5 text-xs font-bold text-text hover:border-accent"
                >
                  <Vibrate size={14} aria-hidden />
                  Tester vibrations
                </button>
              </div>
            </div>
            {vibrateMsg && <p className="m-0 text-xs font-semibold text-accent">{vibrateMsg}</p>}

            {/* Sticks + Gâchettes */}
            <div className="grid gap-4 md:grid-cols-3">
              <StickVisual
                label="Stick gauche"
                x={active.axes[0] ?? 0}
                y={active.axes[1] ?? 0}
                pressed={Boolean(active.buttons[10]?.pressed)}
              />
              <StickVisual
                label="Stick droit"
                x={active.axes[2] ?? 0}
                y={active.axes[3] ?? 0}
                pressed={Boolean(active.buttons[11]?.pressed)}
              />

              {/* Gâchettes analogiques L2/R2 */}
              <div className="flex flex-col justify-center gap-4 rounded-2xl border border-fg/10 bg-surface-2/60 p-4">
                <span className="text-xs font-bold uppercase tracking-wider text-subtle">Gâchettes analogiques</span>
                {[
                  { idx: 6, label: active.isPlayStation ? 'L2' : 'LT' },
                  { idx: 7, label: active.isPlayStation ? 'R2' : 'RT' },
                ].map((tr) => {
                  const pct = Math.round((active.buttons[tr.idx]?.value ?? 0) * 100);
                  return (
                    <div key={tr.idx} className="flex flex-col gap-1.5">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-text">{tr.label}</span>
                        <span className="tabular-nums text-subtle">{pct} %</span>
                      </div>
                      <div className="h-3 overflow-hidden rounded-full bg-fg/10">
                        <div className="h-full rounded-full bg-accent transition-[width] duration-75" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Grille de boutons */}
            <div className="flex flex-col gap-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-subtle">
                Boutons ({active.buttons.length}) — appuie pour vérifier chaque touche
              </span>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-9">
                {active.buttons.slice(0, 18).map((btn, i) => (
                  <div
                    key={i}
                    className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-colors ${
                      btn.pressed
                        ? 'border-accent bg-accent text-on-accent shadow-md'
                        : 'border-fg/10 bg-surface-2/50 text-soft'
                    }`}
                  >
                    <span className="text-sm font-extrabold">{labels[i] ?? `B${i}`}</span>
                    <span className="text-[10px] opacity-75 tabular-nums">#{i}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Mini-test de réactivité / latence */}
        <div className="flex flex-col gap-3 rounded-2xl border border-fg/10 bg-surface-2/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Gauge size={18} className="text-accent" aria-hidden />
              <h3 className="m-0 font-display text-lg font-extrabold">Test de latence / réactivité</h3>
            </div>
            <div className="flex items-center gap-2">
              {historyMs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setHistoryMs([]);
                    setLastReactionMs(null);
                    setPhase('idle');
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-fg/12 px-3 py-1 text-xs font-semibold text-soft hover:text-text"
                >
                  <RotateCcw size={12} aria-hidden />
                  Effacer
                </button>
              )}
              <button
                type="button"
                onClick={startReactionTest}
                className="cursor-pointer rounded-full bg-accent px-4 py-1.5 text-xs font-bold text-on-accent"
              >
                {phase === 'waiting' || phase === 'go' ? 'Relancer' : 'Démarrer le test'}
              </button>
            </div>
          </div>

          <div
            data-testid="reaction-box"
            className={`flex items-center justify-between rounded-xl border px-5 py-4 text-sm font-bold ${
              phase === 'go'
                ? 'border-recent bg-recent/20 text-recent'
                : phase === 'waiting'
                  ? 'border-accent bg-accent/15 text-accent'
                  : phase === 'tooSoon'
                    ? 'border-red-400/40 bg-red-500/15 text-red-400'
                    : 'border-fg/10 bg-bg/60 text-soft'
            }`}
          >
            <span>
              {phase === 'idle' && 'Clique sur « Démarrer le test », puis appuie sur un bouton de ta manette (ou Espace) dès que ça passe au vert.'}
              {phase === 'waiting' && 'Attends le signal vert…'}
              {phase === 'go' && 'APPUIE MAINTENANT !'}
              {phase === 'tooSoon' && 'Trop tôt ! Clique sur « Démarrer le test » pour réessayer.'}
              {phase === 'result' && lastReactionMs !== null && `Réaction mesurée : ${lastReactionMs} ms`}
            </span>
            {avgReaction !== null && (
              <span className="shrink-0 rounded-full bg-fg/10 px-3 py-1 text-xs text-text tabular-nums">
                Moyenne ({historyMs.length}) : {avgReaction} ms
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
