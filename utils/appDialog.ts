import type { AlertButton } from 'react-native';

export interface AppDialog {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButton[];
}

let queue: AppDialog[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

/** Queues a dialog for <AppDialogHost />; dialogs show one at a time, in order. */
export function showAppDialog(title: string, message?: string, buttons?: AlertButton[]) {
  queue = [...queue, { id: nextId++, title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] }];
  emit();
}

/** Closes a dialog, then runs the chosen button. */
export function closeAppDialog(id: number, button?: AlertButton) {
  if (!queue.some((dialog) => dialog.id === id)) return; // already closed by a double tap
  queue = queue.filter((dialog) => dialog.id !== id);
  emit();
  button?.onPress?.();
}

export const getCurrentAppDialog = (): AppDialog | undefined => queue[0];

export function subscribeAppDialog(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
