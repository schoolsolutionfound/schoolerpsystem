import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { addStudentParentApi, fetchStudentParentsApi } from '../../../api/admin';
import { confirmResetPassword } from './confirmResetPassword';

interface LinkedParent {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  relationship?: string;
  mustChangePassword?: boolean;
}

const RELATIONS = ['Father', 'Mother', 'Guardian'];
const EMPTY = { fullName: '', phone: '', email: '', password: '' };

interface StudentParentsSectionProps {
  studentId: string;
  studentName: string;
  /** Opens with the form ready, e.g. right after the student was created. */
  startAdding?: boolean;
  onAdded?: () => void;
}

/** Parents of one student, with a form to add another and create their login. */
export const StudentParentsSection: React.FC<StudentParentsSectionProps> = ({
  studentId,
  studentName,
  startAdding = false,
  onAdded,
}) => {
  const [parents, setParents] = useState<LinkedParent[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [adding, setAdding] = useState(startAdding);
  const [form, setForm] = useState(EMPTY);
  const [relation, setRelation] = useState('Father');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const rows: any = await fetchStudentParentsApi(studentId);
      setParents(Array.isArray(rows) ? rows : []);
    } catch (err: any) {
      setLoadError(err?.message || 'Could not load the parents.');
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    const email = form.email.trim().toLowerCase();
    const password = form.password.trim();
    if (!form.fullName.trim() || !email) {
      Alert.alert('Missing Details', "Enter the parent's name and email.");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      Alert.alert('Invalid Email', 'Enter a valid email address.');
      return;
    }
    if (password && !(password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password))) {
      Alert.alert('Weak Password', 'Use at least 8 characters with a capital letter, a small letter and a number.');
      return;
    }
    setSaving(true);
    try {
      const res: any = await addStudentParentApi(studentId, {
        fullName: form.fullName.trim(),
        email,
        phone: form.phone.trim() || undefined,
        relation,
        password: password || undefined,
      });
      setAdding(false);
      setForm(EMPTY);
      setRelation('Father');
      setShowPassword(false);
      load();
      onAdded?.();

      if (res?.linkedExisting) {
        Alert.alert(
          'Parent Linked',
          `${res.fullName} already has a login, so ${studentName} was added to it. They sign in with their current password.`
        );
        return;
      }
      const shown = password || res?.tempPassword;
      const lines = [`Email: ${email}`];
      if (shown) lines.push(`Temporary password: ${shown}`);
      const emailed = res?.inviteSent
        ? 'These details were also emailed to them.'
        : shown
          ? 'The email could not be sent, so share these details yourself.'
          : 'The email could not be sent. Tap the key next to this parent to get a password.';
      Alert.alert('Parent Added', `${lines.join('\n')}\n\n${emailed} They must choose a new password when they first sign in.`);
    } catch (err: any) {
      Alert.alert('Could Not Add Parent', err?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Parents</Text>

      {loadError ? (
        <TouchableOpacity onPress={load}>
          <Text style={styles.error}>{loadError} Tap to try again.</Text>
        </TouchableOpacity>
      ) : parents === null ? (
        <ActivityIndicator size="small" color="#F4C430" style={styles.loader} />
      ) : parents.length === 0 && !adding ? (
        <Text style={styles.hint}>No parent added yet. Add one so they can sign in for this student.</Text>
      ) : (
        parents.map((p) => (
          <View key={p.id} style={styles.parentRow}>
            <View style={styles.parentText}>
              <Text style={styles.parentName}>
                {[p.fullName, p.relationship].filter(Boolean).join(' · ')}
              </Text>
              <Text style={styles.parentMeta}>{[p.phone, p.email].filter(Boolean).join(' · ')}</Text>
              {p.mustChangePassword ? <Text style={styles.parentPending}>Using a temporary password</Text> : null}
            </View>
            <TouchableOpacity
              onPress={() => confirmResetPassword(p)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Reset password for ${p.fullName}`}
            >
              <MaterialCommunityIcons name="key-variant" size={18} color="#D97706" />
            </TouchableOpacity>
          </View>
        ))
      )}

      {adding ? (
        <View style={styles.form}>
          <Text style={styles.label}>Parent Name *</Text>
          <TextInput style={styles.input} value={form.fullName} onChangeText={set('fullName')} placeholder="e.g. Rakesh Kumar" placeholderTextColor="#9CA3AF" />

          <Text style={styles.label}>Relationship *</Text>
          <View style={styles.chips}>
            {RELATIONS.map((r) => (
              <TouchableOpacity key={r} style={[styles.chip, relation === r && styles.chipOn]} onPress={() => setRelation(r)}>
                <Text style={[styles.chipText, relation === r && styles.chipTextOn]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Contact Number</Text>
          <TextInput style={styles.input} value={form.phone} onChangeText={set('phone')} placeholder="e.g. 98765 43210" placeholderTextColor="#9CA3AF" keyboardType="phone-pad" />

          <Text style={styles.label}>Email *</Text>
          <TextInput style={styles.input} value={form.email} onChangeText={set('email')} placeholder="parent@example.com" placeholderTextColor="#9CA3AF" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />

          <Text style={styles.label}>Temporary Password</Text>
          <View style={[styles.input, styles.passwordBox]}>
            <TextInput
              style={styles.passwordInput}
              value={form.password}
              onChangeText={set('password')}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              placeholder="Leave empty to generate one"
              placeholderTextColor="#9CA3AF"
            />
            <TouchableOpacity onPress={() => setShowPassword((v) => !v)} hitSlop={8} accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
              <MaterialCommunityIcons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={18} color="#6B6B6B" />
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>
            They must choose a new password when they first sign in. If this email already belongs to a parent here, the student is added to that login.
          </Text>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancel} onPress={() => setAdding(false)} disabled={saving}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.save, saving && styles.saveOff]} onPress={save} disabled={saving}>
              <Text style={styles.saveText}>{saving ? 'Saving...' : 'Save Parent'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={styles.addBtn} onPress={() => setAdding(true)}>
          <MaterialCommunityIcons name="account-plus-outline" size={17} color="#1A1B1C" />
          <Text style={styles.addText}>Add parent details</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { width: '100%', backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E8E5DC', padding: 14, gap: 6, marginTop: 10 },
  title: { fontSize: 11, fontFamily: FontFamily.extrabold, color: '#6B6B6B', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 },
  loader: { alignSelf: 'flex-start', marginVertical: 6 },
  error: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#B91C1C' },
  hint: { fontSize: 11, lineHeight: 16, fontFamily: FontFamily.regular, color: '#6B6B6B' },
  parentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  parentText: { flex: 1 },
  parentName: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#1A1B1C' },
  parentMeta: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B6B6B', marginTop: 1 },
  parentPending: { fontSize: 11, fontFamily: FontFamily.semibold, color: '#B45309', marginTop: 2 },
  form: { gap: 6, marginTop: 4 },
  label: { fontSize: 12, fontFamily: FontFamily.bold, color: '#1A1B1C', marginTop: 4 },
  input: { height: 44, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 5, paddingHorizontal: 12, fontSize: 13, fontFamily: FontFamily.regular, backgroundColor: '#FFFFFF', color: '#111827' },
  passwordBox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  passwordInput: { flex: 1, minWidth: 0, height: '100%', fontSize: 13, fontFamily: FontFamily.regular, color: '#111827' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 5, borderWidth: 1, borderColor: '#E8E5DC', backgroundColor: '#FFFDF7' },
  chipOn: { backgroundColor: '#F4C430', borderColor: '#F4C430' },
  chipText: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B6B6B' },
  chipTextOn: { color: '#1A1B1C', fontFamily: FontFamily.bold },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  cancel: { height: 40, paddingHorizontal: 16, justifyContent: 'center' },
  cancelText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#6B6B6B' },
  save: { height: 40, paddingHorizontal: 20, borderRadius: 5, backgroundColor: '#F4C430', justifyContent: 'center' },
  saveOff: { backgroundColor: '#E8E5DC' },
  saveText: { fontSize: 13, fontFamily: FontFamily.extrabold, color: '#1A1B1C' },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, borderRadius: 5, backgroundColor: '#F4C430', marginTop: 4 },
  addText: { fontSize: 13, fontFamily: FontFamily.extrabold, color: '#1A1B1C' },
});
