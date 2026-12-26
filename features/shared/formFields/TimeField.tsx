import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { BorderRadius } from '../../../constants/theme';
import { FontFamily } from '../../../constants/fonts';
import { formatTime, parseTime, type Time } from './timeRange';

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

interface TimeFieldProps {
  label: string;
  /** "09:30 AM", or '' when not set. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  style?: any;
}

/** Tap to pick a time; same look as DateField. */
export const TimeField: React.FC<TimeFieldProps> = ({ label, value, onChange, placeholder = 'Select time', style }) => {
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState<Time>({ hour: 9, minute: 0, half: 'AM' });

  const show = () => {
    setTime(parseTime(value) || { hour: 9, minute: 0, half: 'AM' });
    setOpen(true);
  };

  const cell = (key: string, text: string, on: boolean, onPress: () => void) => (
    <TouchableOpacity key={key} style={[styles.cell, on && styles.cellOn]} onPress={onPress} accessibilityState={{ selected: on }}>
      <Text style={[styles.cellText, on && styles.cellTextOn]}>{text}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.group, style]}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity style={styles.input} activeOpacity={0.7} onPress={show} accessibilityRole="button" accessibilityLabel={label}>
        <MaterialCommunityIcons name="clock-outline" size={16} color="#9CA3AF" />
        <Text style={[styles.inputText, !value && styles.placeholder]} numberOfLines={1}>
          {value || placeholder}
        </Text>
        {!!value && (
          <TouchableOpacity onPress={() => onChange('')} hitSlop={8} accessibilityLabel={`Clear ${label}`}>
            <MaterialCommunityIcons name="close-circle" size={16} color="#9CA3AF" />
          </TouchableOpacity>
        )}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setOpen(false)}>
          <View onStartShouldSetResponder={() => true} style={styles.card}>
            <View style={styles.top}>
              <Text style={styles.title}>{label}</Text>
              <Text style={styles.title}>{formatTime(time)}</Text>
            </View>
            <Text style={styles.heading}>Hour</Text>
            <View style={styles.grid}>{HOURS.map((h) => cell(`h${h}`, String(h), time.hour === h, () => setTime({ ...time, hour: h })))}</View>
            <Text style={styles.heading}>Minutes</Text>
            <View style={styles.grid}>
              {MINUTES.map((m) => cell(`m${m}`, String(m).padStart(2, '0'), time.minute === m, () => setTime({ ...time, minute: m })))}
            </View>
            <View style={styles.halves}>
              {(['AM', 'PM'] as const).map((half) => (
                <TouchableOpacity key={half} style={[styles.half, time.half === half && styles.cellOn]} onPress={() => setTime({ ...time, half })}>
                  <Text style={[styles.cellText, time.half === half && styles.cellTextOn]}>{half}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.actions}>
              <TouchableOpacity style={styles.cancel} onPress={() => setOpen(false)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.done}
                onPress={() => {
                  onChange(formatTime(time));
                  setOpen(false);
                }}
              >
                <Text style={styles.doneText}>Set time</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  group: { gap: 4 },
  label: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B6B6B' },
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.input,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    paddingHorizontal: 12,
    height: 44,
  },
  inputText: { flex: 1, fontSize: 13, color: '#171717', fontFamily: FontFamily.medium },
  placeholder: { color: '#9CA3AF' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { backgroundColor: '#FFFFFF', borderRadius: BorderRadius.card, padding: 16, width: '100%', maxWidth: 320 },
  top: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  title: { fontSize: 15, fontFamily: FontFamily.bold, color: '#171717' },
  heading: { fontSize: 11, fontFamily: FontFamily.bold, color: '#9CA3AF', marginTop: 12, marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '16.66%', height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 5 },
  cellOn: { backgroundColor: '#F4C430' },
  cellText: { fontSize: 13, color: '#171717', fontFamily: FontFamily.medium },
  cellTextOn: { fontFamily: FontFamily.bold },
  halves: { flexDirection: 'row', gap: 8, marginTop: 12 },
  half: { flex: 1, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 5, borderWidth: 1, borderColor: '#E8E5DC' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 14 },
  cancel: { paddingVertical: 10, paddingHorizontal: 12 },
  cancelText: { fontSize: 13, color: '#6B6B6B', fontFamily: FontFamily.semibold },
  done: { paddingVertical: 10, paddingHorizontal: 16, backgroundColor: '#F4C430', borderRadius: BorderRadius.button },
  doneText: { fontSize: 13, color: '#1A1B1C', fontFamily: FontFamily.bold },
});
