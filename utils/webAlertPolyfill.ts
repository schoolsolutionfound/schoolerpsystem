import { Alert, Platform } from 'react-native';
import { showAppDialog } from './appDialog';

/**
 * react-native-web ships `Alert.alert` as a no-op. On web this sends every
 * Alert.alert to <AppDialogHost />, which shows it in the app's own style with
 * all of its buttons.
 *
 * Imported once from app/_layout.tsx. No effect on iOS/Android.
 */
export function installWebAlertPolyfill() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  Alert.alert = (title, message, buttons) => showAppDialog(title ?? '', message ?? undefined, buttons);
}
