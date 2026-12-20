import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Modal,
  Pressable,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '../../constants/fonts';
import { fetchOpenFeedbackApi, submitFacultyReviewApi, type OpenFeedback } from '../../api/studentFeedback';
import { FeedbackSkeleton } from '../../features/shared/components/skeletons/SharedSkeletons';

interface SubjectItem {
  id: string;
  name: string;
  classSection: string;
  teacherId: string;
  teacherName: string;
  submitted: boolean;
  semester: string;
  ratings: Record<string, number>;
  description: string;
}

const CRITERIA = [
  { id: 'subjectKnowledge', label: 'Subject knowledge' },
  { id: 'teachingClarity', label: 'Clarity of explanation' },
  { id: 'punctuality', label: 'Punctuality' },
  { id: 'doubtResolution', label: 'Clears doubts' },
  { id: 'courseCoverage', label: 'Covers the syllabus' },
] as const;

export default function StudentFeedbackScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [currentScreen, setCurrentScreen] = useState<'select' | 'form'>('select');
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');

  const [availableSemesters, setAvailableSemesters] = useState<string[]>([]);

  // Form state
  const [semester, setSemester] = useState<string>('');
  const [showSemesterModal, setShowSemesterModal] = useState<boolean>(false);
  const [currentRatings, setCurrentRatings] = useState<Record<string, number>>({});
  const [description, setDescription] = useState<string>('');
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingSubjects, setLoadingSubjects] = useState<boolean>(true);

  const [cycle, setCycle] = useState<OpenFeedback['cycle']>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Subjects and teachers come from the student's class; `cycle` is the open survey
  const loadSubjects = useCallback(async () => {
    try {
      const res = await fetchOpenFeedbackApi();
      const list: SubjectItem[] = res.allocations.map((a) => ({
        id: a.id,
        name: a.subjectName,
        classSection: a.classSection,
        teacherId: a.facultyId,
        teacherName: a.facultyName,
        submitted: Boolean(a.hasStudentReviewed),
        semester: a.semester || '',
        ratings: {},
        description: '',
      }));
      const periods = Array.from(new Set(list.map((s) => s.semester).filter(Boolean)));
      setCycle(res.cycle);
      setSubjects(list);
      setAvailableSemesters(periods);
      setSemester((prev) => prev || periods[0] || '');
      setSelectedSubjectId((prev) => (list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
      setLoadError(null);
    } catch (err: any) {
      setLoadError(err?.message || 'Could not load your subjects.');
    } finally {
      setLoadingSubjects(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSubjects();
  }, [loadSubjects]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadSubjects();
    setRefreshing(false);
  }, [loadSubjects]);

  const activeSubject =
    subjects.find((s) => s.id === selectedSubjectId) || subjects[0];

  // Navigate to Form screen for chosen subject
  const openSubjectForm = (subject: SubjectItem) => {
    setSelectedSubjectId(subject.id);
    setSemester(subject.semester || '');
    setCurrentRatings(subject.ratings || {});
    setDescription(subject.description || '');
    setCurrentScreen('form');
  };

  // Set star rating for a specific criterion
  const handleRateCriterion = (criterionId: string, starVal: number) => {
    if (!activeSubject || activeSubject?.submitted) return; // Locked: no modification after submission
    setCurrentRatings((prev) => ({
      ...prev,
      [criterionId]: starVal,
    }));
  };

  // Handle Submit Feedback
  const handleSubmitFeedback = async () => {
    if (!activeSubject || submitting) return;
    if (!cycle) {
      Alert.alert('No Open Survey', 'Your institution is not collecting feedback right now.');
      return;
    }
    if (CRITERIA.some((c) => !currentRatings[c.id])) {
      Alert.alert('Rating Required', 'Please rate every criterion before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      await submitFacultyReviewApi({
        cycleId: cycle.id,
        facultyId: activeSubject.teacherId,
        subjectName: activeSubject.name,
        isAnonymous: true,
        ratings: {
          subjectKnowledge: currentRatings.subjectKnowledge,
          teachingClarity: currentRatings.teachingClarity,
          punctuality: currentRatings.punctuality,
          doubtResolution: currentRatings.doubtResolution,
          courseCoverage: currentRatings.courseCoverage,
        },
        generalComments: description.trim() || undefined,
      });
      Alert.alert('Feedback Submitted', 'Thank you. Your feedback is anonymous.');
      setCurrentScreen('select');
      await loadSubjects();
    } catch (err: any) {
      Alert.alert('Could Not Submit', err?.message || 'Please try again.');
    }
    setSubmitting(false);
  };

  if (loadingSubjects) {
    return (
      <View style={styles.container}>
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Feather name="arrow-left" size={24} color="#111827" />
          </TouchableOpacity>
          <Text style={styles.topBarTitle}>Feedback</Text>
        </View>
        <FeedbackSkeleton />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* â”€â”€â”€ Top Header Bar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => {
            if (currentScreen === 'form') {
              setCurrentScreen('select');
            } else {
              router.back();
            }
          }}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Feather name="arrow-left" size={24} color="#111827" />
        </TouchableOpacity>

        <Text style={styles.topBarTitle}>Feedback</Text>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#000000"
              colors={['#000000']}
              progressBackgroundColor="#FFFFFF"
            />
          }
        >
          {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
              SCREEN 1: SELECT SUBJECT (Matching Image 1)
              â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
          {currentScreen === 'select' ? (
            <View style={styles.screenWrapper}>
              {/* Select Subject Header Card */}
              <View style={styles.selectHeaderCard}>
                <Text style={styles.selectHeaderTitle}>Select Subject</Text>
                <Text style={styles.subjectTeacher}>
                  {loadError
                    ? loadError
                    : !cycle
                    ? 'No feedback survey is open right now.'
                    : `${cycle.title} · closes ${cycle.endDate}`}
                </Text>
              </View>

              {/* Subjects List */}
              <View style={styles.subjectsList}>
                {subjects.map((sub) => {
                  const isSelected = selectedSubjectId === sub.id;

                  return (
                    <TouchableOpacity
                      key={sub.id}
                      style={[
                        styles.subjectCard,
                        isSelected && styles.subjectCardSelected,
                      ]}
                      activeOpacity={0.8}
                      onPress={() => setSelectedSubjectId(sub.id)}
                    >
                      <View style={styles.subjectMetaCol}>
                        <View style={styles.subjectTitleRow}>
                          <Text
                            style={[
                              styles.subjectName,
                              isSelected && styles.subjectNameSelected,
                            ]}
                          >
                            {sub.name}
                          </Text>
                          {sub.submitted && (
                            <View style={styles.submittedPill}>
                              <Text style={styles.submittedPillText}>Submitted</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.subjectTeacher}>
                          {sub.classSection}  |  {sub.teacherName}
                        </Text>
                      </View>

                      <View style={styles.subjectRightWrap}>
                        <View
                          style={[
                            styles.radioCircle,
                            isSelected && styles.radioCircleSelected,
                          ]}
                        >
                          {isSelected && <View style={styles.radioDot} />}
                        </View>
                        <Feather name="chevron-right" size={20} color="#6B7280" />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Continue Button */}
              <TouchableOpacity
                style={styles.continueBtn}
                activeOpacity={0.85}
                onPress={() => activeSubject && openSubjectForm(activeSubject)}
              >
                <Text style={styles.continueBtnText}>Continue</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.continueBtn}
                activeOpacity={0.85}
                onPress={() => router.push('/(student)/campus-feedback' as any)}
              >
                <Text style={styles.continueBtnText}>Review Campus Facilities</Text>
              </TouchableOpacity>
            </View>
          ) : (
            /* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
                SCREEN 2: FEEDBACK FORM (Matching Image 2)
                â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
            <View style={styles.screenWrapper}>
              {/* Subject Info Card */}
              <View style={styles.subjectInfoCard}>
                <View style={styles.subjectTitleRow}>
                  <Text style={styles.formSubjectName}>{activeSubject?.name || ''}</Text>
                  {activeSubject?.submitted && (
                    <View style={styles.submittedPill}>
                      <Text style={styles.submittedPillText}>Submitted (Locked)</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.formClassSection}>{activeSubject?.classSection || ''}</Text>

                {/* Semester Dropdown */}
                <TouchableOpacity
                  style={[
                    styles.semesterDropdown,
                    activeSubject?.submitted && styles.semesterDropdownDisabled,
                  ]}
                  activeOpacity={activeSubject?.submitted ? 1 : 0.8}
                  onPress={() => {
                    if (!activeSubject?.submitted) setShowSemesterModal(true);
                  }}
                >
                  <Text style={styles.semesterDropdownText}>{semester || '—'}</Text>
                  {!activeSubject?.submitted && (
                    <Feather name="chevron-down" size={18} color="#111827" />
                  )}
                </TouchableOpacity>
              </View>

              {/* Already Submitted Locked Warning Banner */}
              {activeSubject?.submitted && (
                <View style={styles.lockedInfoBanner}>
                  <MaterialCommunityIcons name="lock-outline" size={18} color="#B45309" />
                  <Text style={styles.lockedInfoBannerText}>
                    Feedback for this subject has been submitted. No further modifications are allowed.
                  </Text>
                </View>
              )}

              {/* Evaluation Criteria Table */}
              <View style={styles.criteriaCard}>
                {CRITERIA.map((crit, index) => {
                  const currentScore = currentRatings[crit.id] || 0;

                  return (
                    <View
                      key={crit.id}
                      style={[
                        styles.criteriaRow,
                        index < CRITERIA.length - 1 && styles.criteriaRowDivider,
                      ]}
                    >
                      <Text style={styles.criteriaLabel}>{crit.label}</Text>

                      {/* 5 Stars */}
                      <View style={styles.starsRow}>
                        {[1, 2, 3, 4, 5].map((starVal) => {
                          const isFilled = starVal <= currentScore;

                          return (
                            <TouchableOpacity
                              key={starVal}
                              activeOpacity={activeSubject?.submitted ? 1 : 0.7}
                              onPress={() => handleRateCriterion(crit.id, starVal)}
                              disabled={activeSubject?.submitted}
                              style={styles.starBtn}
                            >
                              <MaterialCommunityIcons
                                name={isFilled ? 'star' : 'star-outline'}
                                size={22}
                                color={isFilled ? '#FDC836' : '#9CA3AF'}
                              />
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </View>

              {/* Description Card */}
              <View style={styles.descriptionCard}>
                <Text style={styles.descriptionTitle}>Description</Text>
                <TextInput
                  style={[
                    styles.descriptionInput,
                    activeSubject?.submitted && styles.descriptionInputDisabled,
                  ]}
                  placeholder="Share your overall feedback or suggestions here..."
                  placeholderTextColor="#9CA3AF"
                  multiline
                  numberOfLines={4}
                  maxLength={500}
                  textAlignVertical="top"
                  value={activeSubject?.submitted ? activeSubject?.description || '' : description}
                  onChangeText={setDescription}
                  editable={!activeSubject?.submitted}
                />
                <Text style={styles.charCounterText}>
                  {(activeSubject?.submitted ? activeSubject?.description || '' : description).length}/500
                </Text>
              </View>

              {/* Bottom Action Button */}
              {activeSubject?.submitted ? (
                <View style={styles.submittedLockedBtn}>
                  <MaterialCommunityIcons name="check-circle" size={18} color="#15803D" />
                  <Text style={styles.submittedLockedBtnText}>Feedback Submitted</Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.submitFeedbackBtn}
                  activeOpacity={0.85}
                  onPress={handleSubmitFeedback}
                >
                  <Text style={styles.submitFeedbackBtnText}>Submit Feedback</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* â”€â”€â”€ Semester Selection Modal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <Modal
        visible={showSemesterModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSemesterModal(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setShowSemesterModal(false)}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Select Semester</Text>
            {availableSemesters.length === 0 && (
              <Text style={styles.modalItemText}>No academic period available.</Text>
            )}
            {availableSemesters.map((sem) => (
              <TouchableOpacity
                key={sem}
                style={[styles.modalItem, semester === sem && styles.modalItemActive]}
                onPress={() => {
                  setSemester(sem);
                  setShowSemesterModal(false);
                }}
              >
                <Text style={[styles.modalItemText, semester === sem && styles.modalItemTextActive]}>
                  {sem}
                </Text>
                {semester === sem && <Feather name="check" size={18} color="#111827" />}
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF8F5',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#FAF8F5',
    gap: 12,
  },
  backBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  topBarTitle: {
    fontSize: 20,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },

  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 40,
  },
  screenWrapper: {
    gap: 12,
  },

  /* â”€â”€â”€ Screen 1: Select Subject Styles â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  selectHeaderCard: {
    backgroundColor: '#FFFDF0',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#FEF08A',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  selectHeaderTitle: {
    fontSize: 18,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },

  subjectsList: {
    gap: 10,
  },
  subjectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  subjectCardSelected: {
    backgroundColor: '#FFFDF0',
    borderColor: '#FDC836',
  },
  subjectMetaCol: {
    flex: 1,
    paddingRight: 8,
  },
  subjectTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subjectName: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  subjectNameSelected: {
    color: '#111827',
  },
  subjectTeacher: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    marginTop: 4,
  },
  subjectRightWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: '#FDC836',
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FDC836',
  },

  submittedPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  submittedPillText: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    color: '#15803D',
  },

  continueBtn: {
    backgroundColor: '#FDC836',
    borderRadius: 5,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  continueBtnText: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },

  /* â”€â”€â”€ Screen 2: Feedback Form Styles â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  subjectInfoCard: {
    backgroundColor: '#FFFDF0',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#FEF08A',
    padding: 16,
  },
  formSubjectName: {
    fontSize: 20,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  formClassSection: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    marginTop: 2,
    marginBottom: 12,
  },
  semesterDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  semesterDropdownDisabled: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
  },
  semesterDropdownText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
    color: '#111827',
  },

  lockedInfoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 5,
    padding: 12,
    gap: 8,
  },
  lockedInfoBannerText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#92400E',
    lineHeight: 16,
  },

  criteriaCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingVertical: 6,
    paddingHorizontal: 16,
  },
  criteriaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
  },
  criteriaRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  criteriaLabel: {
    flex: 1,
    fontSize: 14,
    fontFamily: FontFamily.medium,
    color: '#111827',
    paddingRight: 8,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  starBtn: {
    padding: 2,
  },

  descriptionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 16,
  },
  descriptionTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#111827',
    marginBottom: 10,
  },
  descriptionInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 5,
    padding: 12,
    fontSize: 14,
    fontFamily: FontFamily.regular,
    color: '#111827',
    minHeight: 90,
  },
  descriptionInputDisabled: {
    backgroundColor: '#F9FAFB',
    color: '#4B5563',
  },
  charCounterText: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#9CA3AF',
    textAlign: 'right',
    marginTop: 6,
  },

  submitFeedbackBtn: {
    backgroundColor: '#FDC836',
    borderRadius: 5,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  submitFeedbackBtnText: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  submittedLockedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DCFCE7',
    borderRadius: 5,
    paddingVertical: 14,
    gap: 8,
    marginTop: 4,
  },
  submittedLockedBtnText: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#15803D',
  },

  /* â”€â”€â”€ Modal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 300,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    gap: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#111827',
    marginBottom: 6,
  },
  modalItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 5,
  },
  modalItemActive: {
    backgroundColor: '#FFFDF0',
  },
  modalItemText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
    color: '#111827',
  },
  modalItemTextActive: {
    fontFamily: FontFamily.bold,
  },
});
