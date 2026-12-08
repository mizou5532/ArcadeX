// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setLanguage } from '@shared/i18n';
import { StatsLayoutEditor } from '../../src/renderer/components/StatsLayoutEditor';
import { DetailLayoutEditor } from '../../src/renderer/components/DetailLayoutEditor';
import { DetailSection } from '../../src/renderer/components/DetailSection';
import Library from '../../src/renderer/pages/Library';

beforeEach(() => {
  localStorage.setItem('steammm.language', 'en');
  setLanguage('en');
});

afterEach(() => {
  localStorage.clear();
  setLanguage('fr');
  cleanup();
});

function frenchAriaLabels(root: HTMLElement): string[] {
  const forbidden = /^(Monter|Descendre|Replier|Regrouper)\s*:/;
  return [...root.querySelectorAll('[aria-label]')]
    .map((el) => el.getAttribute('aria-label') ?? '')
    .filter((label) => forbidden.test(label));
}

describe('aria-labels traduits en anglais (m-UI-1)', () => {
  it('ne laisse aucun aria-label français dans StatsLayoutEditor, DetailLayoutEditor, DetailSection et Library', async () => {
    const r1 = render(<StatsLayoutEditor onClose={() => undefined} />);
    expect(frenchAriaLabels(r1.container)).toEqual([]);
    expect(r1.container.querySelector('[aria-label^="Move up:"]')).toBeTruthy();
    expect(r1.container.querySelector('[aria-label^="Move down:"]')).toBeTruthy();
    r1.unmount();

    const r2 = render(<DetailLayoutEditor onClose={() => undefined} />);
    expect(frenchAriaLabels(r2.container)).toEqual([]);
    expect(r2.container.querySelector('[aria-label^="Move up:"]')).toBeTruthy();
    expect(r2.container.querySelector('[aria-label^="Move down:"]')).toBeTruthy();
    r2.unmount();

    const r3 = render(
      <DetailSection title="Your friends" collapsedByDefault={false} resetKey="1" card>
        <div>Body</div>
      </DetailSection>,
    );
    expect(frenchAriaLabels(r3.container)).toEqual([]);
    expect(screen.getByRole('button', { name: 'Collapse: Your friends' })).toBeInTheDocument();
    r3.unmount();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r4 = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library']}>
          <Routes>
            <Route path="/library" element={<Library />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: /^Group by:/ })).toBeInTheDocument();
    expect(frenchAriaLabels(r4.container)).toEqual([]);
  });
});
