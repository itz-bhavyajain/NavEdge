import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';
import { PrivacyGuard } from './privacy/PrivacyGuard';

// Enforce RAM-only zero-frame-storage policy at module boot
PrivacyGuard.install();

// Register offline-first Service Worker so app shell, WASM & model work offline after first load
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Non-fatal in environments without SW support
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
