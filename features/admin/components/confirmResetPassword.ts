import { Alert } from 'react-native';
import { resetUserPasswordApi } from '../../../api/admin';

/** Asks for confirmation, resets the login password and shows the new one once. */
export function confirmResetPassword(user: { id: string; fullName: string }) {
  Alert.alert(
    'Reset Password',
    `Generate a new temporary password for ${user.fullName}? Their current password stops working immediately, all sessions are signed out, and they must change the password at next login.`,
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          try {
            const res: any = await resetUserPasswordApi(user.id);
            const message = res?.tempPassword
              ? `New temporary password (shown once): ${res.tempPassword}\n\nShare it securely — they must change it at next login.`
              : res?.usingInstitutionDefaultPassword
                ? 'Password reset to the institution default. The user must change it at next login.'
                : 'Password has been reset. The user must change it at next login.';
            Alert.alert('Password Reset', message);
          } catch (err: any) {
            Alert.alert('Error', err.message || 'Failed to reset password');
          }
        },
      },
    ]
  );
}
