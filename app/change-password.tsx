import React, { useState } from 'react';
import { ActivityIndicator, TextInput, View, StyleSheet, Text, Modal, Animated, KeyboardAvoidingView, Platform, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { changePasswordApi } from '../api/auth';
import { useUserStore } from '../store/useUserStore';
import { FontFamily } from '../constants/fonts';
import { getHomeRouteForRole } from '../features/shared/utils/routeGuards';

const RULES: { label: string; test: (v: string) => boolean }[] = [
  { label: '8 or more characters', test: (v) => v.length >= 8 },
  { label: 'A capital letter', test: (v) => /[A-Z]/.test(v) },
  { label: 'A small letter', test: (v) => /[a-z]/.test(v) },
  { label: 'A number', test: (v) => /[0-9]/.test(v) },
];

function PasswordField({
  label,
  value,
  onChange,
  error,
  autoComplete,
  onSubmit,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  autoComplete: 'current-password' | 'new-password';
  onSubmit?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.field, focused && styles.fieldFocused, error ? styles.fieldError : null]}>
        <TextInput
          style={[styles.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
          value={value}
          onChangeText={onChange}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={autoComplete}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmit}
          accessibilityLabel={label}
        />
        <TouchableOpacity
          onPress={() => setVisible((v) => !v)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
        >
          <MaterialCommunityIcons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color="#6B7280" />
        </TouchableOpacity>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export default function ChangePasswordScreen() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [currentError, setCurrentError] = useState('');
  const [formError, setFormError] = useState('');

  const [scaleAnim] = useState(() => new Animated.Value(0.8));

  const mustChangePassword = useUserStore((state) => state.mustChangePassword);
  const profileCompleted = useUserStore((state) => state.profileCompleted);
  const isFirstLogin = Boolean(mustChangePassword && !profileCompleted);

  const goHome = () =>
    router.replace((getHomeRouteForRole(useUserStore.getState().userRole) || '/') as any);

  const rulesMet = RULES.every((r) => r.test(newPassword));
  const matches = newPassword === confirmPassword;
  const ready = rulesMet && matches && (mustChangePassword || currentPassword.length > 0);

  const handleContinue = async () => {
    if (!ready || loading) return;
    // Forced changes do not ask for the current password: the server only wants it on voluntary ones.
    if (!mustChangePassword && currentPassword === newPassword) {
      setFormError('Choose a password that is different from your current one.');
      return;
    }

    setFormError('');
    setCurrentError('');
    setLoading(true);

    try {
      // The server verifies the current password and makes the change. Do not
      // also update Firebase from here: that would change the password even
      // when the server rejects the request.
      await changePasswordApi(newPassword, mustChangePassword ? undefined : currentPassword);

      // The server revokes every refresh token on password change and rejects
      // tokens whose auth_time predates the revocation, so the current session
      // is dead even though the change succeeded. Re-authenticating with the
      // new password mints a fresh session (a token refresh alone cannot fix it).
      const accountEmail = auth.currentUser?.email;
      if (accountEmail) {
        try {
          await signInWithEmailAndPassword(auth, accountEmail, newPassword);
          if (__DEV__) console.log('[ChangePassword] session re-established after password change.');
        } catch (reErr: any) {
          console.warn('[ChangePassword] post-change re-auth failed:', reErr?.message || reErr);
        }
      }

      useUserStore.getState().setUserProfile({
        mustChangePassword: false,
      });

      setShowSuccessModal(true);
      Animated.spring(scaleAnim, { toValue: 1, friction: 6, useNativeDriver: Platform.OS !== 'web' }).start();

      setTimeout(() => {
        setShowSuccessModal(false);
        if (isFirstLogin) {
          router.replace('/complete-profile');
        } else if (!mustChangePassword && router.canGoBack()) {
          router.back();
        } else {
          goHome();
        }
      }, 800);
    } catch (error: any) {
      const message = error?.message || 'Could not change your password. Please try again.';
      if (/current password/i.test(message)) setCurrentError(message);
      else setFormError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          {/* A forced change has nowhere to go back to. */}
          {!mustChangePassword ? (
            <TouchableOpacity
              onPress={() => (router.canGoBack() ? router.back() : goHome())}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <MaterialCommunityIcons name="arrow-left" size={24} color="#111827" />
            </TouchableOpacity>
          ) : null}
          <Text style={styles.headerTitle}>{mustChangePassword ? 'Set New Password' : 'Change Password'}</Text>
        </View>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.flex}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {isFirstLogin ? (
              <View>
                <Text style={styles.stepText}>Step 2 of 3</Text>
                <View style={styles.barTrack}>
                  <View style={styles.barFill} />
                </View>
              </View>
            ) : null}

            <View style={styles.card}>
              <Text style={styles.intro}>
                {isFirstLogin
                  ? 'Choose your own password. You will fill in your profile next.'
                  : mustChangePassword
                    ? 'Choose your own password to continue.'
                    : 'You will stay signed in here and be signed out on other devices.'}
              </Text>

              {!mustChangePassword ? (
                <PasswordField
                  label="Current password"
                  value={currentPassword}
                  onChange={(v) => {
                    setCurrentPassword(v);
                    setCurrentError('');
                  }}
                  error={currentError}
                  autoComplete="current-password"
                />
              ) : null}

              <View>
                <PasswordField label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" />
                <View style={styles.rules}>
                  {RULES.map((r) => {
                    const met = r.test(newPassword);
                    return (
                      <View key={r.label} style={styles.rule}>
                        <MaterialCommunityIcons
                          name={met ? 'check-circle' : 'circle-outline'}
                          size={16}
                          color={met ? '#15803D' : '#9CA3AF'}
                        />
                        <Text style={[styles.ruleText, met && styles.ruleMet]}>{r.label}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>

              <PasswordField
                label="Type the new password again"
                value={confirmPassword}
                onChange={setConfirmPassword}
                error={confirmPassword && !newPassword.startsWith(confirmPassword) ? 'The two passwords do not match.' : undefined}
                autoComplete="new-password"
                onSubmit={handleContinue}
              />

              {formError ? <Text style={styles.error}>{formError}</Text> : null}

              <TouchableOpacity
                style={[styles.button, (!ready || loading) && styles.buttonOff]}
                onPress={handleContinue}
                disabled={!ready || loading}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                {loading ? <ActivityIndicator size="small" color="#111827" /> : null}
                <Text style={styles.buttonText}>
                  {loading ? 'Saving…' : isFirstLogin ? 'Continue' : 'Change password'}
                </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <Modal visible={showSuccessModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <Animated.View style={[styles.modalCard, { transform: [{ scale: scaleAnim }] }]}>
            <View style={styles.checkCircle}>
              <MaterialCommunityIcons name="check" size={30} color="#111827" />
            </View>
            <Text style={styles.modalTitle}>
              {isFirstLogin ? 'Password set' : 'Password changed'}
            </Text>
            <Text style={styles.modalSub}>
              {isFirstLogin ? 'Next, complete your profile.' : 'Use the new password the next time you sign in.'}
            </Text>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAF8F5' },
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F3EFE8',
  },
  headerTitle: { fontSize: 18, fontFamily: FontFamily.bold, color: '#111827' },
  scroll: { width: '100%', maxWidth: 520, alignSelf: 'center', padding: 16, gap: 16 },
  stepText: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#6B7280', marginBottom: 6 },
  barTrack: { height: 5, backgroundColor: '#F3EFE8', borderRadius: 5, overflow: 'hidden' },
  barFill: { width: '67%', height: '100%', backgroundColor: '#FDC836' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 5, borderWidth: 1, borderColor: '#F3EFE8', padding: 16, gap: 16 },
  intro: { fontSize: 13.5, lineHeight: 20, fontFamily: FontFamily.regular, color: '#6B7280' },
  label: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#111827', marginBottom: 6 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  fieldFocused: { borderColor: '#FDC836' },
  fieldError: { borderColor: '#B91C1C' },
  input: { flex: 1, minWidth: 0, height: '100%', fontSize: 15, fontFamily: FontFamily.medium, color: '#111827' },
  error: { marginTop: 6, fontSize: 12.5, fontFamily: FontFamily.medium, color: '#B91C1C' },
  rules: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, marginTop: 10 },
  rule: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 6 },
  ruleText: { flexShrink: 1, fontSize: 12.5, fontFamily: FontFamily.medium, color: '#6B7280' },
  ruleMet: { color: '#15803D' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: 5,
    backgroundColor: '#FDC836',
  },
  buttonOff: { opacity: 0.5 },
  buttonText: { fontSize: 15, fontFamily: FontFamily.bold, color: '#111827' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(17, 24, 39, 0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  checkCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#FDC836', justifyContent: 'center', alignItems: 'center' },
  modalTitle: { fontSize: 17, fontFamily: FontFamily.bold, color: '#111827' },
  modalSub: { fontSize: 14, lineHeight: 20, fontFamily: FontFamily.regular, color: '#6B7280', textAlign: 'center' },
});
