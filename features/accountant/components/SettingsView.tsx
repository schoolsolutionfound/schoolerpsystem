import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { createFeeCategoryApi, deleteFeeCategoryApi, updateFeeCategoryApi, type FeeCategoryRow } from '../../../api/accounts';
import { setFeeCategories, type FeeCategoryOption } from '../../shared/components/fees/feeCategories';
import { useFeeCategories } from '../../shared/components/fees/useFeeCategories';
import { BottomSheet, MenuCard, MoneyButton, afterClose, moneyStyles, plural } from '../../shared/components/fees/moneyUi';
import { showAlert } from '../../shared/utils/showAlert';

/** Accountant settings: one row per thing that can be set up. */
export function SettingsView({ onOpen, onChangePassword }: { onOpen: (tab: string) => void; onChangePassword: () => void }) {
  const shown = useFeeCategories().filter((c) => c.active).length;
  return (
    <View style={moneyStyles.page}>
      <Text style={moneyStyles.title}>Settings</Text>
      <Text style={moneyStyles.heading}>Fees</Text>
      <MenuCard
        items={[
          {
            key: 'categories',
            icon: 'shape-outline',
            title: 'Fee categories',
            sub: `${plural(shown, 'category', 'categories')} in use`,
            onPress: () => onOpen('settings-categories'),
          },
          {
            key: 'setup',
            icon: 'file-cog-outline',
            title: 'Fee setup',
            sub: 'Fees for a class, the school or one student',
            onPress: () => onOpen('setup'),
          },
        ]}
      />
      <Text style={moneyStyles.heading}>Account</Text>
      <MenuCard items={[{ key: 'password', icon: 'lock-reset', title: 'Change password', onPress: onChangePassword }]} />
    </View>
  );
}

/** Add, rename, hide or delete the kinds of fee the school charges. */
export function FeeCategoriesView() {
  const categories = useFeeCategories();
  const [editing, setEditing] = useState<FeeCategoryOption | 'new' | null>(null);
  const shown = categories.filter((c) => c.active);
  const hidden = categories.filter((c) => !c.active);

  const rows = (list: FeeCategoryOption[]) => (
    <MenuCard
      items={list.map((c) => ({
        key: c.value,
        icon: c.icon,
        title: c.label,
        sub: c.value === 'misc' ? 'For anything else. Always available.' : c.builtIn ? undefined : 'Added by your school',
        onPress: c.value === 'misc' ? undefined : () => setEditing(c),
      }))}
    />
  );

  return (
    <View style={moneyStyles.page}>
      <Text style={[moneyStyles.label, styles.intro]}>
        These are the choices when you add a fee. Income is grouped by them too.
      </Text>
      <View style={styles.add}>
        <MoneyButton icon="plus" label="Add category" onPress={() => setEditing('new')} />
      </View>
      {rows(shown)}
      {hidden.length ? (
        <>
          <Text style={moneyStyles.heading}>Hidden</Text>
          {rows(hidden)}
        </>
      ) : null}
      {editing ? <CategorySheet category={editing} onClose={() => setEditing(null)} /> : null}
    </View>
  );
}

function CategorySheet({ category, onClose }: { category: FeeCategoryOption | 'new'; onClose: () => void }) {
  const isNew = category === 'new';
  const [label, setLabel] = useState(isNew ? '' : category.label);
  const [busy, setBusy] = useState<'save' | 'toggle' | 'delete' | null>(null);
  const [error, setError] = useState('');

  const run = async (kind: 'save' | 'toggle' | 'delete', action: () => Promise<FeeCategoryRow[]>) => {
    if (busy) return;
    setBusy(kind);
    setError('');
    try {
      setFeeCategories(await action());
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Could not save. Please try again.');
      setBusy(null);
    }
  };

  const save = () => {
    const name = label.trim().replace(/\s+/g, ' ');
    if (!name) {
      setError('Type a name for the category.');
      return;
    }
    if (!isNew && name === category.label) {
      onClose();
      return;
    }
    run('save', () => (isNew ? createFeeCategoryApi(name) : updateFeeCategoryApi(category.value, { label: name })));
  };

  const remove = (c: FeeCategoryOption) => {
    onClose();
    afterClose(() =>
      showAlert(`Delete "${c.label}"?`, 'It will no longer be offered when you add a fee.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setFeeCategories(await deleteFeeCategoryApi(c.value));
            } catch (e: any) {
              showAlert('Could not delete', e?.message || 'Please try again.');
            }
          },
        },
      ])
    );
  };

  return (
    <BottomSheet title={isNew ? 'Add category' : 'Edit category'} onClose={onClose}>
      <Text style={moneyStyles.label}>Name</Text>
      <TextInput
        style={[styles.input, error ? styles.inputError : null]}
        value={label}
        onChangeText={(v) => {
          setLabel(v);
          setError('');
        }}
        placeholder="e.g. Sports"
        placeholderTextColor="#9CA3AF"
        maxLength={40}
        autoFocus={isNew}
        onSubmitEditing={save}
        returnKeyType="done"
        accessibilityLabel="Category name"
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!isNew ? <Text style={styles.note}>Fees you already added keep the name students see.</Text> : null}
      <View style={styles.actions}>
        <MoneyButton label={isNew ? 'Add category' : 'Save'} busy={busy === 'save'} onPress={save} />
        {!isNew ? (
          <MoneyButton
            kind="plain"
            icon={category.active ? 'eye-off-outline' : 'eye-outline'}
            label={category.active ? 'Hide from new fees' : 'Show again'}
            busy={busy === 'toggle'}
            onPress={() => run('toggle', () => updateFeeCategoryApi(category.value, { active: !category.active }))}
          />
        ) : null}
        {!isNew && !category.builtIn ? (
          <TouchableOpacity style={styles.delete} onPress={() => remove(category)} accessibilityRole="button">
            <MaterialCommunityIcons name="trash-can-outline" size={18} color="#B91C1C" />
            <Text style={styles.deleteText}>Delete</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: 12, lineHeight: 18 },
  add: { flexDirection: 'row', marginBottom: 12 },
  input: {
    marginTop: 6,
    height: 48,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 14,
    fontSize: 15,
    fontFamily: FontFamily.medium,
    color: '#111827',
    backgroundColor: '#FFFFFF',
  },
  inputError: { borderColor: '#B91C1C' },
  error: { marginTop: 6, fontSize: 12.5, fontFamily: FontFamily.medium, color: '#B91C1C' },
  note: { marginTop: 8, fontSize: 12.5, fontFamily: FontFamily.regular, color: '#6B7280' },
  actions: { gap: 10, marginTop: 16, marginBottom: 6 },
  delete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  deleteText: { fontSize: 13.5, fontFamily: FontFamily.bold, color: '#B91C1C' },
});
