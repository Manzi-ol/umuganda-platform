import { useSyncExternalStore } from 'react';
import { dismissToast, getToasts, subscribeToasts } from '../lib/toast';
import { useT } from '../lib/i18n';
import { Icon } from './Icon';

/**
 * The visible half of the toast queue. It sits above the shell, ignores the
 * pointer except on its dismiss button, and is announced politely so a
 * screen-reader user hears the confirmation once.
 */
export function Toaster() {
  const t = useT();
  const items = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  if (items.length === 0) return null;

  return (
    <div className="toaster" role="status" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <div key={item.id} className={`toast toast-${item.tone}`}>
          <Icon
            name={item.tone === 'warn' ? 'alert' : item.tone === 'ok' ? 'check' : 'sparkles'}
            size={17}
          />
          <span>{item.text}</span>
          <button
            type="button"
            className="toast-close"
            aria-label={t('Dismiss')}
            onClick={() => dismissToast(item.id)}
          >
            <Icon name="x" size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
