import type { ReactNode } from 'react';

/**
 * Small dashboard primitives.
 *
 * They are deliberately dependency-free SVG/CSS: the PWA ships one bundle and
 * must render the same charts offline. Every visual also states its value in
 * text, so colour is never the only channel.
 */

export function Ring({
  value,
  size = 96,
  stroke = 9,
  caption,
  label,
  tone = 'green',
}: {
  /** 0…1 */
  value: number;
  size?: number;
  stroke?: number;
  caption?: ReactNode;
  label: string;
  tone?: 'green' | 'gold' | 'amber';
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped);

  return (
    <div
      className={`ring ring-${tone}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label}: ${Math.round(clamped * 100)}%`}
    >
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          className="ring-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
        />
        <circle
          className="ring-value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="ring-center" aria-hidden="true">
        <strong>
          {Math.round(clamped * 100)}
          <em>%</em>
        </strong>
        {caption && <small>{caption}</small>}
      </span>
    </div>
  );
}

export function Meter({
  value,
  tone = 'green',
  label,
  compact = false,
}: {
  value: number;
  tone?: 'green' | 'gold' | 'amber' | 'red';
  label: string;
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={`meter meter-${tone} ${compact ? 'is-compact' : ''}`}
      role="img"
      aria-label={`${label}: ${Math.round(clamped * 100)}%`}
    >
      <span className="meter-fill" style={{ width: `${clamped * 100}%` }} />
    </div>
  );
}

export function Sparkbars({
  values,
  labels,
  ariaLabel,
  tone = 'green',
}: {
  values: number[];
  labels: string[];
  ariaLabel: string;
  tone?: 'green' | 'gold';
}) {
  const max = Math.max(1, ...values);
  return (
    <div className={`spark spark-${tone}`} role="img" aria-label={ariaLabel}>
      {values.map((value, index) => (
        <span
          key={`${labels[index] ?? index}`}
          className={`spark-bar ${value === 0 ? 'is-empty' : ''}`}
          style={{ height: `${Math.max(6, Math.round((value / max) * 100))}%` }}
          title={`${labels[index] ?? ''}: ${value}`}
        />
      ))}
    </div>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="segmented-item"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          <span>{option.label}</span>
          {option.count !== undefined && <span className="segmented-count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A labelled number with an optional footnote — compact KPI for inner pages. */
export function StatTile({
  label,
  value,
  note,
  tone = 'neutral',
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  tone?: 'neutral' | 'good' | 'warn' | 'bad';
}) {
  return (
    <div className={`stat-tile stat-tile-${tone}`}>
      <span className="stat-tile-label">{label}</span>
      <strong className="stat-tile-value">{value}</strong>
      {note && <span className="stat-tile-note">{note}</span>}
    </div>
  );
}
