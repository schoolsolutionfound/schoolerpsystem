import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from 'react-native';
import { Feather } from './common/Icons';
import { InlineSearchDropdown } from './common/InlineSearchDropdown';
import { FontFamily } from '../../../constants/fonts';
import {
  fetchClassSectionsApi,
  fetchRosterApi,
  fetchAttendanceForSlotApi,
  markAttendanceApi,
  fetchTeacherTimetableApi,
} from '../../../api/academics';
import { TeacherAttendanceSkeleton, TeacherReportsSkeleton } from './skeletons';

import { useAttendanceStore } from '../services/attendanceStore';
import { toLocalYMD } from '../../../utils/localDate';
import { loadMyClasses, splitClassSectionName, type MyClass } from '../utils/teacherClasses';

export interface TeacherClassCard {
  id: string;
  className: string;
  sectionName: string;
  subjectName?: string;
  studentCount?: number;
  /** e.g. "Period 2 · 10:00" */
  periodText?: string;
  /** Already saved on the server today, by this teacher or filled from another period. */
  markedToday?: boolean;
}


type Status = 'present' | 'absent';

export function normalizeClassAndSection(rawClassStr?: string): { className: string; sectionName: string } {
  if (!rawClassStr) return { className: '', sectionName: '' };

  const clean = rawClassStr.replace(/^class\s*/i, '').trim();
  const m = clean.match(/^([IVXLCDM]+|\d+)\s*[-_/\s]?\s*([A-Za-z0-9]+)?/i);
  if (!m) return { className: '', sectionName: '' };

  let cls = m[1].toUpperCase();
  const sec = (m[2] || 'A').toUpperCase();

  const numToRoman: Record<string, string> = {
    '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V',
    '6': 'VI', '7': 'VII', '8': 'VIII', '9': 'IX', '10': 'X',
    '11': 'XI', '12': 'XII',
  };
  if (numToRoman[cls]) {
    cls = numToRoman[cls];
  }

  return { className: cls, sectionName: sec };
}

interface AttendanceMarkingViewProps {
  slotId?: string;
  subjectName?: string;
  className?: string;
  sectionName?: string;
  date?: string;
  onBack?: () => void;
  onSaved?: (info?: { slotId?: string; className?: string; subjectName?: string; date?: string }) => void;
}


const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const WEEK_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];


export const AttendanceMarkingView: React.FC<AttendanceMarkingViewProps> = ({
  slotId,
  subjectName,
  className,
  sectionName,
  date,
  onBack,
  onSaved,
}) => {
  const initialClassInfo = useMemo(() => normalizeClassAndSection(className), [className]);

  // Step 1 Selection State: which class card is selected.
  // Initially null when opening from Attendance tab, so first it shows the rectangular container list of classes taken by this teacher!
  // If className was passed (e.g. from Dashboard "Mark"), initialize directly to that class card.
  const [selectedClassCard, setSelectedClassCard] = useState<TeacherClassCard | null>(() => {
    if (className) {
      const parsed = normalizeClassAndSection(className);
      return {
        id: slotId || `prop-${className}-${sectionName || parsed.sectionName}`,
        className: className.toLowerCase().startsWith('class') ? className : `Class ${className}`,
        sectionName: sectionName || parsed.sectionName,
        subjectName: subjectName || '',
      };
    }
    return null;
  });

  // Teacher Assigned Classes & Search
  const [teacherClasses, setTeacherClasses] = useState<TeacherClassCard[]>([]);
  const [loadingToday, setLoadingToday] = useState(true);
  // Classes the admin assigned, whether or not they have a period today.
  const [assignedClasses, setAssignedClasses] = useState<MyClass[]>([]);
  const [classSearchQuery, setClassSearchQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState(subjectName || '');

  // Track marked periods from Zustand store for reactive updates in VIEW 1
  const markedPeriods = useAttendanceStore((state) => state.markedPeriods);

  const [selectedDate, setSelectedDate] = useState(() => {
    if (date) return date;
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });

  const [selectedClass, setSelectedClass] = useState(initialClassInfo.className);
  const [selectedSection, setSelectedSection] = useState(sectionName || initialClassInfo.sectionName);
  const [searchQuery, setSearchQuery] = useState('');

  // Dynamic available classes & sections
  const [availableClasses, setAvailableClasses] = useState<string[]>([]);
  const [availableSections, setAvailableSections] = useState<string[]>([]);

  // Active inline dropdown selector: 'class' | 'section' | 'date' | null
  const [openDropdown, setOpenDropdown] = useState<'class' | 'section' | 'date' | null>(null);

  // Calendar month navigator view
  const [calendarViewDate, setCalendarViewDate] = useState(() => new Date());

  // Editing state: Attendance is fixed once marked. Can only change when Edit is active.
  const [isAllEditable, setIsAllEditable] = useState(false);
  const [editingStudentIds, setEditingStudentIds] = useState<Set<string>>(new Set());

  // Dynamic attendance store keyed by: `${class}_${section}_${date}`
  const [attendanceRecords, setAttendanceRecords] = useState<Record<string, Record<string, Status>>>({});

  // Current active roster
  const [roster, setRoster] = useState<any[]>([]);

  const [locked, setLocked] = useState(false);
  // Whether this register is already saved, and whether marks changed since then.
  const [isSaved, setIsSaved] = useState(false);
  // Set when this register was filled in from another period of the same session.
  const [filledFrom, setFilledFrom] = useState<{ periodLabel?: string; teacherName?: string } | null>(null);
  const [hasUnsavedMarks, setHasUnsavedMarks] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Storage key for current selection
  const currentKey = `${selectedClass}_${selectedSection}_${selectedDate}`;

  // Formatted date label e.g. "19 Oct 2026"
  const formattedDate = useMemo(() => {
    if (!selectedDate) return '';
    const parts = selectedDate.split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      return `${d} ${MONTH_SHORT[m] || ''} ${y}`;
    }
    return selectedDate;
  }, [selectedDate]);

  const [refreshing, setRefreshing] = useState(false);

  // Load teacher's dynamic classes from timetable API
  const loadTimetableClasses = useCallback(async () => {
    loadMyClasses()
      .then(setAssignedClasses)
      .catch((err: any) => console.warn('[Attendance] Could not load assigned classes:', err?.message));
    try {
      const ttRes: any = await fetchTeacherTimetableApi();
      if (ttRes?.periods && Array.isArray(ttRes.periods) && ttRes.periods.length > 0) {
        const cardMap = new Map<string, TeacherClassCard>();
        ttRes.periods.forEach((p: any, idx: number) => {
          const rawName = p.classSectionName || p.classSection?.name || '';
          const sub = p.subject?.name || p.subjectName || '';
          if (rawName) {
            const { className: cName, sectionName: sName } = splitClassSectionName(rawName, p.classSection?.section);
            const fullCls = cName.toLowerCase().startsWith('class') ? cName : `Class ${cName}`;
            // Each period keeps its own register, so the same class twice a day is two cards.
            const key = p.id || `${fullCls}_${sName}_${sub}`;
            if (!cardMap.has(key)) {
              cardMap.set(key, {
                id: p.id || `tc-dyn-${idx}`,
                className: fullCls,
                sectionName: sName,
                subjectName: sub,
                studentCount: p.studentCount || 0,
                periodText: [p.period?.label, p.period?.startTime].filter(Boolean).join(' · '),
                markedToday: Boolean(p.attendanceMarked),
              });
            }
          }
        });
        setTeacherClasses(Array.from(cardMap.values()));
      } else {
        setTeacherClasses([]);
      }
    } catch {
      // Keep defaults
    } finally {
      setLoadingToday(false);
    }
  }, []);

  useEffect(() => {
    loadTimetableClasses();
  }, [loadTimetableClasses]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadTimetableClasses();
    setRefreshing(false);
  }, [loadTimetableClasses]);

  // Filter classes taken by this teacher by search query
  const filteredTeacherClasses = useMemo(() => {
    if (!classSearchQuery.trim()) return teacherClasses;
    const q = classSearchQuery.toLowerCase().trim();
    return teacherClasses.filter(
      (c) =>
        c.className.toLowerCase().includes(q) ||
        c.sectionName.toLowerCase().includes(q) ||
        (c.subjectName && c.subjectName.toLowerCase().includes(q))
    );
  }, [teacherClasses, classSearchQuery]);

  // Assigned classes and subjects with nothing on today's timetable.
  const classesWithoutPeriodToday = useMemo(() => {
    const today = new Set(teacherClasses.map((c) => `${c.className}_${c.sectionName}_${c.subjectName || ''}`.toLowerCase()));
    const q = classSearchQuery.toLowerCase().trim();
    return assignedClasses
      .flatMap((c) =>
        c.subjects.map((subject) => ({
          key: `${c.id}_${subject}`,
          className: c.className,
          sectionName: c.sectionName,
          subject,
        }))
      )
      .filter((c) => !today.has(`${c.className}_${c.sectionName}_${c.subject}`.toLowerCase()))
      .filter((c) => !q || `${c.className} ${c.sectionName} ${c.subject}`.toLowerCase().includes(q));
  }, [assignedClasses, teacherClasses, classSearchQuery]);

  // Check if attendance is already marked today for this class card
  const isCardMarked = useCallback(
    (item: TeacherClassCard) => {
      const today = selectedDate || toLocalYMD();
      if (item.markedToday && today === toLocalYMD()) return true;
      const norm = normalizeClassAndSection(item.className);
      const fullClsStr = `${item.className}-${item.sectionName}`;
      const normClsStr = `Class ${norm.className}-${item.sectionName}`;
      return (
        useAttendanceStore.getState().isPeriodMarked(item.id, today, fullClsStr, item.subjectName) ||
        useAttendanceStore.getState().isPeriodMarked(item.id, today, normClsStr, item.subjectName) ||
        useAttendanceStore.getState().isPeriodMarked(item.id, today, `${norm.className}-${item.sectionName}`, item.subjectName)
      );
    },
    [selectedDate, markedPeriods]
  );

  // Handle card selection from rectangular class list
  const handleSelectClass = (card: TeacherClassCard) => {
    const norm = normalizeClassAndSection(card.className);
    setSelectedClass(norm.className);
    setSelectedSection(card.sectionName || norm.sectionName);
    if (card.subjectName) {
      setSelectedSubject(card.subjectName);
    }
    setSelectedClassCard(card);
  };

  // Back action from VIEW 2 (returns to VIEW 1 or caller if onBack passed)
  const handleBackFromDetail = () => {
    if (onBack) {
      onBack();
    } else {
      setSelectedClassCard(null);
    }
  };

  // Synchronize subjectName prop changes
  useEffect(() => {
    if (subjectName) {
      setSelectedSubject(subjectName);
    }
  }, [subjectName]);

  // Load backend classes and sections dynamically
  useEffect(() => {
    fetchClassSectionsApi()
      .then((res: any) => {
        if (Array.isArray(res) && res.length > 0) {
          const classSet = new Set<string>();
          const sectionSet = new Set<string>();
          res.forEach((cs: any) => {
            const name = (cs.name || '').trim();
            const parts = name.split('-');
            if (parts[0]) {
              const c = parts[0].replace(/class/i, '').trim();
              if (c) classSet.add(c);
            }
            if (parts[1]) {
              const s = parts[1].trim();
              if (s) sectionSet.add(s);
            }
            if (cs.section) sectionSet.add(cs.section.trim());
          });
          setAvailableClasses(Array.from(classSet));
          setAvailableSections(Array.from(sectionSet));
        }
      })
      .catch(() => {
        // Keep defaults on failure
      });
  }, []);

  // Synchronize class and section whenever className prop changes
  useEffect(() => {
    if (className) {
      const parsed = normalizeClassAndSection(className);
      setSelectedClass(parsed.className);
      if (sectionName) {
        setSelectedSection(sectionName);
      } else if (parsed.sectionName) {
        setSelectedSection(parsed.sectionName);
      }
      setSelectedClassCard({
        id: slotId || `prop-${className}-${sectionName || parsed.sectionName}`,
        className: className.toLowerCase().startsWith('class') ? className : `Class ${className}`,
        sectionName: sectionName || parsed.sectionName,
        subjectName: subjectName || '',
      });
      setAvailableClasses((prev) => {
        if (!prev.includes(parsed.className)) {
          return [...prev, parsed.className];
        }
        return prev;
      });
    }
  }, [className, sectionName, subjectName, slotId]);

  useEffect(() => {
    setIsAllEditable(false);
    setEditingStudentIds(new Set());
    setIsSaved(false);
    setFilledFrom(null);
    setHasUnsavedMarks(false);
    setRoster([]);
  }, [selectedClass, selectedSection, selectedDate]);

  // Restore saved attendance from useAttendanceStore if available
  useEffect(() => {
    const activeSlotId = slotId || selectedClassCard?.id;
    const activeClassName = selectedClassCard?.className
      ? `${selectedClassCard.className}-${selectedSection}`
      : className;
    const activeSub = selectedSubject || subjectName || selectedClassCard?.subjectName;

    const savedRecord = useAttendanceStore
      .getState()
      .getAttendanceRecord(activeSlotId || '', selectedDate, activeClassName, activeSub);
    if (savedRecord && savedRecord.marks) {
      setAttendanceRecords((prev) => ({
        ...prev,
        [currentKey]: { ...(prev[currentKey] || {}), ...savedRecord.marks },
      }));
    }
  }, [slotId, selectedDate, className, subjectName, currentKey, selectedClassCard, selectedSubject, selectedSection]);

  // Fetch real slot attendance if a live slot is connected
  const loadSlotData = useCallback(async () => {
    const activeSlotId = slotId || selectedClassCard?.id;
    if (
      !activeSlotId ||
      activeSlotId.startsWith('demo-') ||
      activeSlotId.startsWith('prop-') ||
      activeSlotId.startsWith('tc-')
    ) {
      setLoadError('No timetable slot is connected to this class.');
      setRoster([]);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const [rosterRes, existingRes] = await Promise.all([
        fetchRosterApi(activeSlotId),
        fetchAttendanceForSlotApi(activeSlotId, selectedDate),
      ]);

      if (rosterRes?.students?.length) {
        const students = rosterRes.students.map((s: any) => {
          const usnVal = s.rollNoOrUSN || s.studentUsn || s.rollNo || '';
          return {
            id: s.id,
            usn: usnVal,
            admissionNo: usnVal,
            fullName: s.fullName || s.name || '',
            attendancePercentage: s.attendancePercentage,
          };
        });
        setRoster(students);
      } else {
        setRoster([]);
      }

      if (rosterRes?.classSection?.name) {
        const parts = rosterRes.classSection.name.split('-');
        if (parts[0]) setSelectedClass(parts[0].replace(/class/i, '').trim() || parts[0]);
        if (parts[1]) setSelectedSection(parts[1].trim());
      }

      setLocked(existingRes?.record?.status === 'locked');
      // A register that has never been saved starts editable; saved attendance
      // stays protected until the teacher taps Edit / the row pencil.
      setIsSaved(!!existingRes?.record);
      setFilledFrom(existingRes?.filledFrom || null);
      setHasUnsavedMarks(false);
      setIsAllEditable(!existingRes?.record);
      setEditingStudentIds(new Set());
      const initial: Record<string, Status> = {};
      if (existingRes?.record) {
        for (const e of existingRes.entries || []) {
          initial[e.studentId] = e.attendanceStatus === 'absent' ? 'absent' : 'present';
        }
      }
      setAttendanceRecords((prev) => ({
        ...prev,
        [currentKey]: initial,
      }));
    } catch (error: any) {
      setRoster([]);
      setLocked(false);
      setAttendanceRecords((prev) => ({ ...prev, [currentKey]: {} }));
      setLoadError(error?.message || 'Could not load the attendance register.');
    } finally {
      setLoading(false);
    }
  }, [slotId, selectedClassCard?.id, selectedDate, currentKey]);

  useEffect(() => {
    loadSlotData();
  }, [loadSlotData]);

  // Current marks for selected class-section-date
  const marks = useMemo(() => {
    return attendanceRecords[currentKey] || {};
  }, [attendanceRecords, currentKey]);

  // Check if a specific student is currently editable
  const isRowEditable = (studentId: string) => {
    if (locked) return false;
    return isAllEditable || editingStudentIds.has(studentId);
  };

  // Toggle single student edit mode
  const toggleStudentEdit = (studentId: string) => {
    if (locked) return;
    if (isAllEditable) return;
    setEditingStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  // Global edit toggle
  const toggleGlobalEdit = () => {
    if (locked) return;
    if (isAllEditable) {
      setIsAllEditable(false);
      setEditingStudentIds(new Set());
    } else {
      setIsAllEditable(true);
      setEditingStudentIds(new Set());
    }
  };

  // A saved register nobody is changing offers Edit instead of Save.
  const showEditButton =
    isSaved && !locked && !isAllEditable && editingStudentIds.size === 0 && !hasUnsavedMarks;

  // Status toggle (only permitted when row is editable)
  const toggleStudentStatus = (studentId: string, status: Status) => {
    if (locked) return;
    if (!isRowEditable(studentId)) {
      Alert.alert(
        'Attendance Locked',
        'Tap Edit Attendance below, or the pencil next to this student, to change it.'
      );
      return;
    }
    setHasUnsavedMarks(true);
    setAttendanceRecords((prev) => ({
      ...prev,
      [currentKey]: {
        ...(prev[currentKey] || {}),
        [studentId]: status,
      },
    }));
  };

  // Mark all present (only when editing is active)
  const markAllPresent = () => {
    if (locked) return;
    if (!isAllEditable) {
      Alert.alert(
        'Attendance Locked',
        'Tap Edit Attendance below before changing the whole class.'
      );
      return;
    }
    const all: Record<string, Status> = {};
    roster.forEach((s) => {
      all[s.id] = 'present';
    });
    setHasUnsavedMarks(true);
    setAttendanceRecords((prev) => ({
      ...prev,
      [currentKey]: all,
    }));
  };

  // Mark all absent (only when editing is active)
  const markAllAbsent = () => {
    if (locked) return;
    if (!isAllEditable) {
      Alert.alert(
        'Attendance Locked',
        'Tap Edit Attendance below before changing the whole class.'
      );
      return;
    }
    const all: Record<string, Status> = {};
    roster.forEach((s) => {
      all[s.id] = 'absent';
    });
    setHasUnsavedMarks(true);
    setAttendanceRecords((prev) => ({
      ...prev,
      [currentKey]: all,
    }));
  };

  // Filter students by name or USN
  const filteredRoster = useMemo(() => {
    if (!searchQuery.trim()) return roster;
    const q = searchQuery.toLowerCase().trim();
    return roster.filter(
      (s) =>
        (s.fullName || '').toLowerCase().includes(q) ||
        (s.usn || '').toLowerCase().includes(q) ||
        (s.admissionNo || '').toLowerCase().includes(q)
    );
  }, [roster, searchQuery]);

  // Dynamic Counts (Total, Present, Absent)
  const counts = useMemo(() => {
    let p = 0;
    let a = 0;
    roster.forEach((s) => {
      if (marks[s.id] === 'absent') a++;
      if (marks[s.id] === 'present') p++;
    });
    return { total: roster.length, present: p, absent: a, unmarked: roster.length - p - a };
  }, [roster, marks]);

  // Save Attendance
  const handleSave = async () => {
    if (roster.length === 0) return;
    if (loadError) {
      Alert.alert('Unable to Save', 'Reload the attendance register before saving.');
      return;
    }
    const unmarkedStudents = roster.filter((student) => !marks[student.id]);
    if (unmarkedStudents.length > 0) {
      Alert.alert(
        'Attendance Incomplete',
        `Mark present or absent for all students. ${unmarkedStudents.length} still unmarked.`
      );
      return;
    }
    const activeSlotId = slotId || selectedClassCard?.id;
    if (!activeSlotId || activeSlotId.startsWith('demo-') || activeSlotId.startsWith('tc-') || activeSlotId.startsWith('prop-')) {
      Alert.alert('Unable to Save', 'No timetable slot is connected to this class.');
      return;
    }
    setSaving(true);
    const activeClassName = selectedClassCard?.className
      ? `${selectedClassCard.className}-${selectedSection}`
      : (className || `Class ${selectedClass}-${selectedSection}`);
    const activeSubject = selectedSubject || subjectName || selectedClassCard?.subjectName || '';

    try {
      const entries = roster.map((s) => ({
        studentId: s.id,
        attendanceStatus: marks[s.id],
      }));
      const saved: any = await markAttendanceApi({ timetableSlotId: activeSlotId, date: selectedDate, entries });

      useAttendanceStore.getState().markPeriodAttendance({
        slotId: activeSlotId,
        date: selectedDate,
        className: activeClassName,
        normalizedClass: selectedClass,
        normalizedSection: selectedSection,
        subjectName: activeSubject,
        presentCount: counts.present,
        absentCount: counts.absent,
        totalStudents: roster.length,
        marks: { ...marks },
      });

      setIsSaved(true);
      setFilledFrom(null);
      setHasUnsavedMarks(false);
      loadTimetableClasses();
      const filled = Number(saved?.filledPeriods) || 0;
      const filledNote = filled > 0
        ? `\n\nThe other ${filled} ${saved.session} ${filled === 1 ? 'period was' : 'periods were'} filled in too. Each period's teacher can still change theirs.`
        : '';
      setIsAllEditable(false);
      setEditingStudentIds(new Set());
      Alert.alert(
        'Attendance Saved',
        `Attendance for Class ${selectedClass}-${selectedSection} on ${formattedDate} has been saved.${filledNote}`
      );
      onSaved?.({
        slotId: activeSlotId,
        className: activeClassName,
        subjectName: activeSubject,
        date: selectedDate,
      });
    } catch (err: any) {
      if (err?.code === 'INVALID_STUDENT') {
        // A student moved class while this register was open; show the current list first.
        await loadSlotData();
        Alert.alert('Student List Changed', 'A student has moved to another class. The list has been updated. Please check the attendance and save again.');
        return;
      }
      Alert.alert('Error', err?.message || 'Failed to save attendance');
    } finally {
      setSaving(false);
    }
  };



  // Calendar Days Computation
  const calendarDays = useMemo(() => {
    const year = calendarViewDate.getFullYear();
    const month = calendarViewDate.getMonth();

    const firstDay = new Date(year, month, 1).getDay(); // 0 = Sun
    const totalDays = new Date(year, month + 1, 0).getDate();
    const prevMonthTotalDays = new Date(year, month, 0).getDate();

    const cells: { day: number; currentMonth: boolean; dateStr: string }[] = [];

    // Preceding days from previous month
    for (let i = firstDay - 1; i >= 0; i--) {
      const d = prevMonthTotalDays - i;
      const prevM = month === 0 ? 11 : month - 1;
      const prevY = month === 0 ? year - 1 : year;
      const mm = String(prevM + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ day: d, currentMonth: false, dateStr: `${prevY}-${mm}-${dd}` });
    }

    // Days in current month
    for (let d = 1; d <= totalDays; d++) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ day: d, currentMonth: true, dateStr: `${year}-${mm}-${dd}` });
    }

    // Trailing days
    const remaining = 7 - (cells.length % 7);
    if (remaining < 7) {
      for (let d = 1; d <= remaining; d++) {
        const nextM = month === 11 ? 0 : month + 1;
        const nextY = month === 11 ? year + 1 : year;
        const mm = String(nextM + 1).padStart(2, '0');
        const dd = String(d).padStart(2, '0');
        cells.push({ day: d, currentMonth: false, dateStr: `${nextY}-${mm}-${dd}` });
      }
    }

    return cells;
  }, [calendarViewDate]);

  const shiftCalendarMonth = (delta: number) => {
    setCalendarViewDate((prev) => {
      const d = new Date(prev);
      d.setMonth(prev.getMonth() + delta);
      return d;
    });
  };

  // =========================================================================
  // VIEW 1: FIRST SHOW THE CLASSES TAKEN BY THIS TEACHER IN RECTANGULAR BOXES
  // =========================================================================
  if (!selectedClassCard) {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.classesScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets={true}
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
          {/* Header */}
          <View style={styles.classesHeader}>
            <Text style={styles.classesHeaderTitle}>Attendance</Text>
          </View>

          {/* Search Box */}
          <View style={styles.classSearchBox}>
            <Feather name="search" size={16} color="#9CA3AF" />
            <TextInput
              style={styles.classSearchInput}
              placeholder="Search class, section or subject..."
              placeholderTextColor="#9CA3AF"
              value={classSearchQuery}
              onChangeText={setClassSearchQuery}
              returnKeyType="search"
            />
            {classSearchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setClassSearchQuery('')} hitSlop={8}>
                <Feather name="x" size={15} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          {/* Assigned Classes Section */}
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitleText}>CLASSES TAKEN BY YOU</Text>
            <View style={styles.classCountPill}>
              <Text style={styles.classCountText}>
                {loadingToday ? '...' : `${filteredTeacherClasses.length} ${filteredTeacherClasses.length === 1 ? 'Class' : 'Classes'}`}
              </Text>
            </View>
          </View>

          {/* Rectangular Containers List */}
          <View style={styles.classListWrap}>
            {loadingToday ? (
              <TeacherReportsSkeleton />
            ) : filteredTeacherClasses.length === 0 ? (
              <View style={styles.emptyClassesCard}>
                <Text style={styles.emptyClassesText}>
                  {classSearchQuery.trim() ? 'No matching classes found' : 'You have no periods on the timetable today'}
                </Text>
              </View>
            ) : (
              filteredTeacherClasses.map((item) => {
                const marked = isCardMarked(item);
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.rectangularClassCard}
                    activeOpacity={0.8}
                    onPress={() => handleSelectClass(item)}
                  >
                    <View style={styles.classCardLeft}>
                      <View style={styles.classCardTextWrap}>
                        <View style={styles.classNameSectionRow}>
                          <Text style={styles.cardClassName}>{item.className}</Text>
                          <Text style={styles.cardSectionText}>Section {item.sectionName}</Text>
                        </View>
                        {/* Subject Display */}
                        <View style={styles.cardSubjectRow}>
                          <Text style={styles.cardSubjectText}>
                            {[item.subjectName || 'General', item.periodText].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View style={styles.classCardRight}>
                      {marked ? (
                        <View style={styles.markedBadge}>
                          <Feather name="check" size={12} color="#047857" />
                          <Text style={styles.markedBadgeText}>Marked</Text>
                        </View>
                      ) : (
                        <View style={styles.takeAttendanceBtn}>
                          <Text style={styles.takeAttendanceBtnText}>Mark Attendance</Text>
                        </View>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>

          {classesWithoutPeriodToday.length > 0 && (
            <>
              <View style={[styles.sectionTitleRow, styles.otherClassesTitle]}>
                <Text style={styles.sectionTitleText}>NO PERIOD TODAY</Text>
              </View>
              <View style={styles.classListWrap}>
                {classesWithoutPeriodToday.map((item) => (
                  <TouchableOpacity
                    key={item.key}
                    style={styles.rectangularClassCard}
                    activeOpacity={0.8}
                    onPress={() =>
                      Alert.alert(
                        'No Period Today',
                        `Attendance is marked for a timetable period, and ${item.className} ${item.sectionName} has no ${item.subject} period with you today. If it should, ask your admin to add it to the timetable.`
                      )
                    }
                  >
                    <View style={styles.classCardLeft}>
                      <View style={styles.classCardTextWrap}>
                        <View style={styles.classNameSectionRow}>
                          <Text style={styles.cardClassName}>{item.className}</Text>
                          {item.sectionName ? <Text style={styles.cardSectionText}>Section {item.sectionName}</Text> : null}
                        </View>
                        <View style={styles.cardSubjectRow}>
                          <Text style={styles.cardSubjectText}>{item.subject}</Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // =========================================================================
  // VIEW 2: CURRENT ATTENDANCE PAGE (OPENS AFTER CLICKING A CLASS CARD)
  // =========================================================================
  const displayClassTitle =
    selectedClassCard?.className ||
    (selectedClass.toLowerCase().startsWith('class') ? selectedClass : `Class ${selectedClass}`);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets={true}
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
        {/* Top Navigation Bar: Back button, Class & Section, Subject badge, Change Class */}
        <View style={styles.topNavRow}>
          <TouchableOpacity
            style={styles.topNavBackBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={handleBackFromDetail}
          >
            <Feather name="arrow-left" size={18} color="#171717" />
          </TouchableOpacity>
          <View style={styles.topNavTextWrap}>
            <Text style={styles.topNavTitle}>
              {displayClassTitle} · Section {selectedSection}
            </Text>
            {/* Subject Display in Top Nav */}
            <View style={styles.topNavSubjectBadge}>
              <Text style={styles.topNavSubjectText}>{selectedSubject}</Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.changeClassBtn}
            activeOpacity={0.8}
            onPress={() => setSelectedClassCard(null)}
          >
            <Text style={styles.changeClassBtnText}>Change Class</Text>
          </TouchableOpacity>
        </View>

        {/* Date Selector Row */}
        <View style={styles.dateSelectorRow}>
          <View style={styles.dateSelectorCol}>
            <Text style={styles.dateSelectorLabel}>Date</Text>
            <TouchableOpacity
              style={[
                styles.dateSelectorBox,
                openDropdown === 'date' && styles.selectorBoxActive,
              ]}
              activeOpacity={0.75}
              onPress={() => {
                if (selectedDate) {
                  const parts = selectedDate.split('-').map(Number);
                  setCalendarViewDate(new Date(parts[0], parts[1] - 1, parts[2]));
                }
                setOpenDropdown(openDropdown === 'date' ? null : 'date');
              }}
            >
              <View style={styles.dateBoxLeft}>
                <Feather name="calendar" size={14} color="#0284C7" />
                <Text style={styles.dateBoxText}>{formattedDate}</Text>
              </View>
              <Feather
                name={openDropdown === 'date' ? 'chevron-up' : 'chevron-down'}
                size={14}
                color={openDropdown === 'date' ? '#0284C7' : '#4B5563'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Inline Calendar Card for Date */}
        {openDropdown === 'date' && (
          <View style={styles.inlineCardWrapper}>
            <View style={styles.inlineCalendarCard}>
              <View style={styles.calendarHeaderRow}>
                <Text style={styles.calendarHeaderTitle}>Select Date</Text>
                <TouchableOpacity onPress={() => setOpenDropdown(null)} hitSlop={8}>
                  <Feather name="chevron-up" size={17} color="#64748B" />
                </TouchableOpacity>
              </View>

              {/* Month Navigation */}
              <View style={styles.calendarNavRow}>
                <TouchableOpacity
                  style={styles.calNavBtn}
                  onPress={() => shiftCalendarMonth(-1)}
                  hitSlop={8}
                >
                  <Feather name="chevron-left" size={17} color="#1F2937" />
                </TouchableOpacity>
                <Text style={styles.calMonthTitle}>
                  {MONTH_NAMES[calendarViewDate.getMonth()]} {calendarViewDate.getFullYear()}
                </Text>
                <TouchableOpacity
                  style={styles.calNavBtn}
                  onPress={() => shiftCalendarMonth(1)}
                  hitSlop={8}
                >
                  <Feather name="chevron-right" size={17} color="#1F2937" />
                </TouchableOpacity>
              </View>

              {/* Day of Week Labels */}
              <View style={styles.calWeekRow}>
                {WEEK_DAYS.map((wd) => (
                  <Text key={wd} style={styles.calWeekText}>
                    {wd}
                  </Text>
                ))}
              </View>

              {/* Days Grid */}
              <View style={styles.calGrid}>
                {calendarDays.map((cell, idx) => {
                  const isSelected = selectedDate === cell.dateStr;
                  return (
                    <TouchableOpacity
                      key={`${cell.dateStr}-${idx}`}
                      style={[
                        styles.calCell,
                        isSelected && styles.calCellSelected,
                      ]}
                      activeOpacity={0.7}
                      onPress={() => {
                        setSelectedDate(cell.dateStr);
                        setOpenDropdown(null);
                      }}
                    >
                      <Text
                        style={[
                          styles.calCellText,
                          !cell.currentMonth && styles.calCellTextDim,
                          isSelected && styles.calCellTextSelected,
                        ]}
                      >
                        {cell.day}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Quick Today & Close Footer */}
              <View style={styles.calFooter}>
                <TouchableOpacity
                  style={styles.calTodayBtn}
                  onPress={() => {
                    const d = new Date();
                    const yyyy = d.getFullYear();
                    const mm = String(d.getMonth() + 1).padStart(2, '0');
                    const dd = String(d.getDate()).padStart(2, '0');
                    setSelectedDate(`${yyyy}-${mm}-${dd}`);
                    setOpenDropdown(null);
                  }}
                >
                  <Text style={styles.calTodayText}>Today</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.calCloseBtn}
                  onPress={() => setOpenDropdown(null)}
                >
                  <Text style={styles.calCloseText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {/* 3. Summary Stat Cards (Dynamically computed: Total Students, Present, Absent) */}
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Total Students</Text>
            <Text style={styles.statNumber}>{counts.total}</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Present</Text>
            <Text style={styles.statNumber}>{counts.present}</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Absent</Text>
            <Text style={styles.statNumber}>{counts.absent}</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Unmarked</Text>
            <Text style={styles.statNumber}>{counts.unmarked}</Text>
          </View>
        </View>

        {/* 4. Student Search Bar */}
        <View style={styles.searchBar}>
          <Feather name="search" size={16} color="#9CA3AF" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search student name or USN..."
            placeholderTextColor="#9CA3AF"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
              <Feather name="x" size={15} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>

        {filledFrom && !loading && !loadError && (
          <Text style={styles.filledNote}>
            Filled in from {filledFrom.periodLabel || 'another period'}
            {filledFrom.teacherName ? `, marked by ${filledFrom.teacherName}` : ''}.
            {locked ? '' : ' If anyone left or arrived since, tap Edit Attendance to change this period.'}
          </Text>
        )}

        {/* 5. Student Attendance Table */}
        {loadError ? (
          <View style={styles.loadErrorCard}>
            <Feather name="alert-circle" size={22} color="#B91C1C" />
            <Text style={styles.loadErrorTitle}>Attendance register unavailable</Text>
            <Text style={styles.loadErrorText}>{loadError}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={loadSlotData}>
              <Text style={styles.retryButtonText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : loading ? (
          <TeacherAttendanceSkeleton />
        ) : (
          <View style={styles.tableCard}>
            {/* Table Header */}
            <View style={styles.tableHeaderRow}>
              <Text style={[styles.thText, styles.colIndex]} numberOfLines={1}>#</Text>
              <Text style={[styles.thText, styles.colUsn]} numberOfLines={1}>USN</Text>
              <Text style={[styles.thText, styles.colName]} numberOfLines={1}>Student Name</Text>
              <Text style={[styles.thText, styles.colPercent]} numberOfLines={1}>%</Text>
              <Text style={[styles.thText, styles.colAttendance]} numberOfLines={1}>Attendance</Text>
              <TouchableOpacity
                style={styles.colEditHeader}
                activeOpacity={0.6}
                hitSlop={8}
                onPress={toggleGlobalEdit}
              >
                <Feather
                  name={isAllEditable ? 'check' : 'edit-2'}
                  size={13}
                  color={isAllEditable ? '#15803D' : '#64748B'}
                />
              </TouchableOpacity>
            </View>

            {/* Table Rows */}
            {filteredRoster.map((student, i) => {
              const status = marks[student.id];
              const isPresent = status === 'present';
              const isAbsent = status === 'absent';
              const editable = isRowEditable(student.id);
              const pct = typeof student.attendancePercentage === 'number' ? student.attendancePercentage : null;

              return (
                <View key={student.id} style={styles.tableRow}>
                  <Text style={[styles.tdText, styles.colIndex]}>{i + 1}</Text>
                  <Text style={[styles.tdUsn, styles.colUsn]} numberOfLines={1}>
                    {student.usn || student.admissionNo}
                  </Text>
                  <Text style={[styles.tdName, styles.colName]} numberOfLines={1}>
                    {student.fullName}
                  </Text>
                  <View style={styles.colPercent}>
                    <Text
                      style={[
                        styles.tdPercent,
                        {
                          color: pct !== null && pct < 75 ? '#DC2626' : '#171717',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {pct === null ? '—' : `${pct}%`}
                    </Text>
                  </View>

                  {/* Attendance Toggle Buttons */}
                  <View style={styles.colAttendance}>
                    <TouchableOpacity
                      style={[
                        styles.statusBtn,
                        isPresent ? styles.presentActive : styles.btnInactive,
                        !editable && styles.statusBtnFixed,
                      ]}
                      onPress={() => toggleStudentStatus(student.id, 'present')}
                      activeOpacity={editable ? 0.8 : 1}
                    >
                      <Feather
                        name="check"
                        size={15}
                        color={isPresent ? '#15803D' : '#9CA3AF'}
                      />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.statusBtn,
                        isAbsent ? styles.absentActive : styles.btnInactive,
                        !editable && styles.statusBtnFixed,
                      ]}
                      onPress={() => toggleStudentStatus(student.id, 'absent')}
                      activeOpacity={editable ? 0.8 : 1}
                    >
                      <Feather
                        name="x"
                        size={15}
                        color={isAbsent ? '#DC2626' : '#9CA3AF'}
                      />
                    </TouchableOpacity>
                  </View>

                  {/* Specific Student Edit Icon (without bg box) */}
                  <TouchableOpacity
                    style={styles.colEdit}
                    activeOpacity={0.6}
                    hitSlop={8}
                    onPress={() => toggleStudentEdit(student.id)}
                  >
                    <Feather
                      name={editable ? 'check' : 'edit-2'}
                      size={13}
                      color={editable ? '#15803D' : '#64748B'}
                    />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}

        {/* 6. Bulk Action Controls (Mark All Present & Mark All Absent) */}
        <View style={styles.bulkRow}>
          <TouchableOpacity
            style={[
              styles.markAllPresentBtn,
              !isAllEditable && styles.bulkBtnLocked,
            ]}
            onPress={markAllPresent}
            disabled={locked}
            activeOpacity={isAllEditable ? 0.82 : 0.9}
          >
            <Text style={[styles.markAllPresentText, !isAllEditable && styles.bulkBtnLockedText]}>
              Mark All Present
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.markAllAbsentBtn,
              !isAllEditable && styles.bulkBtnLocked,
            ]}
            onPress={markAllAbsent}
            disabled={locked}
            activeOpacity={isAllEditable ? 0.82 : 0.9}
          >
            <Text style={[styles.markAllAbsentText, !isAllEditable && styles.bulkBtnLockedText]}>
              Mark All Absent
            </Text>
          </TouchableOpacity>
        </View>

        {/* 7. Save / Edit Attendance Button */}
        <TouchableOpacity
          style={[styles.saveBtn, showEditButton && styles.editBtn, locked && styles.bulkBtnLocked]}
          onPress={showEditButton ? toggleGlobalEdit : handleSave}
          disabled={saving || locked || loading}
          accessibilityRole="button"
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#111827" />
          ) : (
            <Text style={styles.saveBtnText}>
              {locked ? 'Attendance Locked' : showEditButton ? 'Edit Attendance' : 'Save Attendance'}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFA',
  },
  // VIEW 1: Classes Taken By You styles
  classesScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 100,
  },
  classesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    gap: 10,
  },
  classesHeaderTitle: {
    fontSize: 20,
    fontFamily: FontFamily.extrabold,
    color: '#111827',
  },
  otherClassesTitle: {
    marginTop: 20,
  },
  classesBackBtn: {
    padding: 4,
    marginRight: 2,
  },
  classSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 42,
    gap: 8,
    marginBottom: 16,
  },
  classSearchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: FontFamily.regular,
    color: '#171717',
    paddingVertical: 0,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitleText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#6B7280',
    letterSpacing: 0.5,
  },
  classCountPill: {
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  classCountText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  classListWrap: {
    gap: 10,
  },
  rectangularClassCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 8,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  classCardLeft: {
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  classCardTextWrap: {
    flex: 1,
    gap: 2,
  },
  classNameSectionRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 8,
  },
  cardClassName: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  cardSectionText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#4B5563',
  },
  cardSubjectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  cardSubjectText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  classCardRight: {
    marginLeft: 10,
  },
  takeAttendanceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#F4C430',
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 5,
  },
  takeAttendanceBtnText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  markedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    width: 126,
    height: 32,
    borderRadius: 5,
  },
  markedBadgeText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#047857',
  },
  emptyClassesCard: {
    paddingHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 8,
    paddingVertical: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyClassesText: {
    textAlign: 'center',
    fontSize: 13,
    color: '#9CA3AF',
    fontFamily: FontFamily.medium,
  },

  // VIEW 2: Top Nav & Date styles
  topNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 10,
  },
  topNavBackBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topNavTextWrap: {
    flex: 1,
  },
  filledNote: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: FontFamily.semibold,
    color: '#B45309',
    marginBottom: 10,
  },
  topNavTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  topNavSubjectBadge: {
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  topNavSubjectText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#6B7280',
  },
  changeClassBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  changeClassBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  dateSelectorRow: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  dateSelectorCol: {
    flex: 1,
    gap: 4,
  },
  dateSelectorLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#374151',
  },
  dateSelectorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 10,
    height: 38,
  },
  dateBoxLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateBoxText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },

  // Clean Header following schedule page style: no icon, no subtitle
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E8E5DC',
  },
  headerLeftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    padding: 4,
    marginRight: 2,
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: FontFamily.extrabold,
    color: '#111827',
  },
  headerSubtitle: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: '#D97706',
    marginTop: 2,
  },

  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 110,
  },

  // Selectors row (Class, Section, Date)
  selectorRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  selectorCol: {
    flex: 1,
    gap: 4,
  },
  selectorLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#374151',
  },
  selectorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 10,
    height: 38,
  },
  selectorBoxActive: {
    borderColor: '#0284C7',
    backgroundColor: '#F0F9FF',
  },
  selectorVal: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  selectorValActive: {
    color: '#0284C7',
  },

  // Stats cards (Total Students, Present, Absent) - reduced compact size
  statsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingVertical: 7,
    paddingHorizontal: 8,
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 1,
    elevation: 1,
  },
  statLabel: {
    fontSize: 10,
    fontFamily: FontFamily.medium,
    color: '#6B7280',
  },
  statNumber: {
    fontSize: 16,
    fontFamily: FontFamily.extrabold,
    color: '#111827',
    marginTop: 2,
  },
  loadErrorCard: {
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderRadius: 6,
    borderWidth: 1,
    gap: 6,
    marginBottom: 12,
    padding: 18,
  },
  loadErrorTitle: {
    color: '#991B1B',
    fontFamily: FontFamily.bold,
    fontSize: 14,
  },
  loadErrorText: {
    color: '#7F1D1D',
    fontFamily: FontFamily.regular,
    fontSize: 12,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: '#991B1B',
    borderRadius: 5,
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 12,
  },

  // Search input
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 12,
    height: 40,
    gap: 8,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: FontFamily.regular,
    color: '#111827',
    paddingVertical: 0,
  },

  loadingBox: {
    paddingVertical: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Table card
  tableCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    overflow: 'hidden',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
    marginBottom: 14,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF9C3',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E8E5DC',
  },
  thText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  colEditHeader: {
    width: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingVertical: 0,
    paddingHorizontal: 0,
  },

  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  tdText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  tdUsn: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: '#111827',
  },
  tdName: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },

  // Columns sizing
  colIndex: {
    width: 18,
    textAlign: 'center',
  },
  colUsn: {
    width: 68,
    paddingLeft: 2,
  },
  colName: {
    flex: 1,
    paddingHorizontal: 3,
  },
  colPercent: {
    width: 38,
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
  },
  tdPercent: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textAlign: 'center',
  },
  colAttendance: {
    width: 82,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  colEdit: {
    width: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
  },

  // Attendance Toggle Buttons (Icon-based)
  statusBtn: {
    width: 32,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBtnFixed: {
    opacity: 0.95,
  },
  presentActive: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  absentActive: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  btnInactive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },

  // Bulk actions row
  bulkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  markAllPresentBtn: {
    flex: 1,
    height: 38,
    backgroundColor: '#F4C430',
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markAllPresentText: {
    color: '#111827',
    fontFamily: FontFamily.bold,
    fontSize: 12,
  },
  markAllAbsentBtn: {
    flex: 1,
    height: 38,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markAllAbsentText: {
    color: '#DC2626',
    fontFamily: FontFamily.bold,
    fontSize: 12,
  },
  bulkBtnLocked: {
    opacity: 0.55,
  },
  bulkBtnLockedText: {},

  // Save button
  saveBtn: {
    height: 46,
    backgroundColor: '#F4C430',
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#171717',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  editBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F4C430',
  },
  saveBtnText: {
    color: '#111827',
    fontFamily: FontFamily.bold,
    fontSize: 14,
  },

  // Inline dropdown card & calendar wrapper
  inlineCardWrapper: {
    marginBottom: 12,
  },
  inlineCalendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 4,
  },
  calendarHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  calendarHeaderTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  calendarNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  calNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calMonthTitle: {
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
    color: '#0F172A',
  },
  calWeekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 6,
  },
  calWeekText: {
    width: 38,
    textAlign: 'center',
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#94A3B8',
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 6,
  },
  calCell: {
    width: 38,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 5,
  },
  calCellSelected: {
    backgroundColor: '#0284C7',
  },
  calCellText: {
    fontSize: 12.5,
    fontFamily: FontFamily.medium,
    color: '#0F172A',
  },
  calCellTextDim: {
    color: '#CBD5E1',
  },
  calCellTextSelected: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  calFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
  },
  calTodayBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 5,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  calTodayText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#0284C7',
  },
  calCloseBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 5,
  },
  calCloseText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#64748B',
  },
});
