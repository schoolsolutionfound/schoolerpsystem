import React, { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BorderRadius } from '../../../constants/theme';
import { FontFamily } from '../../../constants/fonts';
import { daysUntil, dueLabel, dueTone, formatDate } from '../utils/homeworkDates';

export interface HomeworkAttachment {
  name: string;
  url: string;
}

export interface HomeworkDetail {
  id: string;
  title: string;
  description?: string;
  dueDate: string;
  assignedDate?: string;
  priority?: string;
  attachments?: HomeworkAttachment[] | null;
}

interface Props {
  homework: HomeworkDetail | null;
  subjectName?: string;
  onClose: () => void;
}

/** Everything in one homework, with its images. Shared by the student and parent screens. */
export const HomeworkDetailModal: React.FC<Props> = ({ homework, subjectName, onClose }) => {
  const insets = useSafeAreaInsets();
  const [openImage, setOpenImage] = useState<HomeworkAttachment | null>(null);
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  if (!homework) return null;

  const days = daysUntil(homework.dueDate);
  const tone = dueTone(days);
  const images = homework.attachments || [];
  const priority = homework.priority || 'normal';

  const close = () => {
    setOpenImage(null);
    setFailed({});
    onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => (openImage ? setOpenImage(null) : close())}>
      <View style={[styles.backdrop, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
        <View style={styles.modal}>
          <View style={styles.header}>
            <Text style={styles.subject} numberOfLines={1}>{subjectName || 'Homework'}</Text>
            <View style={[styles.badge, { backgroundColor: tone.bg }]}>
              <Text style={[styles.badgeText, { color: tone.text }]}>{dueLabel(days)}</Text>
            </View>
            <TouchableOpacity onPress={close} style={styles.iconBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close homework">
              <MaterialCommunityIcons name="close" size={20} color="#111827" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
            <View>
              <Text style={styles.title}>{homework.title}</Text>
              <View style={styles.facts}>
                <View style={styles.fact}>
                  <Text style={styles.factLabel}>Assigned</Text>
                  <Text style={styles.factValue}>{formatDate(homework.assignedDate) || '-'}</Text>
                </View>
                <View style={styles.fact}>
                  <Text style={styles.factLabel}>Due</Text>
                  <Text style={styles.factValue}>{formatDate(homework.dueDate)}</Text>
                </View>
                <View style={styles.fact}>
                  <Text style={styles.factLabel}>Priority</Text>
                  <Text style={styles.factValue}>{priority.charAt(0).toUpperCase() + priority.slice(1)}</Text>
                </View>
              </View>
            </View>

            <View>
              <Text style={styles.sectionTitle}>Instructions</Text>
              <Text style={styles.description} selectable>
                {homework.description?.trim() || 'Your teacher did not add any instructions.'}
              </Text>
            </View>

            {images.length > 0 && (
              <View>
                <Text style={styles.sectionTitle}>Images ({images.length})</Text>
                {images.map((image) =>
                  failed[image.url] ? (
                    <View key={image.url} style={[styles.image, styles.imageFailed]}>
                      <MaterialCommunityIcons name="image-off-outline" size={28} color="#9CA3AF" />
                      <Text style={styles.imageFailedText}>This image could not be loaded.</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      key={image.url}
                      onPress={() => setOpenImage(image)}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={`Open image ${image.name}`}
                    >
                      <Image
                        source={{ uri: image.url }}
                        style={styles.image}
                        resizeMode="contain"
                        onError={() => setFailed((prev) => ({ ...prev, [image.url]: true }))}
                      />
                    </TouchableOpacity>
                  ),
                )}
              </View>
            )}
          </ScrollView>
        </View>

        {openImage && (
          <View style={styles.viewer}>
            <Image source={{ uri: openImage.url }} style={styles.viewerImage} resizeMode="contain" />
            <TouchableOpacity
              style={[styles.viewerClose, { top: insets.top + 12 }]}
              onPress={() => setOpenImage(null)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close image"
            >
              <MaterialCommunityIcons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: 'rgba(17, 24, 39, 0.45)',
  },
  modal: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '100%',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.modal,
    borderWidth: 1,
    borderColor: '#F3EFE8',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3EFE8',
  },
  iconBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { padding: 16, gap: 18 },
  subject: { flex: 1, fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B7280' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 5 },
  badgeText: { fontSize: 11, fontFamily: FontFamily.bold },
  title: { fontSize: 18, fontFamily: FontFamily.bold, color: '#111827' },
  facts: {
    flexDirection: 'row',
    gap: 24,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3EFE8',
  },
  fact: { gap: 1 },
  factLabel: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280' },
  factValue: { fontSize: 12, fontFamily: FontFamily.semibold, color: '#111827' },
  sectionTitle: { fontSize: 14, fontFamily: FontFamily.bold, color: '#111827' },
  description: { fontSize: 14, fontFamily: FontFamily.regular, color: '#4B5563', lineHeight: 21, marginTop: 6 },
  image: {
    width: '100%',
    height: 240,
    marginTop: 10,
    borderRadius: BorderRadius.card,
    backgroundColor: '#FAF8F5',
  },
  imageFailed: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  imageFailedText: { fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280' },
  viewer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
  },
  viewerImage: { width: '100%', height: '100%' },
  viewerClose: {
    position: 'absolute',
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
});
