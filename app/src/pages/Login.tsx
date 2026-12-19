import { useEffect, useState } from 'react';
import { navigate } from '../lib/router';
import { DEFAULT_SYNC_URL, loadConfig, saveConfig } from '../lib/sync/config';
import {
  AuthError,
  getSetupStatus,
  loadSession,
  setupSuperAdmin,
  signIn,
} from '../lib/auth/session';
import { useT } from '../lib/i18n';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { Icon } from '../components/Icon';

/**
 * Sign-in, or the one-time first-run setup.
 *
 * A fresh server has no officers at all. Instead of shipping a demo account
 * with a published password, the first visit offers to create the single
 * super administrator. The server closes that door permanently afterwards.
 */
export function Login() {
  const t = useT();
  const previous = loadSession();
  const [url, setUrl] = useState(() => loadConfig().url || DEFAULT_SYNC_URL);
  const [mode, setMode] = useState<'checking' | 'setup' | 'signin'>('checking');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [checkNonce, setCheckNonce] = useState(0);

  const [loginId, setLoginId] = useState(previous?.officer.id ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState('');
  const [setupToken, setSetupToken] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServer, setShowServer] = useState(!loadConfig().url);

  const setup = mode === 'setup';

  useEffect(() => {
    let alive = true;
    setMode('checking');
    setStatusError(null);
    getSetupStatus(loadConfig().url)
      .then((needsSetup) => {
        if (alive) setMode(needsSetup ? 'setup' : 'signin');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setStatusError(err instanceof AuthError ? err.message : t('The server did not answer.'));
        setMode('signin');
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkNonce]);

  /** Save the address the officer typed, then re-check it. */
  function checkAddress() {
    const config = saveConfig({ url });
    setUrl(config.url);
    setCheckNonce((value) => value + 1);
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);

    if (setup) {
      if (password !== confirm) {
        setError(t('The two passwords do not match.'));
        return;
      }
      if (password.length < 8) {
        setError(t('Use a password of at least 8 characters.'));
        return;
      }
    }

    setBusy(true);
    try {
      const config = saveConfig({ url });
      if (setup) {
        await setupSuperAdmin(
          config.url,
          { name: name.trim(), loginId: loginId.trim(), password, setupToken: setupToken.trim() },
          config.deviceId,
        );
      } else {
        await signIn(config.url, loginId, password, config.deviceId);
      }
      navigate('#/');
    } catch (err) {
      if (err instanceof AuthError && err.status === 409) {
        // Someone completed setup between our check and this submit.
        setMode('signin');
        setError(err.message);
      } else {
        setError(err instanceof AuthError ? err.message : t('Sign-in failed.'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-backdrop">
      <form className="card block login-card" onSubmit={submit}>
        <button type="button" className="login-home" onClick={() => navigate('#/')}>
          <Icon name="chevron-left" size={15} />
          {t('Back to homepage')}
        </button>

        <div className="login-brand">
          <img
            className="brand-logo"
            src="/logo-emblem.png"
            alt=""
            width={48}
            height={48}
            aria-hidden="true"
          />
          <div>
            <h1>{setup ? t('Create the super administrator') : t('Umuganda attendance')}</h1>
            <p className="muted small">
              {setup
                ? t(
                    'This server has no officers yet. The account you create here can add every other officer. It can only be created once.',
                  )
                : t(
                    'Sign in with the officer account issued to you. Records are attributed to that account.',
                  )}
            </p>
          </div>
        </div>

        <div className="login-lang">
          <LanguageSwitch />
        </div>

        {setup && (
          <p className="notice">
            {t(
              'Complete this before the server is reachable by others, or set UMUGANDA_SETUP_TOKEN on the server and paste it below.',
            )}
          </p>
        )}

        {!setup && previous && (
          <p className="notice">
            {t(
              'A session for {name} has ended on this device. Sign in to continue syncing. Records already captured are kept.',
              { name: previous.officer.name },
            )}
          </p>
        )}

        {setup && (
          <label className="field">
            <span className="field-label">{t('Full name')}</span>
            <input
              className="input"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}

        <label className="field">
          <span className="field-label">{setup ? t('Sign-in id') : t('Officer id')}</span>
          <input
            className="input"
            autoComplete="username"
            placeholder={setup ? 'admin_minaloc' : 'off_village_01'}
            required
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
          />
          {setup && (
            <span className="field-hint">
              {t('3–32 letters, numbers, dots, dashes or underscores.')}
            </span>
          )}
        </label>

        <label className="field">
          <span className="field-label">{t('Password')}</span>
          <input
            className="input"
            type="password"
            autoComplete={setup ? 'new-password' : 'current-password'}
            required={setup}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {setup && (
          <>
            <label className="field">
              <span className="field-label">{t('Confirm password')}</span>
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>

            <label className="field">
              <span className="field-label">{t('Setup token (optional)')}</span>
              <input
                className="input"
                value={setupToken}
                autoComplete="off"
                onChange={(e) => setSetupToken(e.target.value)}
              />
            </label>
          </>
        )}

        {showServer ? (
          <label className="field">
            <span className="field-label">{t('Server')}</span>
            <input
              className="input"
              inputMode="url"
              placeholder={DEFAULT_SYNC_URL}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <span className="field-hint">
              {t('Sign-in needs the server once. After that the device works offline until the session expires.')}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-compact server-check"
              onClick={checkAddress}
            >
              {t('Check this address')}
            </button>
          </label>
        ) : (
          <p className="muted small">
            {t('Server')} <span className="mono">{url}</span>{' '}
            <button
              type="button"
              className="btn btn-plain small"
              onClick={() => setShowServer(true)}
            >
              {t('Change')}
            </button>
          </p>
        )}

        {mode === 'checking' && (
          <p className="muted small" role="status">
            {t('Checking the server…')}
          </p>
        )}

        {statusError && !error && (
          <p className="warn-box small" role="status">
            {t('Server check failed: {message}', { message: statusError })}
          </p>
        )}

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        <button
          className="btn btn-solid login-submit"
          disabled={
            busy ||
            mode === 'checking' ||
            !loginId ||
            !password ||
            (setup && (!name.trim() || password !== confirm))
          }
        >
          {busy
            ? setup
              ? t('Creating…')
              : t('Signing in…')
            : setup
              ? t('Create administrator')
              : t('Sign in')}
        </button>

        {setup && (
          <p className="muted small">
            {t('Already created an account elsewhere? Sign in instead.')}{' '}
            <button
              type="button"
              className="btn btn-plain small"
              onClick={() => {
                setMode('signin');
                setError(null);
              }}
            >
              {t('Sign in')}
            </button>
          </p>
        )}
      </form>
    </div>
  );
}
