import React from 'react';
import { View, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../../constants/fonts';
import { postedByLabel } from '../utils/postedBy';
import { useAnnouncementFeedQuery } from '../hooks/useAnnouncements';

interface HomeAnnouncementsCardProps {
  onPress?: () => void;
}

/** Home-screen card: the newest announcement for this user, tapping opens the feed. */
export const HomeAnnouncementsCard: React.FC<HomeAnnouncementsCardProps> = ({ onPress }) => {
  const { data, isLoading } = useAnnouncementFeedQuery({ limit: 1 });
  const latest = data?.[0];
  const subtitle = latest?.title || (isLoading ? 'Loading…' : 'No announcements right now');

  return (
    <TouchableOpacity style={styles.card} activeOpacity={0.8} onPress={onPress}>
      <View style={styles.content}>
        <Text style={styles.title}>Announcements</Text>
        <Text style={[styles.sub, latest && styles.subLatest]} numberOfLines={1}>
          {subtitle}
        </Text>
        {latest && postedByLabel(latest) ? (
          <Text style={styles.sub} numberOfLines={1}>{postedByLabel(latest)}</Text>
        ) : null}
      </View>
      <MaterialCommunityIcons name="chevron-right" size={22} color="#9CA3AF" />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    gap: 14,
    alignItems: 'center',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  content: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  sub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    marginTop: 2,
  },
  subLatest: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    color: '#374151',
  },
});
