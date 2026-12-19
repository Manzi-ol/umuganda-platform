import { useEffect, useRef, useState } from 'react';

/**
 * Idle lock (M7).
 *
 * The server ends a session after 30 minutes of inactivity, but until now the
 * screen stayed readable. This locks the display after the same window. It is
 * a privacy screen, not a new authentication boundary: the device can still
 * capture offline, so when there is no network the officer may continue after
 * an explicit confirmation, and the UI says that syncing still needs a
 * sign-in. When the network is present, unlocking re-authenticates.
 *
 * `VITE_IDLE_LOCK_MS` exists so the behaviour can be exercised in a short
 * automated check; it is not a production setting.
 */

const DEFAULT_IDLE_MS = 30 * 60 * 1000;

export const IDLE_LOCK_MS = (() => {
  const raw = Number(import.meta.env.VITE_IDLE_LOCK_MS);
  return Number.isFinite(raw) && raw >= 5000 ? raw : DEFAULT_IDLE_MS;
})();

export function useIdleLock(enabled: boolean): [boolean, () => void] {
  const [locked, setLocked] = useState(false);
  const lastActive = useRef(Date.now());

  useEffect(() => {
    if (!enabled) {
      setLocked(false);
      return;
    }

    lastActive.current = Date.now();
    const touch = () => {
      lastActive.current = Date.now();
    };

    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch);
    window.addEventListener('touchstart', touch, { passive: true });

    // A coarse tick is enough and survives a throttled background tab: the
    // check compares wall-clock time rather than counting intervals.
    const period = Math.min(15000, Math.max(1000, Math.floor(IDLE_LOCK_MS / 4)));
    const timer = window.setInterval(() => {
      if (Date.now() - lastActive.current >= IDLE_LOCK_MS) setLocked(true);
    }, period);

    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.removeEventListener('touchstart', touch);
      window.clearInterval(timer);
    };
  }, [enabled]);

  const unlock = () => {
    lastActive.current = Date.now();
    setLocked(false);
  };

  return [locked, unlock];
}
