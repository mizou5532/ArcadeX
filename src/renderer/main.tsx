import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyAppearance, loadAppearance } from './appearance';
import './styles.css';

// Thème appliqué avant le premier rendu : pas d'éclair de l'ancien thème au démarrage.
applyAppearance(loadAppearance());

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
