/**
 * Small, local toast queue.
 *
 * Toasts confirm what just happened (a person saved, a feed published, a sync
 * run) without stealing focus. They are announced politely by the live region
 * in <Toaster /> and never carry information that exists nowhere else.
 */

export type ToastTone = 'ok' | 'warn' | 'info';

export interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function toast(text: string, tone: ToastTone = 'ok'): void {
  if (!text) return;
  items = [...items.slice(-2), { id: nextId++, text, tone }];
  emit();
  const id = items[items.length - 1].id;
  // Keep the message long enough to read, then let it leave on its own.
  window.setTimeout(() => dismissToast(id), 4600);
}

export function dismissToast(id: number): void {
  const before = items.length;
  items = items.filter((item) => item.id !== id);
  if (items.length !== before) emit();
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToasts(): ToastItem[] {
  return items;
}
