import React, { useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '../common/Icons';
import { styles } from './reportStyles';

export interface ReportRow {
  id: string;
  name: string;
  rollNo: string;
  /** Shown on the right, such as "88%". */
  value: string;
  tone?: 'low' | 'none';
  canDownload: boolean;
}

interface Props {
  rows: ReportRow[];
  busy: boolean;
  classButtonLabel: string;
  onDownloadStudent: (id: string) => void;
  onDownloadClass: () => void;
}

/** Search box, student rows with a download each, and the whole-class download. */
export const ReportStudentList: React.FC<Props> = ({ rows, busy, classButtonLabel, onDownloadStudent, onDownloadClass }) => {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.toLowerCase().trim();
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.rollNo.toLowerCase().includes(q)) : rows;
  }, [rows, query]);
  const canDownloadClass = rows.some((r) => r.canDownload);

  return (
    <>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Feather name="search" size={16} color="#9CA3AF" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by name or admission no."
            placeholderTextColor="#9CA3AF"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
              <Feather name="x" size={15} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>
            {shown.length} {shown.length === 1 ? 'Student' : 'Students'}
          </Text>
        </View>
      </View>

      <View style={styles.studentsListCard}>
        <ScrollView style={styles.studentsListScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {shown.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No Students Found</Text>
              <Text style={styles.emptySub}>
                {rows.length === 0 ? 'This class has no students yet.' : 'No student matches your search.'}
              </Text>
            </View>
          ) : (
            shown.map((r, i) => (
              <View key={r.id} style={[styles.studentRowItem, i === shown.length - 1 && { borderBottomWidth: 0 }]}>
                <Text style={styles.studentIndexText}>{i + 1}</Text>
                <View style={styles.studentInfoCol}>
                  <Text style={styles.studentNameText} numberOfLines={1}>{r.name}</Text>
                  <Text style={styles.studentUsnText}>{r.rollNo}</Text>
                </View>
                <Text style={[styles.valueText, r.tone === 'low' && styles.valueTextLow, r.tone === 'none' && styles.valueTextNone]}>
                  {r.value}
                </Text>
                {r.canDownload && (
                  <TouchableOpacity
                    style={styles.downloadRowBtn}
                    hitSlop={8}
                    disabled={busy}
                    onPress={() => onDownloadStudent(r.id)}
                    accessibilityLabel={`Download report for ${r.name}`}
                  >
                    <Text style={styles.downloadRowBtnText}>Download</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))
          )}
        </ScrollView>
      </View>

      <View style={styles.bottomDownloadContainer}>
        <TouchableOpacity
          style={[styles.pdfButton, (busy || !canDownloadClass) && styles.disabled]}
          onPress={onDownloadClass}
          disabled={busy || !canDownloadClass}
          activeOpacity={0.85}
        >
          <Text style={styles.pdfButtonText}>{busy ? 'Preparing PDF...' : classButtonLabel}</Text>
        </TouchableOpacity>
      </View>
    </>
  );
};
