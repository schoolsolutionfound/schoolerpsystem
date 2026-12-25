import React from 'react';
import { View, StyleSheet, Text, TouchableOpacity, ScrollView, RefreshControl } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';

/** Opens a page, and for Academics the tab inside it. */
export type AcademicsTab = 'classes' | 'subjects' | 'attendance';

export interface AdminDashboardStats {
  institutionCode: string;
  institutionName: string;
  institutionType: string;
  subscriptionStatus: string;
  students: number;
  teachers: number;
  totalUsers: number;
  classSections: number;
  subjects: number;
  attendanceSessions: number;
}

type AdminTab = 'dashboard' | 'institution' | 'students' | 'teachers' | 'users' | 'academics' | 'timetable' | 'attendance' | 'announcements' | 'profile';

interface AdminDashboardViewProps {
  fullName: string;
  stats: AdminDashboardStats | null;
  onNavigateTab: (tab: AdminTab, academicsTab?: AcademicsTab) => void;
  onAddRole?: (role: string) => void;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({ fullName, stats, onNavigateTab, onAddRole, refreshing = false, onRefresh }) => {
  const statItems: { label: string; value: number; tab: AdminTab; section?: AcademicsTab }[] = [
    { label: 'Students', value: stats?.students ?? 0, tab: 'students' },
    { label: 'Teachers', value: stats?.teachers ?? 0, tab: 'teachers' },
    { label: 'Classes', value: stats?.classSections ?? 0, tab: 'academics', section: 'classes' },
    { label: 'Subjects', value: stats?.subjects ?? 0, tab: 'academics', section: 'subjects' },
    { label: 'Users', value: stats?.totalUsers ?? 0, tab: 'users' },
    { label: 'Sessions', value: stats?.attendanceSessions ?? 0, tab: 'academics', section: 'attendance' },
  ];

  const isCollege = stats?.institutionType === 'college';
  const quickAddRoles: { key: string; label: string }[] = isCollege
    ? [
        { key: 'student', label: '+ Student' },
        { key: 'teacher', label: '+ Teacher' },
        { key: 'hod', label: '+ HOD' },
        { key: 'admission_officer', label: '+ Admission Officer' },
        { key: 'parent', label: '+ Parent' },
        { key: 'accountant', label: '+ Accountant' },
        { key: 'librarian', label: '+ Librarian' },
        { key: 'driver', label: '+ Driver' },
      ]
    : [
        { key: 'student', label: '+ Student' },
        { key: 'teacher', label: '+ Teacher' },
        { key: 'principal', label: '+ Principal' },
        { key: 'admin', label: '+ Admin' },
        { key: 'admission_officer', label: '+ Admission Officer' },
        { key: 'parent', label: '+ Parent' },
        { key: 'accountant', label: '+ Accountant' },
        { key: 'librarian', label: '+ Librarian' },
        { key: 'driver', label: '+ Driver' },
      ];

  return (
    <ScrollView
      style={styles.scrollArea}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#1A1B1C" colors={['#1A1B1C']} />}
    >
      {/* Stats Strip */}
      <View style={styles.statsSection}>
        <Text style={styles.sectionLabel}>OVERVIEW</Text>
        <View style={styles.statsGrid}>
          {statItems.map((s, i) => (
            <TouchableOpacity
              key={i}
              style={styles.statCard}
              activeOpacity={0.7}
              onPress={() => onNavigateTab(s.tab, s.section)}
              accessibilityRole="button"
              accessibilityLabel={`${s.label}: ${s.value}`}
            >
              <Text style={styles.statValue}>{s.value}</Text>
              <Text style={styles.statLabel}>{s.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Quick Actions */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>QUICK ACTIONS</Text>
        <View style={styles.actionsRow}>
          {quickAddRoles.map((r) => (
            <TouchableOpacity
              key={r.key}
              style={styles.actionBtn}
              activeOpacity={0.7}
              onPress={() => (onAddRole ? onAddRole(r.key) : onNavigateTab(r.key === 'principal' || r.key === 'hod' ? 'users' : (r.key as AdminTab)))}
            >
              <Text style={styles.actionText}>{r.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Setup Checklist */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>SETUP CHECKLIST</Text>
        <View style={styles.checkGrid}>
          {[
            { step: 1, title: 'Academic Structure', sub: 'Departments, years, sections', done: (stats?.classSections ?? 0) > 0, tab: 'institution' as AdminTab },
            { step: 2, title: 'Add Students', sub: 'Register with USN & class', done: (stats?.students ?? 0) > 0, tab: 'students' as AdminTab },
            { step: 3, title: 'Add Teachers', sub: 'Faculty with departments', done: (stats?.teachers ?? 0) > 0, tab: 'teachers' as AdminTab },
            { step: 4, title: 'Build Timetable', sub: 'Classes, subjects & periods', done: false, tab: 'academics' as AdminTab },
          ].map((item) => (
            <TouchableOpacity
              key={item.step}
              style={[styles.checkCard, item.done && styles.checkCardDone]}
              activeOpacity={0.7}
              onPress={() => onNavigateTab(item.tab)}
            >
              <View style={styles.checkCardTop}>
                <View style={[styles.checkNum, item.done && styles.checkNumDone]}>
                  {item.done ? (
                    <MaterialCommunityIcons name="check" size={14} color="#1A1B1C" />
                  ) : (
                    <Text style={styles.checkNumText}>{item.step}</Text>
                  )}
                </View>
              </View>
              <Text style={[styles.checkCardTitle, item.done && styles.checkCardTextDone]}>{item.title}</Text>
              <Text style={[styles.checkCardSub, item.done && styles.checkCardTextDone]}>{item.sub}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scrollArea: { flex: 1 },
  container: { flexGrow: 1, backgroundColor: '#F9FAFB', paddingBottom: 40 },

  // Sections
  section: { paddingHorizontal: 20, marginTop: 24 },
  sectionLabel: {
    fontSize: 11,
    fontFamily: FontFamily.extrabold,
    color: '#6B7280',
    letterSpacing: 1.2,
    marginBottom: 12,
  },

  // Stats
  statsSection: { marginTop: 24, paddingHorizontal: 20 },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    flexGrow: 1,
    flexBasis: '29%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  statValue: { fontSize: 22, fontWeight: '800', color: '#111827', fontFamily: FontFamily.extrabold },
  statLabel: { fontSize: 11, fontWeight: '600', color: '#6B7280', marginTop: 2, fontFamily: FontFamily.semibold },

  // Quick Actions
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  actionBtn: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    paddingVertical: 13,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  actionText: { fontSize: 13, fontWeight: '700', color: '#92400E', fontFamily: FontFamily.bold },

  // Checklist
  checkGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  checkCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  checkCardDone: {
    backgroundColor: '#FFF4C7',
    borderColor: '#F4C430',
  },
  checkCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  checkNum: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#F4C430',
    backgroundColor: '#FFF4C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkNumText: { fontSize: 12, fontWeight: '800', fontFamily: FontFamily.extrabold, color: '#92400E' },
  checkNumDone: { backgroundColor: '#F4C430', borderColor: '#F4C430' },
  checkCardTitle: { fontSize: 14, fontWeight: '800', color: '#111827', fontFamily: FontFamily.bold },
  checkCardSub: { fontSize: 11.5, color: '#6B7280', marginTop: 3, fontFamily: FontFamily.medium },
  checkCardTextDone: { color: '#111827' },
});