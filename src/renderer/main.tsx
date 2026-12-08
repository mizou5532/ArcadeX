import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { applyAppearance, loadAppearance } from './appearance';
import { initLanguage } from './i18n';
import './styles.css';

// Thème appliqué avant le premier rendu : pas d'éclair de l'ancien thème au démarrage.
applyAppearance(loadAppearance());

// Langue lue avant le premier rendu : pas d'éclair d'une autre langue au démarrage.
void initLanguage().then(() =>
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  ),
);
