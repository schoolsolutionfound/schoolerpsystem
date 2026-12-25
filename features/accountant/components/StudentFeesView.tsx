/**
 * @file StudentFeesView.tsx
 * @description Dedicated Student Fee Management screen: Paid vs Unpaid student fees, class dropdown filter, 1-tap collection & parent reminders.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { useFinanceStore } from '../store/useFinanceStore';
import { ReasonModal } from '../../shared/components/fees/feeUi';
import { IncomeRecord, PaymentMethod } from '../types/finance';
import { formatINR } from '../utils/financeUtils';
import { showAlert } from '../../shared/utils/showAlert';
import { sharedFinanceStyles } from './financeStyles';
import { FeeDuesView } from '../../shared/components/fees/FeeDuesView';
import { StudentLedgerModal, feePermissionsFor } from '../../shared/components/fees/StudentLedgerModal';
import { StudentPickerModal } from '../../shared/components/fees/StudentPickerModal';
import { FeeFormModal } from '../../shared/components/fees/FeeFormModal';
import type { FeeStudent } from '../../../api/fees';
import { ReceiptEditModal } from './ReceiptEditModal';
import { useUserStore } from '../../../store/useUserStore';
import { fetchClassSectionsApi } from '../../../api/academics';
import { generateStudentFeeReceiptPdf } from '../utils/financePdfGenerator';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
  unknown: 'Not recorded',
};

const methodLabel = (m: PaymentMethod) => METHOD_LABELS[m] || m.toUpperCase();

export const StudentFeesView: React.FC = () => {
  const incomeRecords = useFinanceStore((s) => s.incomeRecords);
  const loadFees = useFinanceStore((s) => s.loadFees);
  const bumpRefresh = useFinanceStore((s) => s.bumpRefresh);
  const deleteIncome = useFinanceStore((s) => s.deleteIncome);
  const feeTotals = useFinanceStore((s) => s.feeTotals);
  const refreshTick = useFinanceStore((s) => s.refreshTick);
  const userRole = useUserStore((s) => s.userRole);
  const [cancelTarget, setCancelTarget] = useState<IncomeRecord | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'paid'>('unpaid');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [classOpen, setClassOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [classes, setClasses] = useState<string[]>(['all']);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  useEffect(() => {
    fetchClassSectionsApi().then((sections) => {
      const names = sections.map((s: any) => s.name || s.label).filter(Boolean);
      setClasses(['all', ...names]);
    }).catch(() => {});
  }, []);

  // Receipt Modal
  const [selectedReceipt, setSelectedReceipt] = useState<IncomeRecord | null>(null);

  const handleDownloadReceiptPdf = async () => {
    if (!selectedReceipt || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await generateStudentFeeReceiptPdf(selectedReceipt);
    } catch (err: any) {
      Alert.alert('Download Failed', err?.message || 'Could not generate fee receipt PDF.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const [editingItem, setEditingItem] = useState<IncomeRecord | null>(null);

  // Assign a fee to one student, or open any student's ledger.
  const [picking, setPicking] = useState<'fee' | 'ledger' | null>(null);
  const [feeStudent, setFeeStudent] = useState<FeeStudent | null>(null);
  const [ledgerStudent, setLedgerStudent] = useState<FeeStudent | null>(null);

  const refresh = async () => {
    await loadFees();
    bumpRefresh();
  };

  const studentRecords = incomeRecords.filter((r) => !r.otherIncome);

  const filtered = studentRecords.filter((item) => {
    if (statusFilter === 'paid' && item.status !== 'paid') return false;
    if (statusFilter === 'unpaid' && item.status === 'paid') return false;
    if (classFilter !== 'all' && item.classSection !== classFilter) return false;

    const q = searchQuery.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.payerName.toLowerCase().includes(q) ||
      (item.rollNo && item.rollNo.toLowerCase().includes(q))
    );
  });

  const totalCollected = studentRecords
    .filter((r) => r.status === 'paid')
    .reduce((sum, r) => sum + r.amount, 0);

  return (
    <View style={sharedFinanceStyles.container}>
      <View style={sharedFinanceStyles.pageHeader}>
        <Text style={sharedFinanceStyles.pageTitle}>Student Fees</Text>
      </View>

      <View style={styles.actionRow}>
        <TouchableOpacity style={[styles.actionBtn, styles.actionBtnPrimary]} onPress={() => setPicking('fee')} activeOpacity={0.85}>
          <Text style={styles.actionBtnText}>Add Student Fee</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionBtn} onPress={() => setPicking('ledger')} activeOpacity={0.85}>
          <Text style={styles.actionBtnText}>Find Student</Text>
        </TouchableOpacity>
      </View>

      {/* KPI Banner */}
      <View style={styles.kpiBanner}>
        <View style={styles.kpiCol}>
          <Text style={styles.kpiLabel}>Collected Fees</Text>
          <Text style={[styles.kpiVal, { color: '#B8860B' }]}>{formatINR(totalCollected)}</Text>
          <Text style={styles.kpiSub}>{studentRecords.filter((r) => r.status === 'paid').length} Paid Invoices</Text>
        </View>
        <View style={styles.kpiDivider} />
        <View style={styles.kpiCol}>
          <Text style={styles.kpiLabel}>Unpaid / Overdue</Text>
          <Text style={[styles.kpiVal, { color: '#DC3545' }]}>{feeTotals ? formatINR(feeTotals.pending) : '—'}</Text>
          <Text style={styles.kpiSub}>{feeTotals ? `${formatINR(feeTotals.overdue)} overdue` : ''}</Text>
        </View>
      </View>

      {/* Main Status Toggle (Unpaid vs Paid vs All) */}
      <View style={styles.tabToggleRow}>
        <TouchableOpacity
          style={[styles.tabToggleBtn, statusFilter === 'unpaid' && styles.tabToggleActiveUnpaid]}
          onPress={() => setStatusFilter('unpaid')}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons
            name="clock-alert-outline"
            size={15}
            color={statusFilter === 'unpaid' ? '#171717' : '#6B6B6B'}
          />
          <Text
            numberOfLines={1}
            style={[styles.tabToggleText, statusFilter === 'unpaid' && styles.tabToggleTextActive]}
          >
            Unpaid
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabToggleBtn, statusFilter === 'paid' && styles.tabToggleActivePaid]}
          onPress={() => setStatusFilter('paid')}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons
            name="check-circle-outline"
            size={15}
            color={statusFilter === 'paid' ? '#171717' : '#6B6B6B'}
          />
          <Text
            numberOfLines={1}
            style={[styles.tabToggleText, statusFilter === 'paid' && styles.tabToggleTextActive]}
          >
            Paid ({studentRecords.filter((r) => r.status === 'paid').length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabToggleBtn, statusFilter === 'all' && styles.tabToggleActiveAll]}
          onPress={() => setStatusFilter('all')}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons
            name="format-list-bulleted"
            size={15}
            color={statusFilter === 'all' ? '#171717' : '#6B6B6B'}
          />
          <Text
            numberOfLines={1}
            style={[styles.tabToggleText, statusFilter === 'all' && styles.tabToggleTextActive]}
          >
            Receipts ({studentRecords.length})
          </Text>
        </TouchableOpacity>
      </View>

      {statusFilter === 'unpaid' ? (
        // Balances live in the server's fee ledger, not in the receipts list.
        <FeeDuesView permissions={feePermissionsFor(String(userRole))} refreshKey={refreshTick} onChanged={loadFees} />
      ) : (
      <>
      {/* Search Bar */}
      <View style={styles.searchBox}>
        <MaterialCommunityIcons name="magnify" size={18} color="#6B6B6B" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search student name, roll no, or fee title..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholderTextColor="#9A9A9A"
        />
      </View>

      {/* Class Section Dropdown + Result Count */}
      <View style={styles.filterRow}>
        <View style={styles.dropdownWrap}>
          <TouchableOpacity
            style={styles.dropdownBtn}
            onPress={() => setClassOpen((o) => !o)}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="school-outline" size={16} color="#171717" />
            <Text style={styles.dropdownText} numberOfLines={1}>
              {classFilter === 'all' ? 'All Classes' : classFilter}
            </Text>
            <MaterialCommunityIcons
              name={classOpen ? 'chevron-up' : 'chevron-down'}
              size={16}
              color="#6B6B6B"
            />
          </TouchableOpacity>

          {classOpen && (
            <View style={styles.dropdownMenu}>
              {classes.map((cls) => {
                const active = classFilter === cls;
                return (
                  <TouchableOpacity
                    key={cls}
                    style={[styles.dropdownItem, active && styles.dropdownItemActive]}
                    onPress={() => {
                      setClassFilter(cls);
                      setClassOpen(false);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.dropdownItemText, active && styles.dropdownItemTextActive]}>
                      {cls === 'all' ? 'All Classes' : cls}
                    </Text>
                    {active && <MaterialCommunityIcons name="check" size={14} color="#B8860B" />}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>

        <Text style={styles.resultCount}>
          {filtered.length} {filtered.length === 1 ? 'invoice' : 'invoices'}
        </Text>
      </View>

      {/* List */}
      <ScrollView style={sharedFinanceStyles.listContainer} showsVerticalScrollIndicator={false}>
        {filtered.length === 0 ? (
          <View style={sharedFinanceStyles.emptyState}>
            <MaterialCommunityIcons name="school" size={48} color="#9A9A9A" />
            <Text style={sharedFinanceStyles.emptyTitle}>No Student Records Found</Text>
            <Text style={sharedFinanceStyles.emptySubtitle}>No fees match the selected filter criteria.</Text>
          </View>
        ) : (
          filtered.map((item) => {
            const isPaid = item.status === 'paid';

            return (
              <View key={item.id} style={styles.feeCard}>
                {/* Header: Title + student | Amount + status */}
                <View style={styles.feeHeaderRow}>
                  <View style={styles.feeHeaderLeft}>
                    <Text style={styles.feeTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.feeSub} numberOfLines={1}>
                      Student: <Text style={styles.feeSubBold}>{item.payerName}</Text>
                      {item.rollNo ? ` (${item.rollNo})` : ''}
                      {item.classSection ? ` • ${item.classSection}` : ''}
                    </Text>
                  </View>
                  <View style={styles.feeHeaderRight}>
                    <Text
                      style={[styles.feeAmount, isPaid ? styles.feeAmountPaid : styles.feeAmountDue]}
                    >
                      {formatINR(item.amount)}
                    </Text>
                    <View
                      style={[styles.feeStatusBadge, isPaid ? styles.feeBadgeGreen : styles.feeBadgeRed]}
                    >
                      <Text
                        style={[
                          styles.feeStatusText,
                          isPaid ? styles.feeStatusTextGreen : styles.feeStatusTextRed,
                        ]}
                      >
                        {item.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Meta row with icons */}
                <View style={styles.feeMetaRow}>
                  <View style={styles.feeMetaItem}>
                    <MaterialCommunityIcons name="calendar-outline" size={13} color="#6B7280" />
                    <Text style={styles.feeMetaText}>
                      {isPaid ? item.paymentDate : `Due ${item.paymentDate}`}
                    </Text>
                  </View>
                  <View style={styles.feeMetaItem}>
                    <MaterialCommunityIcons name="cash-multiple" size={13} color="#6B7280" />
                    <Text style={styles.feeMetaText}>
                      {isPaid ? methodLabel(item.paymentMethod) : 'Unpaid'}
                    </Text>
                  </View>
                  <View style={styles.feeMetaItem}>
                    <MaterialCommunityIcons name="file-document-outline" size={13} color="#6B7280" />
                    <Text style={styles.feeMetaText}>{item.receiptNo || '—'}</Text>
                  </View>
                </View>

                {/* Action footer */}
                <View style={styles.feeActionRow}>
                  {isPaid && item.receiptNo && item.paymentDate && item.paymentMethod !== 'unknown' && (
                    <TouchableOpacity
                      style={styles.feeActionBtn}
                      onPress={() => setSelectedReceipt(item)}
                    >
                      <MaterialCommunityIcons name="file-document-outline" size={15} color="#171717" />
                      <Text style={styles.feeActionBtnText}>Receipt</Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity style={styles.feeActionBtn} onPress={() => setEditingItem(item)}>
                    <MaterialCommunityIcons name="pencil-outline" size={15} color="#171717" />
                  </TouchableOpacity>

                  {/* Online payments are reversed with a refund, not cancelled. */}
                  {!item.online ? (
                    <TouchableOpacity
                      style={[styles.feeActionBtn, styles.feeActionBtnDanger]}
                      accessibilityLabel="Cancel receipt"
                      onPress={() => setCancelTarget(item)}
                    >
                      <MaterialCommunityIcons name="trash-can-outline" size={15} color="#DC2626" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
      </>
      )}

      {/* ── Official Fee Receipt Modal ── */}
      {selectedReceipt && (
        <Modal visible={!!selectedReceipt} transparent animationType="fade">
          <View style={sharedFinanceStyles.modalOverlay}>
            <View style={sharedFinanceStyles.documentContent}>
              <View style={sharedFinanceStyles.documentHeader}>
                <MaterialCommunityIcons name="school" size={32} color="#FDC836" />
                <Text style={sharedFinanceStyles.documentSchoolName}>{useUserStore.getState().institutionName || 'School'}</Text>
                <Text style={sharedFinanceStyles.documentSubHeader}>Official Fee Receipt</Text>
              </View>

              <View style={sharedFinanceStyles.documentDivider} />

              <View style={sharedFinanceStyles.documentBody}>
                <View style={sharedFinanceStyles.documentRow}>
                  <Text style={sharedFinanceStyles.documentLabel}>Receipt No:</Text>
                  <Text style={sharedFinanceStyles.documentVal}>{selectedReceipt.receiptNo || '—'}</Text>
                </View>
                <View style={sharedFinanceStyles.documentRow}>
                  <Text style={sharedFinanceStyles.documentLabel}>Payer / Student:</Text>
                  <Text style={sharedFinanceStyles.documentVal}>{selectedReceipt.payerName}</Text>
                </View>
                <View style={sharedFinanceStyles.documentRow}>
                  <Text style={sharedFinanceStyles.documentLabel}>Class & Section:</Text>
                  <Text style={sharedFinanceStyles.documentVal}>{selectedReceipt.classSection || 'General'}</Text>
                </View>
                <View style={sharedFinanceStyles.documentRow}>
                  <Text style={sharedFinanceStyles.documentLabel}>Date Paid:</Text>
                  <Text style={sharedFinanceStyles.documentVal}>{selectedReceipt.paymentDate}</Text>
                </View>
                <View style={sharedFinanceStyles.documentRow}>
                  <Text style={sharedFinanceStyles.documentLabel}>Payment Method:</Text>
                  <Text style={sharedFinanceStyles.documentVal}>{methodLabel(selectedReceipt.paymentMethod)}</Text>
                </View>

                <View style={[sharedFinanceStyles.documentTotalBox, { backgroundColor: '#DCFCE7' }]}>
                  <Text style={sharedFinanceStyles.documentTotalLabel}>Total Paid Amount</Text>
                  <Text style={[sharedFinanceStyles.documentTotalVal, { color: '#16A34A' }]}>
                    {formatINR(selectedReceipt.amount)}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                <TouchableOpacity
                  style={[sharedFinanceStyles.closeDocumentBtn, { flex: 1, backgroundColor: '#FDC836', opacity: isGeneratingPdf ? 0.7 : 1 }]}
                  onPress={handleDownloadReceiptPdf}
                  disabled={isGeneratingPdf}
                >
                  {isGeneratingPdf ? (
                    <ActivityIndicator size="small" color="#111827" />
                  ) : (
                    <MaterialCommunityIcons name="download" size={16} color="#111827" />
                  )}
                  <Text style={sharedFinanceStyles.closeDocumentBtnText}>
                    {isGeneratingPdf ? 'Generating...' : 'Download PDF'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity style={[sharedFinanceStyles.closeDocumentBtn, { flex: 1, backgroundColor: '#FAF8F5' }]} onPress={() => setSelectedReceipt(null)}>
                  <Text style={sharedFinanceStyles.closeDocumentBtnText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {editingItem ? (
        <ReceiptEditModal key={editingItem.id} record={editingItem} onClose={() => setEditingItem(null)} />
      ) : null}

      {picking ? (
        <StudentPickerModal
          title={picking === 'fee' ? 'Add a fee for which student?' : 'Find a student'}
          onClose={() => setPicking(null)}
          onPick={(student) => {
            if (picking === 'fee') setFeeStudent(student);
            else setLedgerStudent(student);
            setPicking(null);
          }}
        />
      ) : null}
      {feeStudent ? (
        <FeeFormModal
          editing="new"
          forStudent={feeStudent}
          onClose={() => setFeeStudent(null)}
          onSaved={async () => {
            const name = feeStudent.fullName;
            setFeeStudent(null);
            await refresh();
            showAlert('Fee Added', `The fee was added for ${name} only.`);
          }}
        />
      ) : null}
      <StudentLedgerModal
        visible={!!ledgerStudent}
        studentId={ledgerStudent?.id || null}
        studentName={ledgerStudent?.fullName}
        permissions={feePermissionsFor(String(userRole))}
        onClose={() => setLedgerStudent(null)}
        onChanged={() => void refresh()}
      />
      <ReasonModal
        visible={!!cancelTarget}
        title="Cancel receipt?"
        message={
          cancelTarget?.otherIncome
            ? `${cancelTarget.receiptNo || 'This entry'} stays on record as cancelled and no longer counts as income.`
            : `${cancelTarget?.receiptNo || 'This receipt'} stays on record as cancelled, and the fees it paid become due again.`
        }
        confirmLabel="Cancel receipt"
        destructive
        onCancel={() => setCancelTarget(null)}
        onConfirm={async (reason) => {
          if (!cancelTarget) return;
          try {
            await deleteIncome(cancelTarget.id, reason);
            setCancelTarget(null);
          } catch (err: any) {
            showAlert('Not Cancelled', err?.message || 'Could not cancel this receipt. Please try again.');
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  actionRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  actionBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    backgroundColor: '#FFFFFF',
  },
  actionBtnPrimary: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  actionBtnText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#111827' },
  kpiBanner: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    padding: 16,
    marginBottom: 12,
  },
  kpiCol: { flex: 1, alignItems: 'center' },
  kpiDivider: { width: 1, backgroundColor: '#F3EFE8', marginVertical: 2 },
  kpiLabel: { fontSize: 10, color: '#6B7280', fontFamily: FontFamily.bold, textTransform: 'uppercase' },
  kpiVal: { fontSize: 18, fontFamily: FontFamily.bold, marginVertical: 3 },
  kpiSub: { fontSize: 10, fontFamily: FontFamily.regular, color: '#9CA3AF' },

  tabToggleRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  tabToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F3EFE8',
    gap: 4,
    overflow: 'hidden',
  },
  tabToggleActiveUnpaid: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  tabToggleActivePaid: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  tabToggleActiveAll: { backgroundColor: '#FDC836', borderColor: '#FDC836' },
  tabToggleText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#6B6B6B',
    flexShrink: 1,
  },
  tabToggleTextActive: { color: '#171717' },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    height: 42,
    marginBottom: 10,
  },
  searchInput: { flex: 1, marginLeft: 6, fontSize: 12, fontFamily: FontFamily.regular, color: '#171717' },

  // Class filter dropdown
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  dropdownWrap: { flex: 1, position: 'relative', zIndex: 20 },
  dropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F3EFE8',
    borderRadius: 5,
    paddingHorizontal: 12,
    height: 42,
  },
  dropdownText: { flex: 1, fontSize: 13, fontFamily: FontFamily.bold, color: '#171717' },
  dropdownMenu: {
    position: 'absolute',
    top: 46,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F3EFE8',
    borderRadius: 5,
    paddingVertical: 4,
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
    zIndex: 30,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dropdownItemActive: { backgroundColor: '#FFF4C7' },
  dropdownItemText: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#171717' },
  dropdownItemTextActive: { fontFamily: FontFamily.bold, color: '#171717' },
  resultCount: { fontSize: 11, fontFamily: FontFamily.bold, color: '#6B6B6B' },

  // Fee list card (librarian list-card language)
  feeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  feeHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  feeHeaderLeft: { flex: 1, gap: 2 },
  feeHeaderRight: { alignItems: 'flex-end', gap: 4 },
  feeTitle: { fontSize: 14, fontFamily: FontFamily.bold, color: '#171717' },
  feeSub: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280' },
  feeSubBold: { fontFamily: FontFamily.bold, color: '#171717' },
  feeAmount: { fontSize: 18, fontFamily: FontFamily.bold },
  feeAmountPaid: { color: '#16A34A' },
  feeAmountDue: { color: '#DC3545' },
  feeStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    borderWidth: 1,
  },
  feeBadgeGreen: { backgroundColor: '#D1FAE5', borderColor: '#026440' },
  feeBadgeRed: { backgroundColor: '#FEE2E2', borderColor: '#FECACA' },
  feeStatusText: { fontSize: 10, fontFamily: FontFamily.bold },
  feeStatusTextGreen: { color: '#026440' },
  feeStatusTextRed: { color: '#DC2626' },
  feeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
    paddingTop: 4,
  },
  feeMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  feeMetaText: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280' },
  feeActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  feeActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    backgroundColor: '#FFFFFF',
  },
  feeActionBtnText: { fontSize: 12, fontFamily: FontFamily.bold, color: '#171717' },
  feeActionBtnDanger: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
});
