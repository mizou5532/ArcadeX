import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Gamepad2, Gauge, Lock, RotateCcw, Unlock, Vibrate, X } from 'lucide-react';
import { suspendGamepadNav } from '../gamepad';
import { t } from '@shared/i18n';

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

const FREE_TEST_DURATION_SEC = 15;
const HOLD_EXIT_MS = 1000;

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
        <circle cx={cx} cy={cy} r={pressed ? 10 : 8} fill={pressed ? 'var(--recent)' : 'var(--accent)'} />
      </svg>
      <span className={`text-[11px] font-semibold ${driftWarn ? 'text-accent-ink' : 'text-subtle'}`}>
        {pressed
          ? t('Clic stick actif')
          : driftWarn
            ? t('Léger décalage au repos ({toFixed})', { toFixed: mag.toFixed(2) })
            : mag <= 0.08
              ? t('Centré OK')
              : t('Inclinaison {pct} %', { pct: Math.round(Math.min(1, mag) * 100) })}
      </span>
    </div>
  );
}

type ReactionPhase = 'idle' | 'waiting' | 'go' | 'tooSoon' | 'result';

/**
 * Modale « Test manette & latence » :
 * - Par défaut, la navigation manette reste 100 % ACTIVE (jamais bloqué au salon) tout en affichant
 *   sticks, gâchettes L2/R2, boutons et polling rate en direct ; ○ / Échap ferme immédiatement.
 * - Le « Mode libre boutons » suspend temporairement la navigation (avec maintien L1+R1 1 s + retour
 *   automatique après 15 s) pour tester chaque touche sans déplacer le focus.
 */
export function GamepadTesterModal({ onClose }: { onClose: () => void }) {
  const [pads, setPads] = useState<PadSnapshot[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [pollHz, setPollHz] = useState<number | null>(null);
  const [lastIntervalMs, setLastIntervalMs] = useState<number | null>(null);
  const [vibrateMsg, setVibrateMsg] = useState<string | null>(null);

  // Mode libre (suspend la navigation manette uniquement sur demande explicite, avec sécurité 15 s)
  const [freeTestMode, setFreeTestMode] = useState(false);
  const [freeTestLeftSec, setFreeTestLeftSec] = useState(FREE_TEST_DURATION_SEC);
  const [holdExitPct, setHoldExitPct] = useState(0);

  // Mini-test de réactivité / latence d'entrée
  const [phase, setPhase] = useState<ReactionPhase>('idle');
  const [lastReactionMs, setLastReactionMs] = useState<number | null>(null);
  const [historyMs, setHistoryMs] = useState<number[]>([]);
  const goAtRef = useRef<number>(0);
  const waitTimerRef = useRef<number | null>(null);
  const prevAnyPressedRef = useRef<boolean>(true);
  const phaseRef = useRef<ReactionPhase>('idle');
  phaseRef.current = phase;
  const freeTestRef = useRef<boolean>(false);
  freeTestRef.current = freeTestMode;

  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryActionRef = useRef<HTMLButtonElement>(null);
  const reactionBtnRef = useRef<HTMLButtonElement>(null);

  // Focus automatique dès l'ouverture pour piloter directement à la manette
  useEffect(() => {
    primaryActionRef.current?.focus({ preventScroll: true });
  }, []);

  // Suspend la navigation manette UNIQUEMENT en mode libre ou pendant le compte à rebours du test de latence
  const navSuspended = freeTestMode || phase === 'waiting' || phase === 'go';
  useEffect(() => {
    if (!navSuspended) return;
    suspendGamepadNav(true);
    return () => suspendGamepadNav(false);
  }, [navSuspended]);

  // Compte à rebours de sécurité (15 s) en mode libre : impossible de rester coincé
  useEffect(() => {
    if (!freeTestMode) {
      setHoldExitPct(0);
      setFreeTestLeftSec(FREE_TEST_DURATION_SEC);
      return;
    }
    const id = window.setInterval(() => {
      setFreeTestLeftSec((prev) => {
        if (prev <= 1) {
          setFreeTestMode(false);
          window.setTimeout(() => primaryActionRef.current?.focus({ preventScroll: true }), 0);
          return FREE_TEST_DURATION_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [freeTestMode]);

  const exitFreeTestMode = useCallback(() => {
    setFreeTestMode(false);
    setHoldExitPct(0);
    window.setTimeout(() => primaryActionRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  const handleReactionInput = useCallback((now: number) => {
    if (phaseRef.current === 'waiting') {
      if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
      setPhase('tooSoon');
      window.setTimeout(() => reactionBtnRef.current?.focus({ preventScroll: true }), 0);
      return;
    }
    if (phaseRef.current === 'go') {
      const ms = Math.max(1, Math.round(now - goAtRef.current));
      setLastReactionMs(ms);
      setHistoryMs((prev) => [ms, ...prev].slice(0, 5));
      setPhase('result');
      window.setTimeout(() => reactionBtnRef.current?.focus({ preventScroll: true }), 0);
    }
  }, []);

  const startReactionTest = useCallback(() => {
    if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
    // Ignore le bouton actuellement maintenu (ex. ✕ qui vient de cliquer « Démarrer le test »)
    prevAnyPressedRef.current = true;
    setFreeTestMode(false);
    setPhase('waiting');
    const delay = 1200 + Math.round(Math.random() * 1800);
    waitTimerRef.current = window.setTimeout(() => {
      goAtRef.current = performance.now();
      setPhase('go');
    }, delay);
  }, []);

  // Navigation clavier/manette interne à la modale + Échap / ○
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (freeTestRef.current) {
          exitFreeTestMode();
        } else if (phaseRef.current === 'waiting' || phaseRef.current === 'go') {
          if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
          setPhase('idle');
          window.setTimeout(() => reactionBtnRef.current?.focus({ preventScroll: true }), 0);
        } else {
          onClose();
        }
        return;
      }
      if (e.code === 'Space' && (phaseRef.current === 'waiting' || phaseRef.current === 'go')) {
        e.preventDefault();
        handleReactionInput(performance.now());
        return;
      }
      if (freeTestRef.current || phaseRef.current === 'waiting' || phaseRef.current === 'go') return;

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const container = dialogRef.current;
        if (!container) return;
        const buttons = [...container.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
        if (buttons.length === 0) return;
        e.preventDefault();
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = idx === -1 ? 0 : (idx + dir + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, exitFreeTestMode, handleReactionInput]);

  useEffect(() => {
    return () => {
      if (waitTimerRef.current) window.clearTimeout(waitTimerRef.current);
    };
  }, []);

  // Boucle de lecture 60 FPS des manettes + mesure fréquence de sondage (Hz) + maintien L1+R1 pour quitter le mode libre
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    let raf = 0;
    let lastSig = '';
    let lastChangeAt = 0;
    const changeTimes: number[] = [];
    let holdStart: number | null = null;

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

        // En mode libre, maintenir L1 + R1 pendant 1 seconde réactive la navigation immédiatement
        if (freeTestRef.current) {
          const l1 = active.buttons[4]?.pressed;
          const r1 = active.buttons[5]?.pressed;
          if (l1 && r1) {
            if (holdStart === null) holdStart = now;
            const elapsed = now - holdStart;
            setHoldExitPct(Math.min(100, Math.round((elapsed / HOLD_EXIT_MS) * 100)));
            if (elapsed >= HOLD_EXIT_MS) {
              holdStart = null;
              exitFreeTestMode();
            }
          } else {
            if (holdStart !== null) setHoldExitPct(0);
            holdStart = null;
          }
        } else {
          holdStart = null;
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [selectedIdx, exitFreeTestMode, handleReactionInput]);

  const active = pads[selectedIdx] ?? pads[0] ?? null;
  const labels = active?.isPlayStation ? PS_LABELS : XBOX_LABELS;

  const triggerVibration = async () => {
    if (!active || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      setVibrateMsg(t('Connecte d’abord une manette et appuie sur un bouton.'));
      return;
    }
    const raw = navigator.getGamepads()[active.index] as (Gamepad & {
      vibrationActuator?: {
        playEffect?: (type: string, params: Record<string, number>) => Promise<string>;
      };
    }) | null;
    if (!raw?.vibrationActuator?.playEffect) {
      setVibrateMsg(t('Vibration non supportée par ce pilote / navigateur.'));
      return;
    }
    try {
      await raw.vibrationActuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: 400,
        weakMagnitude: 0.45,
        strongMagnitude: 0.75,
      });
      setVibrateMsg(t('Vibration envoyée (400 ms) ✓'));
    } catch {
      setVibrateMsg(t('Impossible de déclencher la vibration sur cette manette.'));
    }
  };

  const avgReaction = historyMs.length > 0 ? Math.round(historyMs.reduce((s, n) => s + n, 0) / historyMs.length) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Test manette et latence')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg/85 p-6 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !freeTestMode) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col gap-5 overflow-y-auto rounded-[28px] border border-fg/15 bg-surface p-7 shadow-2xl"
      >
        {/* En-tête */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent-ink">
              <Gamepad2 size={24} aria-hidden />
            </span>
            <div>
              <h2 className="m-0 font-display text-2xl font-extrabold">{t('Test manette & latence')}</h2>
              <p className="m-0 text-sm text-subtle">
                {freeTestMode
                  ? t('Mode libre actif : teste toutes les touches librement sans déplacer le focus.')
                  : t('Navigation manette active · Navigue avec ← → et appuie sur ○ / B ou Échap pour fermer.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Fermer le test manette')}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface-2 text-text outline-none hover:bg-fg/15 focus:ring-4 focus:ring-accent"
          >
            <X size={20} />
          </button>
        </div>

        {/* Bandeau d'actions 100 % pilotables à la manette */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            ref={primaryActionRef}
            type="button"
            data-nav-default
            onClick={() => {
              if (freeTestMode) exitFreeTestMode();
              else {
                setFreeTestLeftSec(FREE_TEST_DURATION_SEC);
                setFreeTestMode(true);
              }
            }}
            className={`inline-flex h-12 cursor-pointer items-center gap-2 rounded-full px-5 text-sm font-extrabold outline-none transition-transform focus:ring-4 focus:ring-accent ${
              freeTestMode
                ? 'bg-accent text-on-accent'
                : 'border border-fg/15 bg-surface-2 text-text hover:border-accent/60'
            }`}
          >
            {freeTestMode ? <Unlock size={16} aria-hidden /> : <Lock size={16} aria-hidden />}
            {freeTestMode ? t('Quitter le mode libre ({freeTestLeftSec} s)', { freeTestLeftSec }) : t('Mode libre boutons')}
          </button>

          <button
            ref={reactionBtnRef}
            type="button"
            onClick={startReactionTest}
            className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-on-accent outline-none transition-transform hover:scale-[1.02] focus:ring-4 focus:ring-fg"
          >
            <Gauge size={16} aria-hidden />
            {phase === 'waiting' || phase === 'go' ? t('Relancer latence') : t('Test de latence')}
          </button>

          <button
            type="button"
            onClick={() => void triggerVibration()}
            className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface-2 px-5 text-sm font-bold text-text outline-none hover:border-accent/60 focus:ring-4 focus:ring-accent"
          >
            <Vibrate size={16} aria-hidden />
            {t('Tester vibrations')}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface-2 px-5 text-sm font-bold text-soft outline-none hover:text-text focus:ring-4 focus:ring-accent"
          >
            {t('Fermer (○)')}
          </button>
        </div>

        {/* Bannière de sécurité quand le Mode libre boutons est actif */}
        {freeTestMode && (
          <div
            data-testid="free-test-banner"
            className="flex flex-col gap-2 rounded-2xl border border-accent/50 bg-accent/15 px-5 py-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-text">
              <span>
                {t('Mode libre boutons actif — maintiens')}{' '} <strong>L1 + R1</strong> {' '}{t('(1 s) pour reprendre la navigation')}
              </span>
              <span className="rounded-full bg-bg/70 px-3 py-1 text-xs font-extrabold tabular-nums text-accent-ink">
                {t('Retour auto : {freeTestLeftSec} s', { freeTestLeftSec })}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-bg/60">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-75"
                style={{ width: `${holdExitPct}%` }}
              />
            </div>
          </div>
        )}

        {vibrateMsg && <p className="m-0 text-sm font-semibold text-accent-ink">{vibrateMsg}</p>}

        {/* Bloc test de latence / réactivité (toujours visible en haut pour lecture facile à 3 m) */}
        <div className="flex flex-col gap-3 rounded-2xl border border-fg/10 bg-surface-2/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-subtle">
              {t("Mesure de réactivité / latence d'entrée")}
            </span>
            {historyMs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistoryMs([]);
                  setLastReactionMs(null);
                  setPhase('idle');
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-fg/12 px-3 py-1 text-xs font-semibold text-soft outline-none hover:text-text focus:ring-4 focus:ring-accent"
              >
                <RotateCcw size={12} aria-hidden />
                {t("Effacer l'historique")}
              </button>
            )}
          </div>
          <div
            data-testid="reaction-box"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-5 py-4 text-base font-bold ${
              phase === 'go'
                ? 'border-recent bg-recent/20 text-recent'
                : phase === 'waiting'
                  ? 'border-accent bg-accent/15 text-accent-ink'
                  : phase === 'tooSoon'
                    ? 'border-red-400/40 bg-red-500/15 text-red-400'
                    : 'border-fg/10 bg-bg/60 text-soft'
            }`}
          >
            <span>
              {phase === 'idle' && t('Appuie sur « Test de latence », puis appuie sur n’importe quel bouton dès que ça passe au vert.')}
              {phase === 'waiting' && t('Attends le signal vert…')}
              {phase === 'go' && t('APPUIE MAINTENANT !')}
              {phase === 'tooSoon' && t('Trop tôt ! Relance « Test de latence » pour réessayer.')}
              {phase === 'result' && lastReactionMs !== null && t('Réaction mesurée : {lastReactionMs} ms', { lastReactionMs })}
            </span>
            {avgReaction !== null && (
              <span className="shrink-0 rounded-full bg-fg/10 px-3 py-1 text-xs text-text tabular-nums">
                {t('Moyenne ({length}) : {avgReaction} ms', { length: historyMs.length, avgReaction })}
              </span>
            )}
          </div>
        </div>

        {!active ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-fg/10 bg-surface-2/50 px-6 py-10 text-center">
            <Gamepad2 size={40} className="text-accent-ink" aria-hidden />
            <p className="m-0 text-lg font-bold text-text">{t('Aucune manette détectée pour le moment')}</p>
            <p className="m-0 max-w-lg text-sm text-subtle">
              {t('Allume ta manette PS5 (ou Xbox) en Bluetooth et')}{' '} <strong>{t("appuie sur n'importe quel bouton")}</strong> {' '}{t("pour qu'elle apparaisse ici automatiquement.")}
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
                        className={`cursor-pointer rounded-full px-3 py-1 text-xs font-bold outline-none focus:ring-4 focus:ring-accent ${
                          i === selectedIdx ? 'bg-accent text-on-accent' : 'bg-fg/10 text-soft'
                        }`}
                      >
                        {t('Manette')}{' '} {i + 1}
                      </button>
                    ))}
                  </div>
                )}
                <span className="text-sm font-bold text-text">{active.id}</span>
                {active.mapping === 'standard' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-recent/15 px-2.5 py-0.5 text-xs font-semibold text-recent">
                    <CheckCircle2 size={12} aria-hidden />
                    {t('Mapping standard (')}{active.isPlayStation ? t('PlayStation') : 'Xbox / PC'})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                    <AlertTriangle size={12} aria-hidden />
                    {t('Mapping non standard ({mapping})', { mapping: active.mapping })}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-soft tabular-nums">
                <span>{t('Fréquence :')}{' '} {pollHz ? `~${pollHz} Hz` : t('Bouge un stick')}</span>
                <span>{t('Intervalle :')}{' '} {lastIntervalMs ? `${lastIntervalMs} ms` : '—'}</span>
              </div>
            </div>

            {/* Sticks + Gâchettes */}
            <div className="grid gap-4 md:grid-cols-3">
              <StickVisual
                label={t('Stick gauche')}
                x={active.axes[0] ?? 0}
                y={active.axes[1] ?? 0}
                pressed={Boolean(active.buttons[10]?.pressed)}
              />
              <StickVisual
                label={t('Stick droit')}
                x={active.axes[2] ?? 0}
                y={active.axes[3] ?? 0}
                pressed={Boolean(active.buttons[11]?.pressed)}
              />

              {/* Gâchettes analogiques L2/R2 */}
              <div className="flex flex-col justify-center gap-4 rounded-2xl border border-fg/10 bg-surface-2/60 p-4">
                <span className="text-xs font-bold uppercase tracking-wider text-subtle">{t('Gâchettes analogiques')}</span>
                {[
                  { idx: 6, label: active.isPlayStation ? 'L2' : t('LT') },
                  { idx: 7, label: active.isPlayStation ? 'R2' : t('RT') },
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
                {t('Boutons ({length}) — utilise « Mode libre boutons » pour tester chaque touche sans bouger le focus', { length: active.buttons.length })}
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
      </div>
    </div>
  );
}
