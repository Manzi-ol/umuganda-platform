import { useEffect, useRef, useState } from 'react';
import { AuthError, loadSession, signIn, signOut, type Officer } from '../lib/auth/session';
import { DEFAULT_SYNC_URL, loadConfig } from '../lib/sync/config';
import { navigate } from '../lib/router';
import { useT } from '../lib/i18n';

/**
 * The idle lock. It covers the app and requires the officer's password when
 * the server is reachable. Offline it offers an explicit "continue" because
 * capture must keep working; the lock is a privacy screen, not a promise that
 * the local device is encrypted.
 */
export function LockScreen({
  officer,
  onUnlocked,
}: {
  officer: Officer;
  onUnlocked: () => void;
}) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLFormElement>(null);

  const config = loadConfig();
  const session = loadSession();
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // The lock is modal: Tab must not reach the covered application.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const card = cardRef.current;
      if (!card) return;
      const items = [
        ...card.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !card.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(
        config.url || DEFAULT_SYNC_URL,
        session?.loginId ?? officer.id,
        password,
        config.deviceId,
      );
      onUnlocked();
    } catch (err) {
      if (err instanceof AuthError && err.status === 0) setOfflineFallback(true);
      setError(err instanceof AuthError ? err.message : t('Could not unlock.'));
    } finally {
      setBusy(false);
    }
  }

  async function switchOfficer() {
    await signOut(config.url || DEFAULT_SYNC_URL);
    navigate('#/login');
  }

  return (
    <div className="lock-backdrop">
      <form
        ref={cardRef}
        className="card block lock-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lock-title"
        onSubmit={unlock}
      >
        <div className="login-brand">
          <img
            className="brand-logo"
            src="/logo-emblem.png"
            alt=""
            width={40}
            height={40}
            aria-hidden="true"
          />
          <div>
            <h1 id="lock-title">{t('Screen locked')}</h1>
            <p className="muted small">
              {t('No activity for a while. Sign in to continue syncing.')}
            </p>
          </div>
        </div>

        <p className="lock-officer">
          <strong>{officer.name}</strong>
          <span className="muted small mono"> {officer.id}</span>
        </p>

        <label className="field">
          <span className="field-label">{t('Password')}</span>
          <input
            ref={inputRef}
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        <button className="btn btn-solid login-submit" type="submit" disabled={busy || !password}>
          {busy ? t('Unlocking…') : t('Unlock')}
        </button>

        {(!online || offlineFallback) && (
          <>
            <p className="muted small">
              {t('Offline: records are still captured as {name}. Syncing needs a sign-in.', {
                name: officer.name,
              })}
            </p>
            <button type="button" className="btn btn-ghost" onClick={onUnlocked}>
              {t('Continue offline')}
            </button>
          </>
        )}

        <button type="button" className="btn btn-plain small" onClick={switchOfficer}>
          {t('Sign in as someone else')}
        </button>
      </form>
    </div>
  );
}
