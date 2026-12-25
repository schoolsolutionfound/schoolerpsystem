import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import type { HomeAlert } from '../utils/homeAlerts';

export interface HomeShortcut {
  key: string;
  label: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  /** Shown only when something needs attention. */
  alert?: HomeAlert;
  onPress: () => void;
}

const PER_ROW = 3;

/** Large one-tap links to the pages people use most, three in a row. */
export function HomeShortcuts({ items }: { items: HomeShortcut[] }) {
  const rows: HomeShortcut[][] = [];
  for (let i = 0; i < items.length; i += PER_ROW) rows.push(items.slice(i, i + PER_ROW));
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0].key} style={styles.row}>
          {row.map((item) => (
            <TouchableOpacity
              key={item.key}
              style={styles.card}
              onPress={item.onPress}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={item.alert ? `${item.label}, ${item.alert.text}` : item.label}
            >
              <View style={styles.icon}>
                <MaterialCommunityIcons name={item.icon} size={36} color="#111827" />
              </View>
              <Text style={styles.label}>{item.label}</Text>
              {item.alert ? (
                <Text style={[styles.alert, item.alert.urgent && styles.urgent]}>{item.alert.text}</Text>
              ) : null}
            </TouchableOpacity>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  card: {
    flex: 1,
    minWidth: 0,
    minHeight: 116,
    alignItems: 'center',
    // From the top, so the icons in a row line up when one name takes two lines.
    paddingVertical: 14,
    paddingHorizontal: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#F3EFE8',
  },
  icon: { width: 56, height: 48, borderRadius: 5, backgroundColor: '#FFF6DA', alignItems: 'center', justifyContent: 'center' },
  label: { marginTop: 8, fontSize: 12.5, lineHeight: 16, fontFamily: FontFamily.semibold, color: '#111827', textAlign: 'center' },
  alert: { marginTop: 2, fontSize: 11, lineHeight: 15, fontFamily: FontFamily.semibold, color: '#B45309', textAlign: 'center' },
  urgent: { color: '#B91C1C' },
});
