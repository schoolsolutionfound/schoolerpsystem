import React from 'react';
import { View, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from './common/Icons';
import { FontFamily } from '../../../constants/fonts';
import type { MyClass } from '../utils/teacherClasses';

interface TeacherMyClassesCardProps {
  classes: MyClass[];
  onOpenClass: () => void;
}

/** Every class the admin assigned, including ones with no period on the timetable yet. */
export const TeacherMyClassesCard: React.FC<TeacherMyClassesCardProps> = ({ classes, onOpenClass }) => (
  <View style={styles.card}>
    <Text style={styles.title}>My Classes</Text>
    {classes.length === 0 ? (
      <Text style={styles.empty}>No classes assigned to you yet. Your admin can assign them.</Text>
    ) : (
      classes.map((c) => (
        <TouchableOpacity
          key={c.id}
          style={styles.row}
          onPress={onOpenClass}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Open attendance for ${c.className} ${c.sectionName}`}
        >
          <View style={styles.rowText}>
            <Text style={styles.className}>{[c.className, c.sectionName].filter(Boolean).join(' ')}</Text>
            <Text style={styles.subjects}>{c.subjects.join(', ') || 'No subject assigned'}</Text>
          </View>
          {c.isClassTeacher && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>Class teacher</Text>
            </View>
          )}
          <MaterialCommunityIcons name="chevron-right" size={20} color="#9CA3AF" />
        </TouchableOpacity>
      ))
    )}
  </View>
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  title: { fontSize: 16, fontFamily: FontFamily.bold, color: '#111827', marginBottom: 4 },
  empty: { fontSize: 13, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3EFE8',
  },
  rowText: { flex: 1, minWidth: 0 },
  className: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827' },
  subjects: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', marginTop: 2 },
  badge: { backgroundColor: '#FFF8E1', borderRadius: 5, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontFamily: FontFamily.bold, color: '#92400E' },
});
