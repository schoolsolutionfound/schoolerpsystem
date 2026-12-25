import React, { useState } from 'react';
import { View } from 'react-native';
import { formatRupees } from '../../../api/fees';
import { ReasonModal } from '../../shared/components/fees/feeUi';
import { ButtonRow, DetailSheet, MoneyButton, afterClose, dayLabel } from '../../shared/components/fees/moneyUi';
import { showAlert } from '../../shared/utils/showAlert';
import { useFinanceStore } from '../store/useFinanceStore';
import type { IncomeRecord } from '../types/finance';
import { generateStudentFeeReceiptPdf } from '../utils/financePdfGenerator';
import { getIncomeCategoryLabel, paymentMethodLabel } from '../utils/financeUtils';
import { ReceiptEditModal } from './ReceiptEditModal';

/** One receipt or income entry: details, PDF, edit and cancel. Mount it only while open. */
export function IncomeDetailSheet({ record, onClose }: { record: IncomeRecord; onClose: () => void }) {
  const deleteIncome = useFinanceStore((s) => s.deleteIncome);
  const [view, setView] = useState<'details' | 'none' | 'edit' | 'cancel'>('details');
  const [printing, setPrinting] = useState(false);

  const go = (next: 'edit' | 'cancel') => {
    setView('none');
    afterClose(() => setView(next));
  };

  const download = async () => {
    setPrinting(true);
    try {
      await generateStudentFeeReceiptPdf(record);
    } catch (e: any) {
      showAlert('PDF Not Created', e?.message || 'Could not create the receipt. Please try again.');
    } finally {
      setPrinting(false);
    }
  };

  if (view === 'edit') return <ReceiptEditModal record={record} onClose={onClose} />;
  if (view === 'cancel') {
    return (
      <ReasonModal
        visible
        title="Cancel receipt?"
        message={
          record.otherIncome
            ? `${record.receiptNo || 'This entry'} stays on record as cancelled and no longer counts as income.`
            : `${record.receiptNo || 'This receipt'} stays on record as cancelled, and the fees it paid become due again.`
        }
        confirmLabel="Cancel receipt"
        destructive
        onCancel={onClose}
        onConfirm={async (reason) => {
          try {
            await deleteIncome(record.id, reason);
            onClose();
          } catch (e: any) {
            showAlert('Not Cancelled', e?.message || 'Could not cancel this receipt. Please try again.');
          }
        }}
      />
    );
  }
  if (view === 'none') return null;

  const parts = record.parts && record.parts.length > 1 ? record.parts : null;
  return (
    <DetailSheet
      label="Received from"
      title={record.payerName}
      amount={formatRupees(record.amount)}
      onClose={onClose}
      rows={[
        ...(parts
          ? parts.map((p) => ({ label: p.title || getIncomeCategoryLabel(p.category), value: formatRupees(p.amount) }))
          : [{ label: 'For', value: record.title }]),
        { label: 'Type', value: parts ? '' : getIncomeCategoryLabel(record.parts?.[0]?.category ?? record.category) },
        { label: 'Class', value: record.classSection },
        { label: 'Admission no.', value: record.rollNo },
        { label: 'Date', value: dayLabel(record.paymentDate) },
        { label: 'Method', value: record.online ? 'Online' : paymentMethodLabel(record.paymentMethod) },
        { label: record.otherIncome ? 'Voucher no.' : 'Receipt no.', value: record.receiptNo },
        { label: 'Notes', value: record.notes },
        { label: 'Status', value: 'Paid', tone: 'green' },
      ]}
    >
      {record.receiptNo && record.paymentDate ? (
        <MoneyButton icon="download" label="Download Receipt" busy={printing} onPress={() => void download()} />
      ) : null}
      <View>
        <ButtonRow>
          <MoneyButton kind="plain" label="Edit details" onPress={() => go('edit')} />
          {/* Online payments are reversed with a refund, not cancelled. */}
          {!record.online ? <MoneyButton kind="danger" label="Cancel receipt" onPress={() => go('cancel')} /> : null}
        </ButtonRow>
      </View>
    </DetailSheet>
  );
}
