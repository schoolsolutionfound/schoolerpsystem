import React, { useState } from 'react';
import { Alert, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BorderRadius } from '../../../constants/theme';
import { FontFamily } from '../../../constants/fonts';
import { fileExtension, fileIcon, isImageAttachment, type Attachment } from '../utils/attachments';
import { ArticleText } from './ArticleText';
import { daysUntil, dueLabel, dueTone, formatDate, SUBMITTED_TONE } from '../utils/homeworkDates';

export type HomeworkAttachment = Attachment;

export interface HomeworkDetail {
  id: string;
  title: string;
  description?: string;
  dueDate: string;
  assignedDate?: string;
  subjectName?: string;
  teacherName?: string;
  priority?: string;
  attachments?: HomeworkAttachment[] | null;
  className?: string;
  /** The teacher ticked this student's homework as received. */
  submitted?: boolean;
}

interface Props {
  homework: HomeworkDetail | null;
  subjectName?: string;
  onClose: () => void;
  /** Extra section under the dates, such as the teacher's class list. */
  children?: React.ReactNode;
}

/** One homework laid out as an article, with its pictures and files. Shared by the student and parent screens. */
export const HomeworkDetailModal: React.FC<Props> = ({ homework, subjectName, onClose, children }) => {
  const insets = useSafeAreaInsets();
  const [openImage, setOpenImage] = useState<HomeworkAttachment | null>(null);
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  if (!homework) return null;

  const days = daysUntil(homework.dueDate);
  const tone = homework.submitted ? SUBMITTED_TONE : dueTone(days);
  const attachments = homework.attachments || [];
  const images = attachments.filter((a) => isImageAttachment(a) && !failed[a.url]);
  // A picture this device cannot show (HEIC, for example) is still offered as a file.
  const files = attachments.filter((a) => !images.includes(a));
  const openFile = (file: HomeworkAttachment) =>
    Linking.openURL(file.url).catch(() => Alert.alert('Could Not Open File', file.name));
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
            <Text style={styles.subject} numberOfLines={1}>{[homework.className, homework.subjectName || subjectName].filter(Boolean).join(' · ') || 'Homework'}</Text>
            <View style={[styles.badge, { backgroundColor: tone.bg }]}>
              <Text style={[styles.badgeText, { color: tone.text }]}>{homework.submitted ? 'Submitted' : dueLabel(days)}</Text>
            </View>
            <TouchableOpacity onPress={close} style={styles.iconBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close homework">
              <MaterialCommunityIcons name="close" size={20} color="#111827" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
            <View>
              <Text style={styles.title}>{homework.title}</Text>
              {homework.teacherName ? <Text style={styles.byline}>By {homework.teacherName}</Text> : null}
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

            {children}

            <ArticleText text={homework.description?.trim() || 'Your teacher did not add any instructions.'} />

            {images.map((image) => (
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
                <Text style={styles.caption} numberOfLines={1}>{image.name}</Text>
              </TouchableOpacity>
            ))}

            {files.length > 0 && (
              <View>
                <Text style={styles.sectionTitle}>Attachments</Text>
                {files.map((file) => (
                  <TouchableOpacity
                    key={file.url}
                    style={styles.file}
                    onPress={() => openFile(file)}
                    activeOpacity={0.8}
                    accessibilityRole="link"
                    accessibilityLabel={`Open file ${file.name}`}
                  >
                    <MaterialCommunityIcons name={fileIcon(file.name)} size={24} color="#111827" />
                    <View style={styles.fileInfo}>
                      <Text style={styles.fileName} numberOfLines={2}>{file.name}</Text>
                      <Text style={styles.fileType}>{fileExtension(file.name).toUpperCase() || 'File'}</Text>
                    </View>
                    <MaterialCommunityIcons name="open-in-new" size={18} color="#6B7280" />
                  </TouchableOpacity>
                ))}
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
    maxWidth: 680,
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
  body: { padding: 20, gap: 20 },
  subject: { flex: 1, fontSize: 12, fontFamily: FontFamily.semibold, color: '#6B7280' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 5 },
  badgeText: { fontSize: 11, fontFamily: FontFamily.bold },
  title: { fontSize: 24, lineHeight: 31, fontFamily: FontFamily.bold, color: '#111827' },
  byline: { marginTop: 6, fontSize: 13, fontFamily: FontFamily.semibold, color: '#6B7280' },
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
  image: {
    width: '100%',
    height: 240,
    borderRadius: BorderRadius.card,
    backgroundColor: '#FAF8F5',
  },
  caption: { marginTop: 6, fontSize: 12, fontFamily: FontFamily.regular, color: '#6B7280', textAlign: 'center' },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    padding: 12,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    backgroundColor: '#FAF8F5',
  },
  fileInfo: { flex: 1 },
  fileName: { fontSize: 13, fontFamily: FontFamily.semibold, color: '#111827' },
  fileType: { fontSize: 11, fontFamily: FontFamily.regular, color: '#6B7280' },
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
