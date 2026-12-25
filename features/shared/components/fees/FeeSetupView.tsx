import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../../constants/fonts';
import { showAlert } from '../../utils/showAlert';
import { fetchClassSectionsApi } from '../../../../api/academics';
import {
  deleteFeeStructureApi,
  fetchFeeStructuresApi,
  formatRupees,
  updateFeeStructureApi,
  type FeeStructure,
} from '../../../../api/fees';
import { ChoiceChips, StatusPill, feeUiStyles } from './feeUi';
import { FeeFormModal } from './FeeFormModal';

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function lateRuleText(s: FeeStructure): string {
  const amount = num(s.lateFeeAmount);
  if (s.lateFeeType === 'none' || !amount) return 'No late fee';
  const grace = s.lateFeeGraceDays ? ` after ${s.lateFeeGraceDays} day${s.lateFeeGraceDays > 1 ? 's' : ''}` : '';
  if (s.lateFeeType === 'flat') return `Late fee ${formatRupees(amount)}${grace}`;
  const cap = s.lateFeeCap !== null && s.lateFeeCap !== undefined ? `, max ${formatRupees(s.lateFeeCap)}` : '';
  return `Late fee ${formatRupees(amount)}/day${grace}${cap}`;
}

export function FeeSetupView({
  canEdit = true,
  onOpenFee,
}: {
  canEdit?: boolean;
  /** Opens the fee form on its own page instead of a pop-up. */
  onOpenFee?: (fee: 'new' | FeeStructure) => void;
}) {
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [editing, setEditing] = useState<FeeStructure | 'new' | null>(null);
  const openFee = onOpenFee ?? setEditing;

  const load = useCallback(
    () =>
      Promise.all([fetchFeeStructuresApi(), fetchClassSectionsApi().catch(() => [])])
        .then(([list, sections]) => {
          setStructures(Array.isArray(list) ? list : []);
          setClasses(((sections as any[]) || []).map((s) => ({ id: s.id, name: s.name || s.label || s.id })));
          setError(null);
        })
        .catch((e: any) => setError(e?.message || 'Could not load fees.'))
        .finally(() => setLoading(false)),
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  const className = useCallback((id: string | null) => classes.find((c) => c.id === id)?.name || 'Class', [classes]);

  const visible = useMemo(
    () => structures.filter((s) => (showArchived ? s.status !== 'active' : s.status === 'active')),
    [structures, showArchived]
  );

  const toggleArchive = (s: FeeStructure) => {
    const archiving = s.status === 'active';
    showAlert(
      archiving ? 'Archive this fee?' : 'Make this fee active again?',
      archiving
        ? 'Students who have not paid anything towards it will no longer owe it, and new students will not be charged. Anything already paid stays on record.'
        : 'Students it applies to will be charged again.',
      [
        { text: 'Back', style: 'cancel' },
        {
          text: archiving ? 'Archive' : 'Activate',
          style: archiving ? 'destructive' : 'default',
          onPress: async () => {
            try {
              await updateFeeStructureApi(s.id, { status: archiving ? 'archived' : 'active' });
              await load();
            } catch (e: any) {
              showAlert('Could not update fee', e?.message || 'Please try again.');
            }
          },
        },
      ]
    );
  };

  const remove = (s: FeeStructure) => {
    showAlert('Delete this fee?', `${s.title} will be removed. A fee that anyone has paid cannot be deleted — archive it instead.`, [
      { text: 'Back', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFeeStructureApi(s.id);
            await load();
          } catch (e: any) {
            showAlert('Could not delete fee', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };

  // ── render ─────────────────────────────────────────────────────────────

  return (
    <View>
      <View style={[feeUiStyles.row, { marginBottom: 10 }]}>
        <ChoiceChips
          options={[
            { value: 'active', label: 'Active' },
            { value: 'archived', label: 'Archived' },
          ]}
          value={showArchived ? 'archived' : 'active'}
          onChange={(v) => setShowArchived(v === 'archived')}
        />
        {canEdit ? (
          <TouchableOpacity style={styles.addBtn} onPress={() => openFee('new')}>
            <MaterialCommunityIcons name="plus" size={16} color="#171717" />
            <Text style={styles.addBtnText}>New fee</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {loading && structures.length === 0 ? <ActivityIndicator style={{ marginTop: 24 }} color="#171717" /> : null}
      {error ? <Text style={feeUiStyles.error}>{error}</Text> : null}
      {!loading && !error && visible.length === 0 ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="file-document-outline" size={36} color="#9CA3AF" />
          <Text style={styles.emptyText}>{showArchived ? 'No archived fees.' : 'No fees set up yet.'}</Text>
          {!showArchived && canEdit ? (
            <Text style={styles.emptySub}>Create a fee for a class or the whole school, with installments and a late fee if needed.</Text>
          ) : null}
        </View>
      ) : null}

      {visible.map((s) => {
        const next = s.installments.map((i) => (i.dueDate || '').slice(0, 10)).filter(Boolean).sort();
        return (
          <View key={s.id} style={feeUiStyles.card}>
            <View style={feeUiStyles.row}>
              <View style={{ flex: 1 }}>
                <Text style={feeUiStyles.cardTitle}>{s.title}</Text>
                <Text style={feeUiStyles.cardMeta}>
                  {s.studentId ? 'One student' : s.classSectionId ? className(s.classSectionId) : 'Whole school'}
                  {s.academicYear ? ` · ${s.academicYear}` : ''}
                  {s.term ? ` · ${s.term}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={styles.amount}>{formatRupees(s.amount)}</Text>
                <StatusPill status={s.status} />
              </View>
            </View>
            <Text style={[feeUiStyles.cardMeta, { marginTop: 8 }]}>
              {s.installments.length > 1
                ? `${s.installments.length} installments: ${s.installments.map((i) => formatRupees(i.amount)).join(' + ')}`
                : next[0]
                  ? `Due ${next[0]}`
                  : 'No due date'}
            </Text>
            <Text style={feeUiStyles.cardMeta}>{lateRuleText(s)}</Text>
            {canEdit ? (
              <View style={styles.actions}>
                <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => openFee(s)}>
                  <Text style={feeUiStyles.smallBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={feeUiStyles.smallBtn} onPress={() => toggleArchive(s)}>
                  <Text style={feeUiStyles.smallBtnText}>{s.status === 'active' ? 'Archive' : 'Activate'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[feeUiStyles.smallBtn, feeUiStyles.dangerSmallBtn]} onPress={() => remove(s)}>
                  <Text style={[feeUiStyles.smallBtnText, feeUiStyles.dangerText]}>Delete</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}

      {editing ? (
        <FeeFormModal
          key={editing === 'new' ? 'new' : editing.id}
          editing={editing}
          classes={classes}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FDC836',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 5,
  },
  addBtnText: { fontSize: 13, fontFamily: FontFamily.bold, color: '#171717' },
  amount: { fontSize: 16, fontFamily: FontFamily.bold, color: '#111827' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6, paddingHorizontal: 20 },
  emptyText: { fontSize: 14, fontFamily: FontFamily.semibold, color: '#6B7280' },
  emptySub: { fontSize: 12, fontFamily: FontFamily.regular, color: '#9CA3AF', textAlign: 'center' },
});
