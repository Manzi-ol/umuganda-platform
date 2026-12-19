import { useRef, useState } from 'react';
import { navigate } from '../lib/router';
import { LANGS, setLang, useLang, useT } from '../lib/i18n';
import { Icon, type IconName } from '../components/Icon';

/**
 * Public landing page.
 *
 * This is the signed-out front door: the app itself stays behind `#/login`.
 * The copy describes what the system actually does — capture, attestation,
 * scoped oversight — so the page does not promise villager self-service or
 * automated fines that the product deliberately does not implement.
 *
 * The palette and type come from the Umuganda Management System mark: a warm
 * paper ground, deep forest ink, leaf green and the sun's gold. The dark theme
 * is a preference for this page; sign-in remains on the dark brand backdrop.
 */
const THEME_KEY = 'umuganda.landing.theme';

function readDark(): boolean {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark';
  } catch {
    /* storage unavailable: the light brand surface is the default */
    return false;
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

const STEPS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'users',
    title: '1. Village official',
    body: 'Records who attended at the Umuganda site and what work was done. It works offline and syncs when the network returns.',
  },
  {
    icon: 'shield',
    title: '2. Sector officer',
    body: 'Reviews village records, attests what was verified and follows up on sync conflicts.',
  },
  {
    icon: 'chart',
    title: '3. District and national',
    body: 'Reads scoped summaries and exports, publishes roster feeds and keeps the audit trail accountable.',
  },
];

const STATS = [
  { value: '3', label: 'Steps', accent: 'forest' },
  { value: '12', label: 'Sessions a year', accent: 'gold' },
  { value: '0', label: 'Automated fines', accent: 'green' },
  { value: '100%', label: 'Attributable records', accent: 'forest' },
];

export function Landing() {
  const t = useT();
  const lang = useLang();
  const [dark, setDark] = useState(readDark);
  const hero = useRef<HTMLElement>(null);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    try {
      localStorage.setItem(THEME_KEY, next ? 'dark' : 'light');
    } catch {
      /* the preference simply does not persist */
    }
  }

  function toTop() {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    hero.current?.focus({ preventScroll: true });
  }

  function showHowItWorks() {
    const target = document.getElementById('how-it-works');
    if (!target) return;
    // Focus first so the smooth scroll is not cancelled, and so keyboard
    // users land on the section heading rather than only seeing it scroll by.
    target.focus({ preventScroll: true });
    target.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  return (
    <div className="landing" data-theme={dark ? 'dark' : 'light'}>
      <a
        className="landing-skip"
        href="#landing-main"
        onClick={(e) => {
          e.preventDefault();
          const main = document.getElementById('landing-main');
          main?.focus();
          main?.scrollIntoView({ block: 'start' });
        }}
      >
        {t('Skip to main content')}
      </a>

      <header className="landing-header">
        <div className="landing-shell landing-header-inner">
          <button type="button" className="landing-brand" aria-label={t('Home')} onClick={toTop}>
            <img src="/logo-emblem-192.png" alt="" width={38} height={38} aria-hidden="true" />
            <span className="landing-brand-name">Umuganda</span>
            <span className="landing-brand-dot" aria-hidden="true">
              •
            </span>
            <span className="landing-brand-lang" aria-hidden="true">
              rw
            </span>
          </button>

          <nav className="landing-nav" aria-label={t('Main navigation')}>
            <div className="landing-langs" role="group" aria-label={t('Language')}>
              {LANGS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="landing-lang"
                  lang={option.id}
                  aria-pressed={lang === option.id}
                  aria-label={option.label}
                  onClick={() => setLang(option.id)}
                >
                  {option.id.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="landing-theme"
              role="switch"
              aria-checked={dark}
              aria-label={t('Dark theme')}
              title={dark ? t('Switch to light theme') : t('Switch to dark theme')}
              onClick={toggleTheme}
            >
              <Icon name={dark ? 'sun' : 'moon'} size={18} />
            </button>

            <button
              type="button"
              className="landing-portal"
              onClick={() => navigate('#/public')}
            >
              {t('Umuganda dates')}
            </button>

            <button
              type="button"
              className="landing-login"
              aria-label={t('Login')}
              onClick={() => navigate('#/login')}
            >
              <Icon name="login" size={16} />
              <span>{t('Login')}</span>
            </button>
          </nav>
        </div>
      </header>

      <main id="landing-main" tabIndex={-1}>
        <section className="landing-hero" ref={hero} tabIndex={-1} aria-labelledby="landing-title">
          <div className="landing-shell landing-hero-grid">
            <div className="landing-hero-copy">
              <span className="landing-pill">{t('Community first')}</span>
              <h1 id="landing-title" className="landing-title">
                {lang === 'en' ? (
                  <>
                    {t('Digital')} <span className="landing-mark">Umuganda</span>
                  </>
                ) : (
                  <>
                    <span className="landing-mark">Umuganda</span> {t('Digital')}
                  </>
                )}
                {' '}
                <br />
                {t('for every community')}
              </h1>
              <p className="landing-lede">
                {t(
                  'Confirm attendance, manage community work and keep records — all in one place. Built for Rwanda’s monthly tradition of working together.',
                )}
              </p>
              <div className="landing-cta">
                <button
                  type="button"
                  className="landing-btn landing-btn-primary"
                  onClick={() => navigate('#/login')}
                >
                  <span className="landing-btn-icon" aria-hidden="true">
                    <Icon name="arrow-right" size={15} />
                  </span>
                  {t('Get Started')}
                </button>
                <button type="button" className="landing-btn landing-btn-ghost" onClick={showHowItWorks}>
                  {t('How it works')}
                </button>
              </div>
            </div>

            <div className="landing-visual" aria-hidden="true">
              <div className="landing-tile">
                <img src="/logo-emblem-512.png" alt="" width={280} height={280} />
              </div>
            </div>
          </div>

          <svg
            className="landing-wave"
            viewBox="0 0 1440 84"
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            <path className="landing-wave-back" d="M0 52C210 26 390 70 620 52S1050 18 1440 46V84H0Z" />
            <path className="landing-wave-front" d="M0 64C250 44 470 78 760 58S1160 36 1440 62V84H0Z" />
          </svg>
        </section>

        <section className="landing-section" aria-labelledby="how-it-works">
          <div className="landing-shell">
            <div className="landing-section-head">
              <h2 id="how-it-works" tabIndex={-1}>
                {t('How it works')}
              </h2>
              <p className="landing-section-lede">{t('Three roles, one shared record.')}</p>
            </div>

            <div className="landing-cards">
              {STEPS.map((step) => (
                <article className="landing-card" key={step.title}>
                  <span className="landing-card-icon" aria-hidden="true">
                    <Icon name={step.icon} size={24} />
                  </span>
                  <h3>{t(step.title)}</h3>
                  <p>{t(step.body)}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-section landing-section-what" aria-labelledby="what-is-umuganda">
          <div className="landing-shell landing-what">
            <div className="landing-what-copy">
              <h2 id="what-is-umuganda">{t('What is Umuganda?')}</h2>
              <p>
                {t(
                  'Umuganda is a Rwandan tradition of community work held on the last Saturday of every month. Citizens come together to clean, build and improve their neighbourhood — strengthening unity and shared responsibility.',
                )}
              </p>
              <p>
                {t(
                  'This platform records attendance and work output transparently: village officials capture, sector officers attest, and oversight reads only what its scope allows.',
                )}
              </p>
            </div>

            <div className="landing-stats">
              {STATS.map((stat) => (
                <div className={`landing-stat landing-stat-${stat.accent}`} key={stat.label}>
                  <strong>{stat.value}</strong>
                  <span>{t(stat.label)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <p>© 2026 Umuganda Management System</p>
        <p>
          {t('Built for the communities of Rwanda')}
          <span aria-hidden="true"> • </span>
          <span>rw</span>
          <span aria-hidden="true"> • </span>
          <button type="button" className="landing-foot-link" onClick={() => navigate('#/public')}>
            {t('Umuganda dates')}
          </button>
        </p>
      </footer>
    </div>
  );
}
