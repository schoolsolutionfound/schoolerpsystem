import { Alert, Platform, type AlertButton } from 'react-native';

/**
 * react-native-web ships `Alert.alert` as a no-op, so on the web build every
 * validation message, error, success note and "Are you sure?" confirmation in
 * the app silently did nothing. This routes Alert.alert to the browser's own
 * dialogs on web:
 *
 * - no buttons / one button  -> window.alert, then that button's onPress
 * - two or more buttons      -> window.confirm; OK runs the first button that
 *   is not `style: 'cancel'`, Cancel runs the cancel button (if any)
 *
 * Imported once from app/_layout.tsx. No effect on iOS/Android.
 */
export function installWebAlertPolyfill() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if ((Alert as any).__webPolyfilled) return;

  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    const list = buttons ?? [];

    if (list.length <= 1) {
      window.alert(text);
      list[0]?.onPress?.();
      return;
    }

    const cancel = list.find((b) => b.style === 'cancel');
    const action = list.find((b) => b.style !== 'cancel') ?? list[0];
    if (window.confirm(text)) action.onPress?.();
    else cancel?.onPress?.();
  };
  (Alert as any).__webPolyfilled = true;
}
