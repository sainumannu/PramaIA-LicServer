import React from 'react';
import ReactDOM from 'react-dom/client';
// Carattere Inter servito dall'app stessa: nessuna richiesta a Google Fonts dai PC degli utenti
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import App from './App';
import { ThemeProvider } from './shared/ThemeProvider';
import './i18n/i18n';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>
);

