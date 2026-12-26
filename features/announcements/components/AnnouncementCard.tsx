import React from 'react';
import { Alert } from 'react-native';
import { Announcement } from '../types';
import { postedByLabel } from '../utils/postedBy';
import { AnnouncementRow, announcementDay, announcementTime } from './AnnouncementRow';

interface AnnouncementCardProps {
  announcement: Announcement;
  onPress: (announcement: Announcement) => void;
  onDelete?: (announcement: Announcement) => void;
  onEdit?: (announcement: Announcement) => void;
  onPublish?: (announcement: Announcement) => void;
  onCancel?: (announcement: Announcement) => void;
  /** Line above the row, for every row but the first. */
  divider?: boolean;
  disabled?: boolean;
}

export const AnnouncementCard: React.FC<AnnouncementCardProps> = ({
  announcement,
  onPress,
  onDelete,
  divider = false,
  disabled = false,
}) => {
  const until = announcementDay(announcement.expiresAt);
  const waiting = announcement.status === 'DRAFT' ? 'Draft' : announcement.status === 'SCHEDULED' ? 'Scheduled' : '';

  const audience = React.useMemo(() => {
    const first = announcement.targets?.[0];
    if (!first || first.targetType === 'all') return 'Everyone';
    if (first.targetType === 'class' || first.targetType === 'section') {
      return (announcement.targets || []).map((t) => t.className).filter(Boolean).join(', ') || 'Class';
    }
    const role = (first.targetRole || '').trim();
    return role ? `${role.charAt(0).toUpperCase()}${role.slice(1)}s` : 'Everyone';
  }, [announcement.targets]);

  const handleDeletePress = () => {
    Alert.alert(
      'Delete Announcement',
      `Are you sure you want to delete "${announcement.title}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => onDelete?.(announcement),
        },
      ]
    );
  };

  return (
    <AnnouncementRow
      title={announcement.title}
      content={announcement.content}
      postedBy={postedByLabel(announcement)}
      flag={waiting ? { text: waiting } : undefined}
      meta={[
        announcementTime(announcement.publishAt || announcement.createdAt),
        until ? `Until ${until}` : '',
        `For ${audience}`,
      ]}
      divider={divider}
      onPress={() => onPress(announcement)}
      onDelete={onDelete ? handleDeletePress : undefined}
      disabled={disabled}
    />
  );
};
