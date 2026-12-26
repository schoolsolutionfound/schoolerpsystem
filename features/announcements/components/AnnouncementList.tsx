import React, { useState, useMemo, useEffect } from 'react';
import { ActivityIndicator, View, Text, FlatList, StyleSheet, RefreshControl, TouchableOpacity } from 'react-native';
import { AnnouncementCard } from './AnnouncementCard';
import { announcementPanel } from './AnnouncementRow';
import { AnnouncementDetailModal } from './AnnouncementDetailModal';
import { CreateAnnouncementModal } from './CreateAnnouncementModal';
import { AnnouncementFilters } from './AnnouncementFilters';
import { Announcement, AnnouncementFilterState } from '../types';
import { EmptyState } from '../../shared/components/EmptyState';
import { AnnouncementListSkeleton } from './skeletons/AnnouncementSkeletons';
import { DateField } from '../../shared/formFields/DateField';
import { toLocalYMD } from '../../../utils/localDate';
import { ErrorState } from '../../shared/components/ErrorState';
import { Colors } from '../../../constants/theme';
import { FontFamily } from '../../../constants/fonts';

interface AnnouncementListProps {
  items: Announcement[];
  total: number;
  loading: boolean;
  refreshing?: boolean;
  error?: any;
  onRefresh: () => void;
  filters: AnnouncementFilterState;
  onFilterChange: (filters: Partial<AnnouncementFilterState>) => void;
  onCreate?: (payload: any) => Promise<void>;
  onUpdate?: (id: string, payload: any) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onPublish?: (id: string) => Promise<void>;
  onCancel?: (id: string) => Promise<void>;
  onMarkRead?: (id: string) => Promise<void>;
  isManagement?: boolean;
  unreadCount?: number;
  actionLoading?: boolean;
  allowBroadTargets?: boolean;
  onEndReached?: () => void;
  loadingMore?: boolean;
}

export const AnnouncementList: React.FC<AnnouncementListProps> = ({
  items,
  loading,
  refreshing = false,
  error,
  onRefresh,
  filters,
  onFilterChange,
  onCreate,
  onUpdate,
  onDelete,
  onMarkRead,
  isManagement = false,
  actionLoading = false,
  allowBroadTargets = true,
  onEndReached,
  loadingMore = false,
}) => {
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<Announcement | null>(null);
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null);
  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [date, setDate] = useState('');

  // The date is matched on this device, so older announcements have to be loaded first.
  useEffect(() => {
    if (date && onEndReached && !loadingMore && !error) onEndReached();
  }, [date, onEndReached, loadingMore, error]);

  const shown = useMemo(
    () => (date ? items.filter((a) => toLocalYMD(new Date(a.publishAt || a.createdAt)) === date) : items),
    [items, date]
  );
  const searching = Boolean(date || filters.search);

  const handleCreateSubmit = async (payload: any) => {
    if (editingAnnouncement && onUpdate) {
      await onUpdate(editingAnnouncement.id, payload);
    } else if (onCreate) {
      await onCreate(payload);
    }
    setEditingAnnouncement(null);
    setCreateModalVisible(false);
  };

  const handleCardDelete = async (ann: Announcement) => {
    if (onDelete) {
      await onDelete(ann.id);
      if (selectedAnnouncement?.id === ann.id) {
        setSelectedAnnouncement(null);
      }
    }
  };

  if (loading && items.length === 0 && !error) {
    return <AnnouncementListSkeleton />;
  }

  if (error && items.length === 0) {
    return (
      <ErrorState
        message={error.message || 'Failed to load announcements'}
        onRetry={onRefresh}
      />
    );
  }

  return (
    <View style={styles.container}>
      {/* Top Header & Add Announcement Button */}
      {onCreate && (
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="tail">
              Announcements
            </Text>
            
          </View>

          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => {
              setEditingAnnouncement(null);
              setCreateModalVisible(true);
            }}
            disabled={actionLoading}
            activeOpacity={0.8}
          >
            
            <Text style={styles.addBtnText}>Add</Text>
          </TouchableOpacity>
        </View>
      )}

      <AnnouncementFilters
        filters={filters}
        onFilterChange={onFilterChange}
        isManagement={isManagement}
      />
      <DateField label="" value={date} onChange={setDate} placeholder="Search by date" style={styles.date} />

      {/* One continuous list */}
      <FlatList
        data={shown}
        keyExtractor={(item) => item.id}
        refreshing={refreshing}
        onRefresh={onRefresh}
        renderItem={({ item, index }) => (
          <AnnouncementCard
            announcement={item}
            onPress={(ann) => setSelectedAnnouncement(ann)}
            onDelete={onDelete ? handleCardDelete : undefined}
            divider={index > 0}
            disabled={actionLoading}
          />
        )}
        onEndReached={() => {
          if (!loadingMore) onEndReached?.();
        }}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          loadingMore ? undefined : (
            <EmptyState
              iconName="bullhorn-outline"
              title={searching ? 'Nothing Found' : 'No Announcements'}
              description={
                searching
                  ? 'Try another word or date.'
                  : onCreate
                    ? "Tap 'Add' to post a notice."
                    : 'New announcements will appear here.'
              }
            />
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.more} color="#111827" /> : undefined}
        contentContainerStyle={shown.length > 0 ? styles.panel : styles.empty}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor="#000000"
            colors={['#000000']}
            progressBackgroundColor="#FFFFFF"
          />
        }
      />

      {/* Detail Modal */}
      <AnnouncementDetailModal
        visible={Boolean(selectedAnnouncement)}
        onClose={() => setSelectedAnnouncement(null)}
        announcement={selectedAnnouncement}
        onMarkRead={onMarkRead}
        onDelete={onDelete ? handleCardDelete : undefined}
      />

      {/* Create / Edit Modal */}
      {onCreate && (
        <CreateAnnouncementModal
          visible={createModalVisible}
          onClose={() => {
            setCreateModalVisible(false);
            setEditingAnnouncement(null);
          }}
          onSubmit={handleCreateSubmit}
          initialData={editingAnnouncement}
          loading={actionLoading}
          allowBroadTargets={allowBroadTargets}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    gap: 10,
  },
  headerTextWrap: {
    flex: 1,
    paddingRight: 6,
  },
  headerTitle: {
    fontSize: 24,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  headerSubtitle: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    marginTop: 2,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F4C430',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  addBtnText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  date: { marginBottom: 12 },
  panel: { ...announcementPanel, marginBottom: 40 },
  empty: { flexGrow: 1, justifyContent: 'center' },
  more: { paddingVertical: 16 },
});
