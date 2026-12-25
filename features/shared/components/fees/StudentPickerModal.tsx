import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';
import { searchFeeStudentsApi, type FeeStudent } from '../../../../api/fees';
import { feeUiStyles } from './feeUi';

/** Finds one student by name, admission number or class. Mount it only while open. */
export function StudentPickerModal({
  title,
  onPick,
  onClose,
}: {
  title: string;
  onPick: (student: FeeStudent) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<FeeStudent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      searchFeeStudentsApi(query)
        .then((list) => {
          if (!current) return;
          setStudents(Array.isArray(list) ? list : []);
          setError(null);
        })
        .catch((e: any) => current && setError(e?.message || 'Could not load students.'));
    }, query ? 300 : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <View style={feeUiStyles.row}>
            <Text style={styles.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <MaterialCommunityIcons name="close" size={22} color="#111827" />
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder="Search name, admission no. or class"
            placeholderTextColor="#9CA3AF"
            autoFocus
          />
          {error ? <Text style={feeUiStyles.error}>{error}</Text> : null}
          {!students && !error ? <ActivityIndicator style={styles.loader} color="#111827" /> : null}
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {students?.map((s) => (
              <TouchableOpacity key={s.id} style={styles.item} onPress={() => onPick(s)}>
                <Text style={feeUiStyles.cardTitle}>{s.fullName || 'Student'}</Text>
                <Text style={feeUiStyles.cardMeta}>{[s.rollNo, s.className].filter(Boolean).join(' · ') || '—'}</Text>
              </TouchableOpacity>
            ))}
            {students && students.length === 0 ? <Text style={styles.empty}>No students found.</Text> : null}
            {students?.length === 50 ? <Text style={styles.empty}>Showing the first 50. Search to narrow it down.</Text> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  dialog: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    padding: 16,
  },
  title: { flex: 1, fontSize: 17, fontFamily: FontFamily.bold, color: '#111827' },
  input: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
    fontFamily: FontFamily.regular,
  },
  loader: { marginVertical: 20 },
  list: { marginTop: 8, flexShrink: 1 },
  item: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F3EFE8' },
  empty: { fontSize: 13, fontFamily: FontFamily.regular, color: '#6B7280', textAlign: 'center', paddingVertical: 14 },
});
