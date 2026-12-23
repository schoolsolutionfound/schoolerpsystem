import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  RefreshControl,
  Alert,
  Modal,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons, Feather } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { useUserStore } from '../../../store/useUserStore';
import { StudentLibrarySkeleton } from './skeletons';
import { fetchMyLibraryApi, type MyLibraryAccount } from '../../../api/library';
import { toLocalYMD } from '../../../utils/localDate';

export interface StudentLibraryViewProps {
  onBack?: () => void;
}

export type LibraryBlock = 'received' | 'fines';

export interface ReceivedBookItem {
  id: string;
  accessionNo: string;
  title: string;
  author: string;
  category: string;
  isbn: string;
  shelfLocation: string;
  issuedDate: string;
  dueDate: string;
  returnedDate?: string;
  status: 'IN_HAND' | 'DUE_SOON' | 'OVERDUE' | 'RETURNED';
  renewCount: number;
  maxRenewals: number;
}

export interface LibraryFineItem {
  id: string;
  fineId: string;
  bookTitle: string;
  accessionNo: string;
  reason: string;
  amount: number;
  status: 'UNPAID' | 'PAID';
  assessedDate: string;
  paidDate?: string;
  receiptNo?: string;
  paymentMode?: string;
}


const LOAN_STATUS_LABEL: Record<ReceivedBookItem['status'], string> = {
  IN_HAND: 'With you',
  DUE_SOON: 'Due soon',
  OVERDUE: 'Overdue',
  RETURNED: 'Returned',
};

const DAY_MS = 24 * 60 * 60 * 1000;

function mapLoans(acct?: MyLibraryAccount): ReceivedBookItem[] {
  const today = toLocalYMD();
  return (acct?.loans || []).map((l) => {
    const due = String(l.dueDate || '').slice(0, 10);
    const returned = l.returnDate ? String(l.returnDate).slice(0, 10) : undefined;
    const st = String(l.status || '').toUpperCase();
    let status: ReceivedBookItem['status'] = 'IN_HAND';
    if (returned || st === 'RETURNED') status = 'RETURNED';
    else if (st === 'OVERDUE' || (due && due < today)) status = 'OVERDUE';
    else if (due && new Date(`${due}T00:00:00`).getTime() - Date.now() <= 3 * DAY_MS) status = 'DUE_SOON';
    return {
      id: l.id,
      accessionNo: l.accessionNumber || '—',
      title: l.bookTitle || 'Book',
      author: '',
      category: '',
      isbn: l.bookIsbn || '',
      shelfLocation: '',
      issuedDate: String(l.issueDate || '').slice(0, 10),
      dueDate: due,
      returnedDate: returned,
      status,
      renewCount: Number(l.renewalCount) || 0,
      maxRenewals: 0,
    };
  });
}

function mapFines(acct?: MyLibraryAccount): LibraryFineItem[] {
  return (acct?.fines || []).map((f) => {
    const st = String(f.status || '').toUpperCase();
    return {
      id: f.id,
      fineId: f.id,
      bookTitle: f.bookTitle || '',
      accessionNo: f.accessionNumber || '',
      reason: f.reason || String(f.fineType || '').replace(/_/g, ' ').toLowerCase(),
      amount: Number(f.amount) || 0,
      status: st === 'PAID' || st === 'WAIVED' ? 'PAID' : 'UNPAID',
      assessedDate: f.createdAt ? toLocalYMD(new Date(f.createdAt)) : '',
    };
  });
}

export const StudentLibraryView: React.FC<StudentLibraryViewProps> = ({ onBack }) => {
  const studentName = useUserStore((s) => s.fullName) || '';
  const rollNoOrUSN = useUserStore((s) => s.rollNoOrUSN) || '';

  const [activeBlock, setActiveBlock] = useState<LibraryBlock>('received');
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);

  // Received Books State
  const [receivedBooks, setReceivedBooks] = useState<ReceivedBookItem[]>([]);
  const [bookSearch, setBookSearch] = useState('');

  // Fines State
  const [fines, setFines] = useState<LibraryFineItem[]>([]);
  const [loadError, setLoadError] = useState('');
  const [fineFilter, setFineFilter] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');

  // Payment & Receipt Modals
  const [payingFine, setPayingFine] = useState<LibraryFineItem | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<LibraryFineItem | null>(null);

  // Loans and fines come from GET /library/me (this screen used to show
  // permanently empty lists).
  const load = useCallback(() => {
    return fetchMyLibraryApi()
      .then((accounts) => {
        const acct = (Array.isArray(accounts) ? accounts : [])[0];
        setReceivedBooks(mapLoans(acct));
        setFines(mapFines(acct));
        setLoadError('');
      })
      .catch((err: any) => setLoadError(err?.message || 'Could not load your library account.'));
  }, []);

  useEffect(() => {
    void load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  // Filtered Received Books (Search by Book name or Book ID)
  const filteredBooks = useMemo(() => {
    let list = receivedBooks;
    if (bookSearch.trim()) {
      const q = bookSearch.toLowerCase().trim();
      list = list.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.accessionNo.toLowerCase().includes(q)
      );
    }
    return list;
  }, [receivedBooks, bookSearch]);

  // Filtered Fines
  const filteredFines = useMemo(() => {
    let list = fines;
    if (fineFilter !== 'ALL') {
      list = list.filter((f) => f.status === fineFilter);
    }
    return list;
  }, [fines, fineFilter]);

  // Renewal Handler
  const handleRequestRenewal = (_book: ReceivedBookItem) => {
    Alert.alert(
      'Renewal Unavailable',
      'Student self-service renewals are not configured. Please contact library staff.'
    );
  };

  // Fine Payment Handler
  const handleConfirmPayFine = (_fine: LibraryFineItem) => {
    setPayingFine(null);
    Alert.alert(
      'Payment Unavailable',
      'Student fine payments are not configured. Please pay through library staff.'
    );
  };

  return (
    <View style={styles.container}>
      {/* 1. Header Bar */}
      <View style={styles.topHeader}>
        <View style={styles.headerLeft}>
          {onBack && (
            <TouchableOpacity
              style={styles.backBtn}
              onPress={onBack}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Feather name="arrow-left" size={20} color="#000000" />
            </TouchableOpacity>
          )}
          <View>
            <Text style={styles.headerTitle}>Library</Text>
          </View>
        </View>

        <View>
          <Text style={styles.headerBadgeText}>{rollNoOrUSN}</Text>
        </View>
      </View>

      {/* 2. Main 2-Block Switcher (1st: Received Books, 2nd: Fines) with ROUND counts */}
      <View style={styles.blockSwitcherWrap}>
        <View style={styles.blockSwitcher}>
          {/* Block 1: Received Books */}
          <TouchableOpacity
            style={[styles.blockTabBtn, activeBlock === 'received' && styles.blockTabBtnActive]}
            onPress={() => setActiveBlock('received')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.blockTabText,
                activeBlock === 'received' && styles.blockTabTextActive,
              ]}
            >
              Received Books
            </Text>
            <View
              style={[
                styles.roundBadge,
                activeBlock === 'received' ? styles.roundBadgeActive : styles.roundBadgeInactive,
              ]}
            >
              <Text
                style={[
                  styles.roundBadgeText,
                  activeBlock === 'received' ? styles.roundBadgeTextActive : styles.roundBadgeTextInactive,
                ]}
              >
                {receivedBooks.length}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Block 2: Fines */}
          <TouchableOpacity
            style={[styles.blockTabBtn, activeBlock === 'fines' && styles.blockTabBtnActive]}
            onPress={() => setActiveBlock('fines')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.blockTabText,
                activeBlock === 'fines' && styles.blockTabTextActive,
              ]}
            >
              Fines
            </Text>
            <View
              style={[
                styles.roundBadge,
                activeBlock === 'fines' ? styles.roundBadgeActive : styles.roundBadgeInactive,
              ]}
            >
              <Text
                style={[
                  styles.roundBadgeText,
                  activeBlock === 'fines' ? styles.roundBadgeTextActive : styles.roundBadgeTextInactive,
                ]}
              >
                {fines.length}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#000000"
            colors={['#000000']}
            progressBackgroundColor="#FFFFFF"
          />
        }
      >
        {refreshing || loading ? (
          <StudentLibrarySkeleton />
        ) : (
          <>
            {/* ======================================================== */}
            {/* BLOCK 1: RECEIVED BOOKS                                   */}
            {/* ======================================================== */}
            {activeBlock === 'received' && (
              <View style={styles.blockContainer}>
                {/* Search Input Bar */}
                <View style={styles.searchRow}>
                  <View style={styles.searchBox}>
                    <Feather name="search" size={16} color="#6B7280" />
                    <TextInput
                      style={styles.searchInput}
                      placeholder="Search by book name or Book ID..."
                      placeholderTextColor="#9CA3AF"
                      value={bookSearch}
                      onChangeText={setBookSearch}
                      returnKeyType="search"
                    />
                    {bookSearch.length > 0 && (
                      <TouchableOpacity
                        onPress={() => setBookSearch('')}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Feather name="x" size={15} color="#9CA3AF" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {/* Received Books List */}
                <View style={styles.listContainer}>
                  {filteredBooks.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <MaterialCommunityIcons name="book-open-page-variant-outline" size={40} color="#9CA3AF" />
                      <Text style={styles.emptyTitle}>{loadError ? 'Could not load library' : 'No books issued'}</Text>
                      <Text style={styles.emptySub}>{loadError || 'Books issued to you by the library will appear here.'}</Text>
                    </View>
                  ) : (
                    filteredBooks.map((book) => (
                      <View key={book.id} style={styles.card}>
                        {/* Book Name */}
                        <Text style={styles.bookTitle}>{book.title}</Text>

                        {/* Book ID */}
                        <View style={styles.bookMetaRow}>
                          <Text style={styles.bookMetaText}>
                            <Text style={styles.bookMetaLabel}>Book ID: </Text>
                            <Text style={styles.bookMetaVal}>{book.accessionNo}</Text>
                          </Text>
                          <Text style={styles.bookMetaText}>
                            <Text style={styles.bookMetaLabel}>Issued: </Text>
                            <Text style={styles.bookMetaVal}>{book.issuedDate || '-'}</Text>
                          </Text>
                          <Text style={styles.bookMetaText}>
                            <Text style={styles.bookMetaLabel}>Status: </Text>
                            <Text style={styles.bookMetaVal}>{LOAN_STATUS_LABEL[book.status]}</Text>
                          </Text>
                        </View>

                        {/* Action Row */}
                        <View style={styles.cardFooterRow}>
                          <Text style={styles.bookMetaText}>
                            <Text style={styles.bookMetaLabel}>{book.status === 'RETURNED' ? 'Returned: ' : 'Due Date: '}</Text>
                            <Text style={styles.bookMetaVal}>{(book.status === 'RETURNED' && book.returnedDate) || book.dueDate}</Text>
                          </Text>

                          {book.status !== 'RETURNED' && (
                            <TouchableOpacity
                              style={styles.payBtn}
                              onPress={() => handleRequestRenewal(book)}
                              activeOpacity={0.8}
                            >
                              <Text style={styles.payBtnText}>Renewal</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    ))
                  )}
                </View>
              </View>
            )}

            {/* ======================================================== */}
            {/* BLOCK 2: FINES                                           */}
            {/* ======================================================== */}
            {activeBlock === 'fines' && (
              <View style={styles.blockContainer}>
                {/* Filter Pills for Fines */}
                <View style={styles.filterRow}>
                  <TouchableOpacity
                    style={[styles.filterChip, fineFilter === 'ALL' && styles.filterChipActive]}
                    onPress={() => setFineFilter('ALL')}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.filterChipText, fineFilter === 'ALL' && styles.filterChipTextActive]}>
                      All ({fines.length})
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.filterChip, fineFilter === 'UNPAID' && styles.filterChipActive]}
                    onPress={() => setFineFilter('UNPAID')}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.filterChipText, fineFilter === 'UNPAID' && styles.filterChipTextActive]}>
                      Unpaid ({fines.filter((f) => f.status === 'UNPAID').length})
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.filterChip, fineFilter === 'PAID' && styles.filterChipActive]}
                    onPress={() => setFineFilter('PAID')}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.filterChipText, fineFilter === 'PAID' && styles.filterChipTextActive]}>
                      Paid ({fines.filter((f) => f.status === 'PAID').length})
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Fines List */}
                <View style={styles.listContainer}>
                  {filteredFines.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <MaterialCommunityIcons name="cash-check" size={40} color="#9CA3AF" />
                      <Text style={styles.emptyTitle}>{loadError ? 'Could not load library' : 'No fines'}</Text>
                      <Text style={styles.emptySub}>{loadError || 'Library fines are paid at the library desk.'}</Text>
                    </View>
                  ) : (
                    filteredFines.map((fine) => {
                      const isUnpaid = fine.status === 'UNPAID';

                      return (
                        <View key={fine.id} style={styles.card}>
                          {/* Top Fine Row */}
                          <View style={styles.cardHeaderRow}>
                            <Text style={styles.fineIdText}>{fine.fineId}</Text>
                            <Text style={styles.statusText}>{isUnpaid ? 'UNPAID' : 'PAID'}</Text>
                          </View>

                          {/* Fine Details */}
                          <View style={styles.fineDetailCol}>
                            <Text style={styles.cardTitle}>{fine.bookTitle}</Text>
                            <Text style={styles.cardAuthor}>Book ID: {fine.accessionNo}</Text>
                            <Text style={styles.fineReasonText}>{fine.reason}</Text>
                          </View>

                          {/* Dates Grid */}
                          <View style={styles.datesGrid}>
                            <View style={styles.dateCol}>
                              <Text style={styles.dateLbl}>DATE</Text>
                              <Text style={styles.dateVal}>{fine.assessedDate}</Text>
                            </View>

                            {fine.paidDate ? (
                              <View style={styles.dateCol}>
                                <Text style={styles.dateLbl}>PAID DATE</Text>
                                <Text style={styles.dateVal}>{fine.paidDate}</Text>
                              </View>
                            ) : null}

                            {fine.paymentMode ? (
                              <View style={styles.dateCol}>
                                <Text style={styles.dateLbl}>MODE</Text>
                                <Text style={styles.dateVal}>{fine.paymentMode}</Text>
                              </View>
                            ) : null}
                          </View>

                          {/* Fine Action Row */}
                          <View style={styles.cardFooterRow}>
                            <Text style={styles.isbnText}>
                              {fine.receiptNo ? `Receipt: ${fine.receiptNo}` : 'Penalty Active'}
                            </Text>

                            {isUnpaid ? (
                              <TouchableOpacity
                                style={styles.payBtn}
                                onPress={() => setPayingFine(fine)}
                                activeOpacity={0.8}
                              >
                                <Text style={styles.payBtnText}>Pay Fine</Text>
                              </TouchableOpacity>
                            ) : (
                              <TouchableOpacity
                                style={styles.receiptBtn}
                                onPress={() => setSelectedReceipt(fine)}
                                activeOpacity={0.8}
                              >
                                <Feather name="file-text" size={13} color="#000000" />
                                <Text style={styles.receiptBtnText}>View Receipt</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* ======================================================== */}
      {/* MODAL 1: PAY FINE CONFIRMATION                            */}
      {/* ======================================================== */}
      {payingFine && (
        <Modal transparent animationType="fade" visible={!!payingFine} onRequestClose={() => setPayingFine(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Clear Library Fine</Text>
                <TouchableOpacity onPress={() => setPayingFine(null)} hitSlop={10}>
                  <Feather name="x" size={20} color="#000000" />
                </TouchableOpacity>
              </View>

              <View style={styles.modalSummaryBox}>
                <Text style={styles.modalSummaryLabel}>FINE ID</Text>
                <Text style={styles.modalSummaryVal}>{payingFine.fineId}</Text>

                <View style={styles.modalDivider} />

                <Text style={styles.modalSummaryLabel}>BOOK TITLE</Text>
                <Text style={styles.modalSummaryVal}>{payingFine.bookTitle}</Text>

                <View style={styles.modalDivider} />

                <Text style={styles.modalSummaryLabel}>REASON</Text>
                <Text style={styles.modalSummaryVal}>{payingFine.reason}</Text>

                <View style={styles.modalDivider} />

                <View style={styles.modalAmountRow}>
                  <Text style={styles.modalAmountTotalLabel}>Total Amount Due</Text>
                  <Text style={styles.modalAmountTotalVal}>₹{payingFine.amount}</Text>
                </View>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setPayingFine(null)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalPayBtn}
                  onPress={() => handleConfirmPayFine(payingFine)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.modalPayText}>Confirm Payment (₹{payingFine.amount})</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: RECEIPT DETAILS                                  */}
      {/* ======================================================== */}
      {selectedReceipt && (
        <Modal
          transparent
          animationType="fade"
          visible={!!selectedReceipt}
          onRequestClose={() => setSelectedReceipt(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={styles.receiptHeaderLeft}>
                  <MaterialCommunityIcons name="check-decagram" size={20} color="#15803D" />
                  <Text style={styles.modalTitle}>Library Fine Receipt</Text>
                </View>
                <TouchableOpacity onPress={() => setSelectedReceipt(null)} hitSlop={10}>
                  <Feather name="x" size={20} color="#000000" />
                </TouchableOpacity>
              </View>

              <View style={styles.modalSummaryBox}>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Receipt Number</Text>
                  <Text style={styles.receiptVal}>{selectedReceipt.receiptNo || 'N/A'}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Payment Date</Text>
                  <Text style={styles.receiptVal}>{selectedReceipt.paidDate || 'N/A'}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Student Name</Text>
                  <Text style={styles.receiptVal}>{studentName}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Roll No / USN</Text>
                  <Text style={styles.receiptVal}>{rollNoOrUSN}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Book Title</Text>
                  <Text style={styles.receiptVal} numberOfLines={1}>
                    {selectedReceipt.bookTitle}
                  </Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Payment Mode</Text>
                  <Text style={styles.receiptVal}>{selectedReceipt.paymentMode || 'Online'}</Text>
                </View>

                <View style={styles.modalDivider} />

                <View style={styles.modalAmountRow}>
                  <Text style={styles.modalAmountTotalLabel}>Amount Paid</Text>
                  <Text style={[styles.modalAmountTotalVal, { color: '#15803D' }]}>
                    ₹{selectedReceipt.amount}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.modalCloseReceiptBtn}
                onPress={() => setSelectedReceipt(null)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCloseReceiptText}>Close Receipt</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: FontFamily.bold,
    color: '#000000',
    letterSpacing: -0.3,
  },
  headerBadgeText: {
    fontSize: 12,
    fontFamily: FontFamily.semibold,
    color: '#111827',
  },

  /* 2-Block Switcher */
  blockSwitcherWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  blockSwitcher: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: 5,
    padding: 4,
    gap: 4,
  },
  blockTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 5,
  },
  blockTabBtnActive: {
    backgroundColor: '#F4C430',
  },
  blockTabText: {
    fontSize: 13,
    fontFamily: FontFamily.semibold,
    color: '#6B7280',
  },
  blockTabTextActive: {
    color: '#000000',
    fontFamily: FontFamily.bold,
  },

  /* Round Badges for Tab Counts */
  roundBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 5,
    paddingHorizontal: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  roundBadgeActive: {
    backgroundColor: '#000000',
  },
  roundBadgeInactive: {
    backgroundColor: '#E5E7EB',
  },
  roundBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textAlign: 'center',
    includeFontPadding: false,
  },
  roundBadgeTextActive: {
    color: '#FFFFFF',
  },
  roundBadgeTextInactive: {
    color: '#374151',
  },

  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 110,
  },
  blockContainer: {
    gap: 12,
  },

  /* Search */
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: '#000000',
  },

  /* Filter Pills */
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 5,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  filterChipActive: {
    backgroundColor: '#000000',
    borderColor: '#000000',
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#4B5563',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
  },

  /* Cards */
  listContainer: {
    gap: 10,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    gap: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  bookTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#000000',
    lineHeight: 20,
  },
  bookMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  bookMetaText: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#000000',
  },
  bookMetaLabel: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#6B7280',
  },
  bookMetaVal: {
    fontSize: 12,
    fontFamily: FontFamily.semibold,
    color: '#000000',
  },

  /* Fine Specific Styles */
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  fineIdText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  statusText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#000000',
    letterSpacing: 0.4,
  },

  cardTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#000000',
    lineHeight: 20,
  },
  cardAuthor: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#000000',
  },

  fineDetailCol: {
    gap: 2,
  },
  fineReasonText: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#000000',
    marginTop: 2,
  },
  datesGrid: {
    flexDirection: 'row',
    backgroundColor: '#F9FAFB',
    borderRadius: 5,
    padding: 8,
    gap: 8,
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  dateCol: {
    flex: 1,
  },
  dateLbl: {
    fontSize: 9,
    fontFamily: FontFamily.semibold,
    color: '#000000',
    letterSpacing: 0.3,
    marginBottom: 2,
  },
  dateVal: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: '#000000',
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  isbnText: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#000000',
  },
  payBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F4C430',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 5,
  },
  payBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  receiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
  },
  receiptBtnText: {
    fontSize: 11,
    fontFamily: FontFamily.semibold,
    color: '#000000',
  },

  /* Empty State */
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    backgroundColor: '#F9FAFB',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  emptySub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    textAlign: 'center',
    paddingHorizontal: 20,
  },

  /* Modals */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    padding: 20,
    gap: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  receiptHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  modalSummaryBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    gap: 8,
  },
  modalSummaryLabel: {
    fontSize: 10,
    fontFamily: FontFamily.semibold,
    color: '#6B7280',
    letterSpacing: 0.3,
  },
  modalSummaryVal: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    color: '#111827',
  },
  modalDivider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 4,
  },
  modalAmountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 4,
  },
  modalAmountTotalLabel: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  modalAmountTotalVal: {
    fontSize: 18,
    fontFamily: FontFamily.bold,
    color: '#DC2626',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 5,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 13,
    fontFamily: FontFamily.semibold,
    color: '#4B5563',
  },
  modalPayBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: 5,
    backgroundColor: '#F4C430',
    alignItems: 'center',
  },
  modalPayText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#000000',
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  receiptLabel: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
  },
  receiptVal: {
    fontSize: 12,
    fontFamily: FontFamily.semibold,
    color: '#111827',
  },
  modalCloseReceiptBtn: {
    paddingVertical: 12,
    borderRadius: 5,
    backgroundColor: '#000000',
    alignItems: 'center',
  },
  modalCloseReceiptText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
});
