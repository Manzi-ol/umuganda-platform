import { LEVEL_META, LEVELS, rank } from '../lib/attestation';
import type { AttestationLevel } from '../db/types';
import { useT } from '../lib/i18n';

interface Props {
  counts: Record<AttestationLevel | 'none', number>;
  total: number;
}

/**
 * Attestation distribution. The proposal is explicit (Annex D rule 6): any
 * headline number must be shown next to how it was attested. A single
 * "attended" total is exactly the kind of figure this design refuses to show.
 */
export function AttestationBar({ counts, total }: Props) {
  const t = useT();
  if (total === 0) {
    return <p className="muted small">{t('No records yet.')}</p>;
  }

  const attested = LEVELS.filter((l) => rank(l) >= rank('A2')).reduce(
    (sum, l) => sum + counts[l],
    0,
  );
  const coverage = Math.round((attested / total) * 100);

  return (
    <div className="attest">
      <div className="attest-bar" role="img" aria-label={t('Attestation distribution across {n} records', { n: total })}>
        {LEVELS.map((level) => {
          const n = counts[level];
          if (n === 0) return null;
          return (
            <span
              key={level}
              className={`seg tone-${LEVEL_META[level].tone}`}
              style={{ flexGrow: n }}
              title={`${t(LEVEL_META[level].label)}: ${n}`}
            />
          );
        })}
        {counts.none > 0 && (
          <span
            className="seg tone-none"
            style={{ flexGrow: counts.none }}
            title={t('No evidence: {n}', { n: counts.none })}
          />
        )}
      </div>

      <div className="attest-legend">
        {LEVELS.filter((l) => counts[l] > 0).map((level) => (
          <span key={level} className="legend-item">
            <i className={`dot tone-${LEVEL_META[level].tone}`} />
            {LEVEL_META[level].short} · {counts[level]}
          </span>
        ))}
        {counts.none > 0 && (
          <span className="legend-item">
            <i className="dot tone-none" />
            {t('Unattested')} · {counts.none}
          </span>
        )}
      </div>

      <div className="coverage">
        <strong>{coverage}%</strong>
        <span className="muted small"> {t('attested at A2 or above')}</span>
      </div>
    </div>
  );
}
