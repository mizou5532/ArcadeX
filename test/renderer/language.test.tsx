// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getLanguage, setLanguage, t } from '@shared/i18n';
import { api, createDemoApi } from '../../src/renderer/bridge';
import { LanguageProvider, initLanguage } from '../../src/renderer/i18n';
import Settings from '../../src/renderer/pages/Settings';

afterEach(() => {
  cleanup();
  localStorage.clear();
  setLanguage('fr');
});

function Probe() {
  return <p>{t('Réglages')}</p>;
}

describe('langue de l’interface', () => {
  it('démarre en anglais quand aucune langue n’a été choisie', async () => {
    localStorage.clear();
    await initLanguage(createDemoApi());
    expect(getLanguage()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('démarre dans la langue enregistrée (aperçu web : localStorage)', async () => {
    localStorage.setItem('steammm.language', 'fr');
    setLanguage('en');
    await initLanguage(createDemoApi());
    expect(getLanguage()).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
  });

  it('rend à nouveau tout l’arbre quand la langue change', () => {
    setLanguage('fr');
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>,
    );
    expect(screen.getByText('Réglages')).toBeInTheDocument();
    act(() => setLanguage('en'));
    expect(screen.getByText('Settings')).toBeInTheDocument();
    expect(screen.queryByText('Réglages')).not.toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it('« Language / Langue » dans les Réglages change la langue sans recharger et l’enregistre', async () => {
    const user = userEvent.setup();
    setLanguage('fr');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LanguageProvider>
          <MemoryRouter initialEntries={['/settings']}>
            <Settings />
          </MemoryRouter>
        </LanguageProvider>
      </QueryClientProvider>,
    );
    const group = await screen.findByRole('radiogroup', { name: 'Language / Langue' });
    expect(group).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'English' }));
    expect(getLanguage()).toBe('en');
    expect(await screen.findByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
    expect((await api.getSystemPrefs()).language).toBe('en');
    expect(localStorage.getItem('steammm.language')).toBe('en');
  });
});
