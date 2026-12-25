import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { searchFeeStudentsApi, type FeeStudent } from '../../../../api/fees';
import { feeUiStyles } from './feeUi';
import { EmptyNote, MenuCard, SearchField, moneyStyles } from './moneyUi';

/** Finds one student by name, admission number or class. Fills the page it is placed on. */
export function StudentSearch({ onPick }: { onPick: (student: FeeStudent) => void }) {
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
    <View>
      <SearchField value={query} onChange={setQuery} placeholder="Name, admission no. or class" autoFocus />
      {error ? <Text style={feeUiStyles.error}>{error}</Text> : null}
      {!students && !error ? <ActivityIndicator style={{ marginVertical: 30 }} color="#111827" /> : null}
      {students?.length === 0 ? <EmptyNote text="No students found." /> : null}
      {students && students.length > 0 ? (
        <MenuCard
          items={students.map((s) => ({
            key: s.id,
            title: s.fullName || 'Student',
            sub: [s.rollNo, s.className].filter(Boolean).join(' · ') || '—',
            onPress: () => onPick(s),
          }))}
        />
      ) : null}
      {students?.length === 50 ? <Text style={[moneyStyles.label, { textAlign: 'center' }]}>Showing the first 50. Search to find others.</Text> : null}
    </View>
  );
}
