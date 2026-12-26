import React from 'react';
import { View, StyleSheet } from 'react-native';
import { ShimmerProvider, ShimmerSkeleton } from '../../../student/components/ShimmerSkeleton';
import { Colors } from '../../../../constants/theme';

const AnnouncementListSkeletonBase: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <View style={styles.page}>
    <View style={styles.headerRow}>
      <ShimmerSkeleton width="45%" height={22} borderRadius={5} />
      <ShimmerSkeleton width={60} height={30} borderRadius={10} />
    </View>
    <ShimmerSkeleton width="100%" height={44} borderRadius={10} />
    <View style={styles.panel}>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={[styles.row, i > 0 && styles.divider]}>
          <ShimmerSkeleton width={36} height={36} borderRadius={5} />
          <View style={styles.flex}>
            <ShimmerSkeleton width="65%" height={13} borderRadius={4} />
            <ShimmerSkeleton width="100%" height={10} borderRadius={3} />
            <ShimmerSkeleton width="85%" height={10} borderRadius={3} />
            <ShimmerSkeleton width="45%" height={10} borderRadius={3} />
          </View>
        </View>
      ))}
    </View>
  </View>
);

export const AnnouncementListSkeleton: React.FC<{ rows?: number }> = (props) => (
  <ShimmerProvider>
    <AnnouncementListSkeletonBase {...props} />
  </ShimmerProvider>
);

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: Colors.light.background,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panel: { backgroundColor: '#FFFFFF', borderRadius: 5, borderWidth: 1, borderColor: '#F3EFE8' },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 16, paddingHorizontal: 14 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3EFE8' },
  flex: { flex: 1, gap: 8 },
});
