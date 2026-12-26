import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { showAlert } from '../utils/showAlert';

/** Small outlined button that makes a PDF and shows when that fails. */
export function DownloadPdfButton({ onDownload, label = 'PDF' }: { onDownload: () => Promise<unknown>; label?: string }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onDownload();
    } catch (err: any) {
      showAlert('Not Downloaded', err?.message || 'Could not make the PDF. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <TouchableOpacity style={styles.button} onPress={() => void run()} disabled={busy} accessibilityRole="button" accessibilityLabel="Download PDF">
      {busy ? <ActivityIndicator size="small" color="#111827" /> : <MaterialCommunityIcons name="download" size={16} color="#111827" />}
      <Text style={styles.text}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    backgroundColor: '#FFFFFF',
  },
  text: { fontSize: 12.5, fontFamily: FontFamily.semibold, color: '#111827' },
});
