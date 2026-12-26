import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';

interface AnnouncementRowProps {
  title: string;
  content: string;
  postedBy?: string;
  /** Date, audience and similar, joined with dots. */
  meta: (string | undefined)[];
  /** Shown first and in colour, e.g. "Scheduled" or "Urgent". */
  flag?: { text: string; urgent?: boolean };
  /** Line above the row, for every row but the first. */
  divider?: boolean;
  onPress?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  disabled?: boolean;
}

/** One announcement inside a continuous list: the whole message, who posted it and when. */
export const AnnouncementRow: React.FC<AnnouncementRowProps> = ({
  title,
  content,
  postedBy,
  meta,
  flag,
  divider = false,
  onPress,
  onEdit,
  onDelete,
  disabled = false,
}) => {
  const action = (icon: 'pencil-outline' | 'trash-can-outline', color: string, label: string, run: () => void) => (
    <TouchableOpacity
      style={styles.action}
      onPress={run}
      disabled={disabled}
      hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${title}`}
    >
      <MaterialCommunityIcons name={icon} size={20} color={color} />
    </TouchableOpacity>
  );

  const inside = (
    <>
      <View style={styles.icon}>
        <MaterialCommunityIcons name="bullhorn-outline" size={20} color="#111827" />
      </View>
      <View style={styles.body}>
        <View style={styles.topRow}>
          <Text style={styles.title}>{title}</Text>
          {onEdit ? action('pencil-outline', '#6B7280', 'Edit', onEdit) : null}
          {onDelete ? action('trash-can-outline', '#B91C1C', 'Delete', onDelete) : null}
        </View>
        <Text style={styles.content}>{content}</Text>
        {postedBy ? <Text style={styles.postedBy}>{postedBy}</Text> : null}
        <Text style={styles.meta}>
          {flag ? <Text style={[styles.flag, flag.urgent && styles.urgent]}>{`${flag.text} · `}</Text> : null}
          {meta.filter(Boolean).join(' · ')}
        </Text>
      </View>
    </>
  );
  const rowStyle = [styles.row, divider && styles.divider];

  // A plain row when it has nothing to open: a disabled one would disable Edit and Delete too.
  return onPress ? (
    <TouchableOpacity style={rowStyle} onPress={onPress} activeOpacity={0.7} disabled={disabled}>
      {inside}
    </TouchableOpacity>
  ) : (
    <View style={rowStyle}>{inside}</View>
  );
};

/** The single white panel the rows sit in. */
export const announcementPanel = {
  backgroundColor: '#FFFFFF',
  borderRadius: 5,
  borderWidth: 1,
  borderColor: '#F3EFE8',
} as const;

/** "16 Nov 2026, 8:09 pm", or '' when the date is missing or unreadable. */
export function announcementTime(value?: string | null): string {
  const d = new Date(value || '');
  return isNaN(d.getTime())
    ? ''
    : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
}

/** "16 Nov 2026", or '' when the date is missing or unreadable. */
export function announcementDay(value?: string | null): string {
  const d = new Date(value || '');
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, paddingVertical: 16, paddingHorizontal: 14 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  icon: { width: 36, height: 36, borderRadius: 5, backgroundColor: '#FFF6DA', alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  title: { flex: 1, fontSize: 15.5, lineHeight: 21, fontFamily: FontFamily.bold, color: '#111827' },
  action: { paddingHorizontal: 2 },
  content: { marginTop: 4, fontSize: 14, lineHeight: 21, fontFamily: FontFamily.regular, color: '#374151' },
  postedBy: { marginTop: 10, fontSize: 12.5, lineHeight: 17, fontFamily: FontFamily.semibold, color: '#111827' },
  meta: { marginTop: 2, fontSize: 12, lineHeight: 17, fontFamily: FontFamily.medium, color: '#6B7280' },
  flag: { fontFamily: FontFamily.semibold, color: '#B45309' },
  urgent: { color: '#B91C1C' },
});
