// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorBoundary } from '../../src/renderer/components/ErrorBoundary';
import { api } from '../../src/renderer/bridge';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('boom-test-render');
  return <div>OK rendu</div>;
}

describe('ErrorBoundary (m-5)', () => {
  it('affiche un écran de repli avec bouton Recharger, journalise dans les diagnostics et se rétablit', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const diagSpy = vi.spyOn(api, 'captureDiagnosticReport').mockResolvedValue({
      id: 'd1',
      fileName: 'd1.md',
      createdAt: new Date().toISOString(),
      category: 'other',
      durationSec: 0,
      sampleCount: 1,
      summaryText: '',
    });
    const onReload = vi.fn();
    let shouldThrow = true;

    const { rerender } = render(
      <ErrorBoundary onReload={onReload}>
        <Boom shouldThrow={shouldThrow} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('L’interface a rencontré une erreur inattendue')).toBeInTheDocument();
    expect(screen.getByText('boom-test-render')).toBeInTheDocument();
    expect(diagSpy).toHaveBeenCalledWith(expect.objectContaining({ category: 'other', note: expect.stringContaining('boom-test-render') }));

    shouldThrow = false;
    rerender(
      <ErrorBoundary onReload={onReload}>
        <Boom shouldThrow={shouldThrow} />
      </ErrorBoundary>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Recharger l’interface' }));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(screen.getByText('OK rendu')).toBeInTheDocument();
    expect(consoleSpy).toHaveBeenCalled();
  });
});
