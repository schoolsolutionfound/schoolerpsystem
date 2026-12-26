import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { BottomSheet, MoneyButton, afterClose, moneyStyles } from './fees/moneyUi';
import { showAlert } from '../utils/showAlert';

export interface OptionItem {
  key: string;
  label: string;
  active: boolean;
  /** Built-in ones can be hidden but not deleted. */
  builtIn?: boolean;
}

export interface OptionApi<Row> {
  create: (label: string) => Promise<Row[]>;
  update: (key: string, patch: { label?: string; active?: boolean }) => Promise<Row[]>;
  remove: (key: string) => Promise<Row[]>;
}

interface OptionSheetProps<Row> {
  item: OptionItem | 'new';
  /** What one entry is called: "category", "venue". */
  noun: string;
  placeholder: string;
  hideLabel: string;
  renameNote?: string;
  deleteNote: string;
  api: OptionApi<Row>;
  onSaved: (rows: Row[]) => void;
  onClose: () => void;
}

/** Adds, renames, hides or deletes one entry of a list the school keeps. */
export function OptionSheet<Row>({ item, noun, placeholder, hideLabel, renameNote, deleteNote, api, onSaved, onClose }: OptionSheetProps<Row>) {
  const isNew = item === 'new';
  const [label, setLabel] = useState(isNew ? '' : item.label);
  const [busy, setBusy] = useState<'save' | 'toggle' | null>(null);
  const [error, setError] = useState('');

  const run = async (kind: 'save' | 'toggle', action: () => Promise<Row[]>) => {
    if (busy) return;
    setBusy(kind);
    setError('');
    try {
      onSaved(await action());
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Could not save. Please try again.');
      setBusy(null);
    }
  };

  const save = () => {
    const name = label.trim().replace(/\s+/g, ' ');
    if (!name) {
      setError(`Type a name for the ${noun}.`);
      return;
    }
    if (!isNew && name === item.label) {
      onClose();
      return;
    }
    run('save', () => (isNew ? api.create(name) : api.update(item.key, { label: name })));
  };

  const remove = (target: OptionItem) => {
    onClose();
    afterClose(() =>
      showAlert(`Delete "${target.label}"?`, deleteNote, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              onSaved(await api.remove(target.key));
            } catch (e: any) {
              showAlert('Could not delete', e?.message || 'Please try again.');
            }
          },
        },
      ])
    );
  };

  return (
    <BottomSheet title={`${isNew ? 'Add' : 'Edit'} ${noun}`} onClose={onClose}>
      <Text style={moneyStyles.label}>Name</Text>
      <TextInput
        style={[styles.input, error ? styles.inputError : null]}
        value={label}
        onChangeText={(v) => {
          setLabel(v);
          setError('');
        }}
        placeholder={placeholder}
        placeholderTextColor="#9CA3AF"
        maxLength={40}
        autoFocus={isNew}
        onSubmitEditing={save}
        returnKeyType="done"
        accessibilityLabel={`${noun} name`}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!isNew && renameNote ? <Text style={styles.note}>{renameNote}</Text> : null}
      <View style={styles.actions}>
        <MoneyButton label={isNew ? `Add ${noun}` : 'Save'} busy={busy === 'save'} onPress={save} />
        {!isNew ? (
          <MoneyButton
            kind="plain"
            icon={item.active ? 'eye-off-outline' : 'eye-outline'}
            label={item.active ? hideLabel : 'Show again'}
            busy={busy === 'toggle'}
            onPress={() => run('toggle', () => api.update(item.key, { active: !item.active }))}
          />
        ) : null}
        {!isNew && !item.builtIn ? (
          <TouchableOpacity style={styles.delete} onPress={() => remove(item)} accessibilityRole="button">
            <MaterialCommunityIcons name="trash-can-outline" size={18} color="#B91C1C" />
            <Text style={styles.deleteText}>Delete</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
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
