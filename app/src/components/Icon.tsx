import type { ReactNode } from 'react';

/**
 * Line icons for the shell. Kept as inline SVG so the PWA never fetches an
 * icon font or a CDN sprite — the same reason charts and maps are local.
 */
export type IconName =
  | 'calendar'
  | 'users'
  | 'shield'
  | 'upload'
  | 'sync'
  | 'chart'
  | 'user'
  | 'menu'
  | 'chevron-left'
  | 'chevron-right'
  | 'arrow-right'
  | 'plus'
  | 'lock'
  | 'sun'
  | 'moon'
  | 'login'
  | 'search'
  | 'check'
  | 'alert'
  | 'clock'
  | 'activity'
  | 'layers'
  | 'download'
  | 'x'
  | 'filter'
  | 'trend'
  | 'sparkles'
  | 'arrow-up-right'
  | 'file';

const paths: Record<IconName, ReactNode> = {
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3 10h18M9 15l2 2 4-4" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M2.8 20c.6-3.3 3.2-5.1 6.2-5.1s5.6 1.8 6.2 5.1M16.6 5.4a3 3 0 0 1 0 5.6M18.4 15.4c1.7.6 2.8 2.2 3.1 4.6" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5.4c0 4.4-2.9 7.7-7 9.6-4.1-1.9-7-5.2-7-9.6V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
  sync: (
    <>
      <path d="M20 7a8 8 0 0 0-13.7-2L4 7" />
      <path d="M4 3.5V7h3.5" />
      <path d="M4 17a8 8 0 0 0 13.7 2L20 17" />
      <path d="M20 20.5V17h-3.5" />
    </>
  ),
  chart: (
    <>
      <path d="M3 20h18" />
      <path d="M6 20v-6M11 20V7M16 20v-9M21 20V4" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M4.6 20c.8-3.6 3.8-5.4 7.4-5.4s6.6 1.8 7.4 5.4" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  'chevron-left': <path d="M15 5l-7 7 7 7" />,
  'chevron-right': <path d="M9 5l7 7-7 7" />,
  'arrow-right': <path d="M4 12h15M13 6l6 6-6 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="10" rx="2.5" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.4v2.3M12 19.3v2.3M2.4 12h2.3M19.3 12h2.3M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" />
    </>
  ),
  moon: <path d="M20.6 14.4A8.6 8.6 0 0 1 9.6 3.4a8.6 8.6 0 1 0 11 11z" />,
  login: (
    <>
      <path d="M10.5 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4.5" />
      <path d="M14 12h7M18 8.5l3.5 3.5-3.5 3.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.4" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  check: <path d="M4.5 12.5l4.6 4.6L19.5 6.7" />,
  alert: (
    <>
      <path d="M12 3.6 21 19.4H3L12 3.6z" />
      <path d="M12 9.5v4.2M12 17h.01" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.4V12l3.2 2" />
    </>
  ),
  activity: <path d="M3 12h4l2.4-6 3.6 12 2.6-6H21" />,
  layers: (
    <>
      <path d="M12 3.8 21 8l-9 4.2L3 8l9-4.2z" />
      <path d="M3 12.4 12 16.6l9-4.2M3 16.8 12 21l9-4.2" />
    </>
  ),
  download: (
    <>
      <path d="M12 3.8v11.4M7 10.5l5 5 5-5" />
      <path d="M4 18.2v1a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  filter: <path d="M3.5 5.5h17l-6.6 7.6v5.4l-3.8 2v-7.4L3.5 5.5z" />,
  trend: (
    <>
      <path d="M3.5 17.5 9 12l3.4 3.4L20.5 6.6" />
      <path d="M15.4 6.6h5.1v5.1" />
    </>
  ),
  sparkles: (
    <>
      <path d="M12 3.6l1.7 4.4 4.4 1.7-4.4 1.7L12 15.8l-1.7-4.4L5.9 9.7l4.4-1.7L12 3.6z" />
      <path d="M18.6 15.2l.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9.9-2.2z" />
    </>
  ),
  'arrow-up-right': <path d="M7 17 17 7M8 7h9v9" />,
  file: (
    <>
      <path d="M6 3.5h7l5 5V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20V4a.5.5 0 0 1 .5-.5z" />
      <path d="M13 3.8V8.5h4.7M9 12.5h6M9 16h6" />
    </>
  ),
};

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
