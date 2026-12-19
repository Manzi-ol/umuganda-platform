import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { seedIfEmpty } from './db/seed';
import { refreshSessionState } from './lib/auth/session';
import { initLang } from './lib/i18n';
import './styles.css';

initLang();

/**
 * Seed before the first render, not in an effect.
 *
 * The M11 reset clears the demo database and the stored session. Rendering
 * first would paint a signed-in shell for the old officer for a frame and then
 * yank it away. The app module is imported only after the reset, so device
 * state (feed cursor, session snapshot) is read from the cleaned storage too.
 */
seedIfEmpty()
  .catch((err) => console.error('seed failed', err))
  .finally(async () => {
    refreshSessionState();
    const { default: App } = await import('./App');
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
