import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { t } from '@shared/i18n';
import { api } from '../bridge';

interface ErrorBoundaryProps {
  /** Change de valeur lors d'une navigation pour réinitialiser la barrière. */
  resetKey?: string;
  onReload?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * m-5 : barrière d'erreur React. Évite qu'une exception de rendu dans une page laisse une fenêtre
 * sans cadre complètement vide, journalise l'incident dans les diagnostics et propose un rechargement.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const stack = (info.componentStack ?? '').trim().slice(0, 600);
    const note = `React render error: ${error.message || String(error)}${stack ? `\n${stack}` : ''}`;
    try {
      void api.captureDiagnosticReport?.({ category: 'other', note }).catch(() => undefined);
    } catch {
      // Ne jamais re-lever depuis la journalisation d'erreur.
    }
  }

  private handleReload = (): void => {
    this.setState({ error: null });
    if (this.props.onReload) {
      this.props.onReload();
    } else if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 py-12 text-center text-text"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
          <AlertTriangle size={24} aria-hidden />
        </div>
        <div className="flex max-w-md flex-col gap-1.5">
          <h1 className="m-0 font-display text-xl font-extrabold text-text">
            {t('L’interface a rencontré une erreur inattendue')}
          </h1>
          {this.state.error.message && (
            <p className="m-0 break-words text-xs text-subtle">{this.state.error.message}</p>
          )}
        </div>
        <button
          type="button"
          onClick={this.handleReload}
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent transition-transform hover:scale-[1.02]"
        >
          <RefreshCw size={15} aria-hidden />
          {t('Recharger l’interface')}
        </button>
      </div>
    );
  }
}
