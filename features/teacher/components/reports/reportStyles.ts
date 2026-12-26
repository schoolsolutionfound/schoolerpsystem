import { StyleSheet } from 'react-native';
import { FontFamily } from '../../../../constants/fonts';

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 90,
    gap: 12,
  },

  /* Exam Filter (Matches screenshot) */
  filtersWrapper: {
    marginBottom: 2,
  },
  filterCol: {
    gap: 3,
  },
  filterLabel: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
    color: '#4B5563',
    paddingLeft: 1,
  },
  filterBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 8,
    height: 38,
  },
  filterBoxActive: {
    borderColor: '#0284C7',
    backgroundColor: '#F0F9FF',
  },
  filterVal: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#111827',
    flex: 1,
    paddingRight: 2,
  },
  filterValActive: {
    color: '#0284C7',
  },
  inlineFilterWrapper: {
    marginBottom: 6,
  },

  /* Search Section */
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 10,
    height: 38,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    color: '#000000',
    fontFamily: FontFamily.medium,
    paddingVertical: 0,
  },
  countBadge: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 10,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },

  /* Vertical Students List with Internal Scroll */
  studentsListCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    overflow: 'hidden',
  },
  studentsListScroll: {
    maxHeight: 280,
  },
  studentRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
  },
  studentRowItemSelected: {
    backgroundColor: '#FFFBEB',
  },

  /* Number: No background box, color black */
  studentIndexText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#000000',
    width: 26,
    textAlign: 'left',
  },

  /* Student Info: Name and USN only, all black text */
  studentInfoCol: {
    flex: 1,
    paddingHorizontal: 8,
    gap: 2,
  },
  studentNameText: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  studentUsnText: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    color: '#000000',
  },

  /* Download Button on row: No background box, renamed to Download, color black */
  downloadRowBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  downloadRowBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },

  /* Empty state */
  emptyCard: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  emptySub: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    marginTop: 3,
  },

  /* Bottom Download Buttons */
  bottomDownloadContainer: {
    marginTop: 4,
    gap: 8,
  },
  pdfButton: {
    backgroundColor: '#F4C430',
    borderRadius: 6,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  pdfButtonText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  csvButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  csvButtonText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    gap: 10,
  },
  cardHeader: {
    marginBottom: 4,
  },
  cardTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  subjectRow: {
    gap: 4,
    marginBottom: 6,
  },
  subjectInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  subjectName: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  subjectPct: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  subjectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subjectBarBg: {
    flex: 1,
    height: 5,
    backgroundColor: '#F3F4F6',
    borderRadius: 3,
    overflow: 'hidden',
  },
  subjectBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  subjectDetail: {
    fontSize: 10.5,
    fontFamily: FontFamily.medium,
    color: '#6B7280',
    width: 36,
    textAlign: 'right',
  },

  /* Bottom Download Buttons - Matches Marks Card */
  loadingWrap: {
    gap: 12,
  },
  valueText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  valueTextLow: { color: '#B91C1C' },
  valueTextNone: { color: '#6B7280', fontFamily: FontFamily.medium, fontSize: 12 },
  noteText: { fontSize: 12, fontFamily: FontFamily.medium, color: '#6B7280', marginBottom: 10 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 10 },
  summaryText: { fontSize: 12.5, fontFamily: FontFamily.medium, color: '#6B7280' },
  summaryValue: { fontFamily: FontFamily.bold, color: '#111827' },
  disabled: { opacity: 0.5 },
});
