import { LANGS, setLang, useLang, useT } from '../lib/i18n';

/**
 * Three real languages, no guesses: Kinyarwanda is the default, English and
 * French are complete for participant-facing flows. Swahili is deliberately
 * absent until a professional translation exists.
 */
export function LanguageSwitch() {
  const lang = useLang();
  const t = useT();

  return (
    <div className="lang-switch" role="group" aria-label={t('Language')}>
      {LANGS.map((option) => (
        <button
          key={option.id}
          type="button"
          className="btn btn-plain small"
          lang={option.id}
          aria-pressed={lang === option.id}
          onClick={() => setLang(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
