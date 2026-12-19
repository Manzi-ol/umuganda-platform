import { useEffect, useState } from 'react';
import {
  getAuthSnapshot,
  refreshSessionState,
  subscribeAuth,
  type AuthSnapshot,
} from './session';

/** Subscribe the UI to sign-in, sign-out and expiry changes. */
export function useAuth(): AuthSnapshot {
  const [state, setState] = useState<AuthSnapshot>(getAuthSnapshot);

  useEffect(() => {
    const unsubscribe = subscribeAuth(() => setState(getAuthSnapshot()));
    const onFocus = () => refreshSessionState();
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(onFocus, 60_000);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, []);

  return state;
}
