import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  createExpenseCategoryApi,
  createFeeCategoryApi,
  deleteExpenseCategoryApi,
  deleteFeeCategoryApi,
  updateExpenseCategoryApi,
  updateFeeCategoryApi,
  type ListOptionRow,
} from '../../../api/accounts';
import { setFeeCategories, type FeeCategoryOption } from '../../shared/components/fees/feeCategories';
import { useFeeCategories } from '../../shared/components/fees/useFeeCategories';
import { MenuCard, MoneyButton, moneyStyles, plural } from '../../shared/components/fees/moneyUi';
import { OptionSheet } from '../../shared/components/OptionSheet';
import { setExpenseCategories } from '../utils/expenseCategories';
import { useExpenseCategories } from '../utils/useExpenseCategories';
import { EXPENSE_TYPES } from '../utils/expenseTypes';

const FEE_API = { create: createFeeCategoryApi, update: updateFeeCategoryApi, remove: deleteFeeCategoryApi };

/** Accountant settings: one row per thing that can be set up. */
export function SettingsView({ onOpen, onChangePassword }: { onOpen: (tab: string) => void; onChangePassword: () => void }) {
  const shown = useFeeCategories().filter((c) => c.active).length;
  const ownExpenses = useExpenseCategories().filter((c) => c.active).length;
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
      <Text style={moneyStyles.heading}>Expenses</Text>
      <MenuCard
        items={[
          {
            key: 'expense-categories',
            icon: 'shape-outline',
            title: 'Expense categories',
            sub: ownExpenses ? `${ownExpenses} added by your school` : 'Add your own, such as Sports or Events',
            onPress: () => onOpen('settings-expenses'),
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
      {editing ? (
        <OptionSheet
          item={editing === 'new' ? 'new' : { ...editing, key: editing.value }}
          noun="category"
          placeholder="e.g. Sports"
          hideLabel="Hide from new fees"
          renameNote="Fees you already added keep the name students see."
          deleteNote="It will no longer be offered when you add a fee."
          api={FEE_API}
          onSaved={setFeeCategories}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </View>
  );
}

const EXPENSE_API = { create: createExpenseCategoryApi, update: updateExpenseCategoryApi, remove: deleteExpenseCategoryApi };

/** The school's own kinds of expense, next to the ones that come with the app. */
export function ExpenseCategoriesView() {
  const own = useExpenseCategories();
  const [editing, setEditing] = useState<ListOptionRow | 'new' | null>(null);
  const rows = (list: ListOptionRow[]) => (
    <MenuCard items={list.map((c) => ({ key: c.key, icon: 'tag-outline' as const, title: c.label, onPress: () => setEditing(c) }))} />
  );
  const shown = own.filter((c) => c.active);
  const hidden = own.filter((c) => !c.active);

  return (
    <View style={moneyStyles.page}>
      <Text style={[moneyStyles.label, styles.intro]}>These are the choices when you add an expense. Expenses are grouped by them too.</Text>
      <View style={styles.add}>
        <MoneyButton icon="plus" label="Add category" onPress={() => setEditing('new')} />
      </View>
      {shown.length ? (
        <>
          <Text style={moneyStyles.heading}>Added by your school</Text>
          {rows(shown)}
        </>
      ) : null}
      {hidden.length ? (
        <>
          <Text style={moneyStyles.heading}>Hidden</Text>
          {rows(hidden)}
        </>
      ) : null}
      <Text style={moneyStyles.heading}>Always available</Text>
      <MenuCard items={EXPENSE_TYPES.map((t) => ({ key: t.key, icon: t.icon, title: t.label }))} />
      {editing ? (
        <OptionSheet
          item={editing}
          noun="category"
          placeholder="e.g. Sports equipment"
          hideLabel="Hide from new expenses"
          renameNote="Expenses already added under it show the new name too."
          deleteNote="It will no longer be offered when you add an expense."
          api={EXPENSE_API}
          onSaved={setExpenseCategories}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: 12, lineHeight: 18 },
  add: { flexDirection: 'row', marginBottom: 12 },
});
