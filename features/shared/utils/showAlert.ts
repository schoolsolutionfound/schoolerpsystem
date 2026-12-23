/**
 * @file showAlert.ts
 * @description Cross-platform alert utility for SchoolHub.
 */

import { Alert, AlertButton } from 'react-native';

/** Alert.alert already works on every platform (see utils/webAlertPolyfill.ts). */
export function showAlert(title: string, message: string, buttons?: AlertButton[]): void {
  Alert.alert(title, message, buttons);
}
