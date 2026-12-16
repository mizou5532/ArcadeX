import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  FolderOpen,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClientMetricsSample,
  DiagnosticCategory,
  DiagnosticRecordingState,
  DiagnosticReportSummary,
} from '@shared/types';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { dateFormat, plural, t } from '@shared/i18n';

const CATEGORIES: { id: DiagnosticCategory; label: string }[] = [
  { id: 'lag', get label() { return t('Lag / saccades'); } },
  { id: 'controller', get label() { return t('Manette / latence'); } },
  { id: 'display_audio', get label() { return t('Image / audio'); } },
  { id: 'launch', get label() { return t('Jeu ne se lance pas'); } },
  { id: 'network', get label() { return t('Réseau / Sunshine'); } },
  { id: 'other', get label() { return t('Autre'); } },
];

// Résolu au rendu, pas à l'import du module : initLanguage() arrive après les imports,
// un libellé figé à l'import resterait dans la langue de démarrage (audit m20).
const categoryLabel = (id: DiagnosticCategory): string => CATEGORIES.find((c) => c.id === id)?.label ?? id;

const dateFmt = () => dateFormat({
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** Modale « Signaler un problème » : enregistrement continu d'incident ou capture instantanée + historique des rapports. */
export function DiagnosticModal({
  onClose,
  recordingState,
  onRecordingStateChange,
  getCurrentSample,
  tvMode = false,
}: {
  onClose: () => void;
  recordingState: DiagnosticRecordingState;
  onRecordingStateChange: (next: DiagnosticRecordingState) => void;
  getCurrentSample?: () => ClientMetricsSample;
  /** Mode télé / manette : masque le champ texte PC et l'Explorateur Windows pour garder le focus plein écran. */
  tvMode?: boolean;
}) {
  const toast = useToast();
  const [category, setCategory] = useState<DiagnosticCategory>(recordingState.category || 'lag');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reports, setReports] = useState<DiagnosticReportSummary[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<DiagnosticReportSummary | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryBtnRef = useRef<HTMLButtonElement>(null);

  const loadReports = useCallback(async () => {
    try {
      setReports(await api.listDiagnosticReports());
    } catch {
      setReports([]);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  // Focus automatique sur le bouton principal à l'ouverture pour pilotage immédiat à la manette
  useEffect(() => {
    primaryBtnRef.current?.focus({ preventScroll: true });
  }, []);

  // Navigation clavier/manette interne à la modale + Échap / ○
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const active = document.activeElement;
        if (active && active.tagName === 'INPUT') return;
        const container = dialogRef.current;
        if (!container) return;
        const buttons = [...container.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
        if (buttons.length === 0) return;
        e.preventDefault();
        const idx = buttons.indexOf(active as HTMLButtonElement);
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = idx === -1 ? 0 : (idx + dir + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const handleStartRecording = async () => {
    setBusy(true);
    try {
      const sample = getCurrentSample?.();
      const next = await api.startDiagnosticRecording(category, sample);
      onRecordingStateChange(next);
      toast(t('Enregistrement du problème démarré — reproduis le souci puis arrête pour sauvegarder.'));
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleStopRecording = async () => {
    setBusy(true);
    try {
      const report = await api.stopDiagnosticRecording(note.trim() || undefined);
      onRecordingStateChange({ recording: false, startedAt: null, category: 'lag', sampleCount: 0 });
      setNote('');
      setLastSaved(report);
      setReports((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
      toast(t('Rapport de diagnostic enregistré'));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleInstantCapture = async () => {
    setBusy(true);
    try {
      const report = await api.captureDiagnosticReport({
        category,
        note: note.trim() || undefined,
        clientSample: getCurrentSample?.(),
      });
      setNote('');
      setLastSaved(report);
      setReports((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
      toast(t('Rapport instantané enregistré'));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (report: DiagnosticReportSummary) => {
    try {
      await navigator.clipboard.writeText(report.summaryText);
      setCopiedId(report.id);
      toast(t('Résumé du rapport copié (prêt à coller pour déboguer)'));
      window.setTimeout(() => setCopiedId((cur) => (cur === report.id ? null : cur)), 2500);
    } catch {
      toast(t('Impossible de copier dans le presse-papiers.'));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      setReports(await api.deleteDiagnosticReport(id));
      toast(t('Rapport supprimé'));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  const handleOpenFolder = () => {
    void api.openDiagnosticsFolder().catch((e) => toast(e instanceof Error ? e.message : String(e)));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Signaler un problème et diagnostics')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg/85 p-6 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-5 overflow-y-auto rounded-[28px] border border-fg/15 bg-surface p-7 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent-ink">
              <AlertTriangle size={24} aria-hidden />
            </span>
            <div>
              <h2 className="m-0 font-display text-2xl font-extrabold">{t('Signaler un problème')}</h2>
              <p className="m-0 text-sm text-subtle">
                {t('Enregistre FPS, latence, résolution, CPU/GPU, manettes et journal Sunshine (sans aucun mot de passe ni clé API).')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Fermer')}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface-2 text-text outline-none hover:bg-fg/15 focus:ring-4 focus:ring-accent"
          >
            <X size={20} />
          </button>
        </div>

        {/* Confirmation d'enregistrement */}
        {lastSaved && (
          <div className="flex items-center gap-3 rounded-2xl border border-recent/40 bg-recent/15 px-4 py-3 text-sm font-semibold text-recent">
            <CheckCircle2 size={18} className="shrink-0" aria-hidden />
            <span>
              {t('Rapport sauvegardé ({fileName} ·', { fileName: lastSaved.fileName })}{' '} {lastSaved.durationSec > 0 ? `${lastSaved.durationSec} s` : t('instantané')}).
              {tvMode && t(' Tu pourras le copier sur le PC dans Réglages › Diagnostic & manette.')}
            </span>
          </div>
        )}

        {/* Catégorie du problème */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-subtle">{t('Type de problème')}</span>
          <div className="flex flex-wrap gap-2.5">
            {CATEGORIES.map((c) => {
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={recordingState.recording}
                  onClick={() => setCategory(c.id)}
                  className={`cursor-pointer rounded-full border font-bold outline-none transition-colors focus:ring-4 focus:ring-accent disabled:opacity-60 ${
                    tvMode ? 'px-5 py-3 text-sm' : 'px-3.5 py-2 text-xs'
                  } ${
                    active
                      ? 'border-accent bg-accent text-on-accent'
                      : 'border-fg/12 bg-surface-2/60 text-soft hover:border-fg/25 hover:text-text'
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Note facultative (mode PC uniquement : pas de clavier sur la télé) */}
        {!tvMode && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="diag-note" className="text-xs font-bold uppercase tracking-wider text-subtle">
              {t('Description rapide (facultatif)')}
            </label>
            <input
              id="diag-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('Ex. : micro-saccades sur la télé quand je lance un jeu…')}
              className="h-11 w-full rounded-xl border border-fg/12 bg-bg px-3.5 text-sm text-text outline-none placeholder:text-muted focus:border-accent"
            />
          </div>
        )}

        {/* Actions principales */}
        <div className="flex flex-wrap items-center gap-3">
          {recordingState.recording ? (
            <button
              ref={primaryBtnRef}
              type="button"
              data-nav-default
              disabled={busy}
              onClick={() => void handleStopRecording()}
              className="inline-flex h-13 cursor-pointer items-center gap-2 rounded-full bg-red-500 px-6 text-base font-extrabold text-on-danger outline-none transition-opacity hover:opacity-90 focus:ring-4 focus:ring-fg disabled:opacity-50"
            >
              <Square size={16} fill="currentColor" aria-hidden />
              {t('Arrêter et sauvegarder le rapport ({sampleCount} relevés)', { sampleCount: recordingState.sampleCount })}
            </button>
          ) : (
            <>
              <button
                ref={primaryBtnRef}
                type="button"
                data-nav-default
                disabled={busy}
                onClick={() => void handleStartRecording()}
                className="inline-flex h-13 cursor-pointer items-center gap-2 rounded-full bg-accent px-6 text-base font-extrabold text-on-accent outline-none transition-transform hover:scale-[1.02] focus:ring-4 focus:ring-fg disabled:opacity-50"
              >
                <Circle size={15} fill="currentColor" aria-hidden />
                {t("Démarrer l'enregistrement")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleInstantCapture()}
                className="inline-flex h-13 cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface-2/80 px-5 text-sm font-bold text-text outline-none hover:border-accent/50 focus:ring-4 focus:ring-accent disabled:opacity-50"
              >
                <Camera size={17} aria-hidden />
                {t('Capture instantanée')}
              </button>
            </>
          )}
          {tvMode && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-13 cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface-2/60 px-5 text-sm font-bold text-soft outline-none hover:text-text focus:ring-4 focus:ring-accent"
            >
              {t('Fermer (○)')}
            </button>
          )}
        </div>

        {/* Astuce Moonlight en jeu */}
        <div className="rounded-2xl border border-fg/10 bg-surface-2/50 px-4 py-3 text-xs leading-relaxed text-soft">
          <strong className="text-text">{t('Astuce pendant un jeu plein écran sur la télé :')}</strong> {' '}{t('appuie sur')}{' '}
          <code className="rounded bg-fg/10 px-1.5 py-0.5 text-text">L1 + R1 + Create + Options</code> {' '}{t('à la manette (ou')}{' '}
          <code className="rounded bg-fg/10 px-1.5 py-0.5 text-text">{t('Ctrl + Alt + Maj + S')}</code> {' '}{t('au clavier) pour afficher les stats réseau et décodage de')}{' '} <strong>Moonlight</strong> {t('par-dessus le jeu.')}
        </div>

        {/* Historique des rapports : résumé TV ou gestion complète PC */}
        {tvMode ? (
          <div className="flex items-center justify-between gap-3 border-t border-fg/10 pt-3 text-sm text-subtle">
            <span>
              <strong className="text-text">{reports.length}</strong> {plural(reports.length, 'rapport sauvegardé sur le PC', 'rapports sauvegardés sur le PC')}
            </span>
            <span>{t('Consultable sur PC dans Réglages › Diagnostic & manette')}</span>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 border-t border-fg/10 pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-subtle">
                {t('Rapports enregistrés ({length})', { length: reports.length })}
              </span>
              <button
                type="button"
                onClick={handleOpenFolder}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-fg/12 px-3 py-1.5 text-xs font-semibold text-soft outline-none hover:text-text focus:ring-4 focus:ring-accent"
              >
                <FolderOpen size={13} aria-hidden />
                {t('Ouvrir le dossier')}
              </button>
            </div>

            {reports.length === 0 ? (
              <p className="m-0 py-3 text-sm text-subtle">{t('Aucun rapport enregistré pour le moment.')}</p>
            ) : (
              <ul className="m-0 flex max-h-[240px] list-none flex-col gap-2 overflow-y-auto p-0 pr-1">
                {reports.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fg/10 bg-surface-2/60 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-text">
                        <span>{categoryLabel(r.category)}</span>
                        <span className="text-xs font-medium text-subtle tabular-nums">
                          {dateFmt().format(new Date(r.createdAt))} · {r.durationSec > 0 ? `${r.durationSec} s` : t('Instantané')}
                        </span>
                      </div>
                      {r.note && <div className="truncate text-xs text-soft">{r.note}</div>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopy(r)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-fg/12 bg-surface px-3 text-xs font-semibold text-text outline-none hover:border-accent focus:ring-4 focus:ring-accent"
                      >
                        {copiedId === r.id ? <Check size={12} className="text-recent" /> : <Copy size={12} />}
                        {copiedId === r.id ? t('Copié') : t('Copier')}
                      </button>
                      <button
                        type="button"
                        aria-label={t('Supprimer ce rapport')}
                        onClick={() => void handleDelete(r.id)}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-fg/12 bg-surface text-subtle outline-none hover:border-red-400/50 hover:text-red-400 focus:ring-4 focus:ring-accent"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
