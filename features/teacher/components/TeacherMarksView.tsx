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
  Modal,
  RefreshControl,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';
import { Feather, MaterialCommunityIcons } from './common/Icons';
import { InlineSearchDropdown } from './common/InlineSearchDropdown';
import { FontFamily } from '../../../constants/fonts';
import {
  fetchExamsApi,
  fetchExamApi,
  fetchClassSectionsApi,
  fetchSubjectsApi,
  fetchMarksForClassApi,
  saveMarksApi,
  fetchTeacherTimetableApi,
} from '../../../api/academics';
import { TeacherMarksSkeleton } from './skeletons';
import { splitClassSectionName } from './AttendanceMarkingView';

interface ParsedCsvStudent {
  rollNo: string;
  name: string;
  marks: number;
  matchedStudentId?: string;
}

interface StudentMarkRecord {
  id: string;
  rollNo: string;
  studentName: string;
  marksObtained: number;
}

interface TeacherClassCard {
  id: string;
  classSectionId: string;
  subjectId: string;
  className: string;
  sectionName: string;
  subjectName?: string;
  studentCount?: number;
}


export const TeacherMarksView: React.FC = () => {
  // Step 1 Selection State: which class card is selected.
  // Initially null so first it shows the rectangular container list of classes taken by this teacher!
  const [selectedClassCard, setSelectedClassCard] = useState<TeacherClassCard | null>(null);

  // Teacher Assigned Classes
  const [teacherClasses, setTeacherClasses] = useState<TeacherClassCard[]>([]);
  const [classSearchQuery, setClassSearchQuery] = useState('');

  // Top filter selections.
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSection, setSelectedSection] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedExam, setSelectedExam] = useState('');

  // Search in student roster
  const [searchQuery, setSearchQuery] = useState('');

  // Dropdown options
  const [examsList, setExamsList] = useState<string[]>([]);
  const [examRecords, setExamRecords] = useState<any[]>([]);
  const [activeExamSubject, setActiveExamSubject] = useState<any | null>(null);
  const [dataError, setDataError] = useState('');

  // Active inline dropdown filter
  const [openFilter, setOpenFilter] = useState<'exam' | null>(null);

  const selectedExamRecord = useMemo(
    () => examRecords.find((exam) => exam.name === selectedExam) || null,
    [examRecords, selectedExam]
  );
  const currentKey = `${selectedClassCard?.classSectionId || ''}_${selectedClassCard?.subjectId || ''}_${selectedExamRecord?.id || ''}`;

  // CSV / Excel Import State
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedCsvStudent[]>([]);
  const [csvError, setCsvError] = useState<string | null>(null);

  // Editing state: track single student edit or all edit
  const [editingStudentIds, setEditingStudentIds] = useState<Set<string>>(new Set());
  const [isAllEditing, setIsAllEditing] = useState(false);

  const toggleStudentEdit = (studentId: string) => {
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

  // Set tracking entered combinations
  const [enteredKeys, setEnteredKeys] = useState<Set<string>>(new Set());

  const isEntered = enteredKeys.has(currentKey);

  const totalMarks = Number(activeExamSubject?.maxMarks || 0);

  const [marksDatabase, setMarksDatabase] = useState<Record<string, Record<string, number>>>({});

  // Current students list
  const [students, setStudents] = useState<StudentMarkRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rosterLoading, setRosterLoading] = useState(false);

  // Load API options and teacher's timetable classes if available
  const loadInitialData = useCallback(async () => {
    setLoading(true);
    try {
      const [csRes, subRes, exRes, ttRes] = await Promise.all([
        fetchClassSectionsApi(),
        fetchSubjectsApi(),
        fetchExamsApi(),
        fetchTeacherTimetableApi(),
      ]);
      if (Array.isArray(exRes) && exRes.length > 0) {
        const exNames = exRes.map((e: any) => e.name).filter(Boolean);
        const uniqueNames = Array.from(new Set(exNames)) as string[];
        setExamRecords(exRes);
        setExamsList(uniqueNames);
        setSelectedExam((current) =>
          current && uniqueNames.includes(current) ? current : uniqueNames[0] || ''
        );
      } else {
        setExamRecords([]);
        setExamsList([]);
        setSelectedExam('');
      }
      // Populate teacher's dynamic classes from timetable
      if (ttRes?.periods && Array.isArray(ttRes.periods) && ttRes.periods.length > 0) {
        const cardMap = new Map<string, TeacherClassCard>();
        const sectionByName = new Map(
          (Array.isArray(csRes) ? csRes : [])
            .filter((section: any) => section?.id && section?.name)
            .map((section: any) => [String(section.name).toLowerCase(), String(section.id)])
        );
        const subjectByName = new Map(
          (Array.isArray(subRes) ? subRes : [])
            .filter((subject: any) => subject?.id && (subject?.name || subject?.subjectName))
            .map((subject: any) => [
              String(subject.name || subject.subjectName).toLowerCase(),
              String(subject.id),
            ])
        );
        ttRes.periods.forEach((p: any) => {
          const rawName = p.classSectionName || p.classSection?.name || '';
          const sub = p.subject?.name || p.subjectName || '';
          const classSectionId = String(
            p.classSection?.id ||
              p.classSectionId ||
              sectionByName.get(String(rawName).toLowerCase()) ||
              ''
          );
          const subjectId = String(
            p.subject?.id || p.subjectId || subjectByName.get(String(sub).toLowerCase()) || ''
          );
          if (rawName && classSectionId && subjectId) {
            const { className: cName, sectionName: sName } = splitClassSectionName(rawName, p.classSection?.section);
            const fullCls = cName.toLowerCase().startsWith('class') ? cName : `Class ${cName}`;
            const key = `${classSectionId}_${subjectId}`;
            if (!cardMap.has(key)) {
              cardMap.set(key, {
                id: String(p.id || key),
                classSectionId,
                subjectId,
                className: fullCls,
                sectionName: sName,
                subjectName: sub,
                studentCount: p.studentCount || 0,
              });
            }
          }
        });
        if (cardMap.size > 0) {
          setTeacherClasses(Array.from(cardMap.values()));
        } else {
          setTeacherClasses([]);
        }
      } else {
        setTeacherClasses([]);
      }
      setDataError('');
    } catch (error: any) {
      setTeacherClasses([]);
      setExamRecords([]);
      setExamsList([]);
      setDataError(error?.message || 'Could not load marks setup data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadInitialData();
    setRefreshing(false);
  }, [loadInitialData]);

  const loadMarksRoster = useCallback(async () => {
    setEditingStudentIds(new Set());
    setIsAllEditing(false);
    setStudents([]);
    setActiveExamSubject(null);

    if (!selectedClassCard || !selectedExamRecord) return;

    setRosterLoading(true);
    try {
      const details: any = await fetchExamApi(selectedExamRecord.id);
      const examSubject = (Array.isArray(details?.subjects) ? details.subjects : []).find(
        (subject: any) => String(subject.subjectId) === selectedClassCard.subjectId
      );
      if (!examSubject?.id) {
        throw new Error(`${selectedSubject || 'This subject'} is not configured for ${selectedExam}.`);
      }

      const rows: any[] = await fetchMarksForClassApi(
        examSubject.id,
        selectedClassCard.classSectionId
      );
      const rosterRows = Array.isArray(rows) ? rows : [];
      const marks: Record<string, number> = {};
      rosterRows.forEach((row) => {
        if (row.entered) marks[row.studentId] = Number(row.marksObtained);
      });

      setActiveExamSubject(examSubject);
      setStudents(
        rosterRows.map((row) => ({
          id: String(row.studentId),
          rollNo: String(row.rollNoOrUSN || ''),
          studentName: String(row.fullName || ''),
          marksObtained: Number(row.marksObtained || 0),
        }))
      );
      setMarksDatabase((prev) => ({ ...prev, [currentKey]: marks }));
      setEnteredKeys((prev) => {
        const next = new Set(prev);
        if (rosterRows.some((row) => row.entered)) next.add(currentKey);
        else next.delete(currentKey);
        return next;
      });
      setDataError('');
    } catch (error: any) {
      setStudents([]);
      setMarksDatabase((prev) => ({ ...prev, [currentKey]: {} }));
      setDataError(error?.message || 'Could not load the marks register.');
    } finally {
      setRosterLoading(false);
    }
  }, [selectedClassCard, selectedExamRecord, selectedExam, selectedSubject, currentKey]);

  useEffect(() => {
    loadMarksRoster();
  }, [loadMarksRoster]);

  // Current marks map for active key
  const activeMarksMap = useMemo(() => {
    return marksDatabase[currentKey] || {};
  }, [marksDatabase, currentKey]);

  // Filtered students by search query
  const filteredStudents = useMemo(() => {
    if (!searchQuery.trim()) return students;
    const q = searchQuery.toLowerCase().trim();
    return students.filter(
      (s) =>
        s.studentName.toLowerCase().includes(q) ||
        s.rollNo.toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  // Filtered classes taken by teacher for initial screen
  const filteredTeacherClasses = useMemo(() => {
    if (!classSearchQuery.trim()) return teacherClasses;
    const q = classSearchQuery.toLowerCase().trim();
    return teacherClasses.filter(
      (tc) =>
        tc.className.toLowerCase().includes(q) ||
        tc.sectionName.toLowerCase().includes(q) ||
        (tc.subjectName && tc.subjectName.toLowerCase().includes(q))
    );
  }, [teacherClasses, classSearchQuery]);

  // Handle clicking a rectangular class container to open current marks entry page
  const handleSelectClass = (item: TeacherClassCard) => {
    setSelectedClass(item.className);
    setSelectedSection(item.sectionName);
    setSelectedSubject(item.subjectName || '');
    setSelectedClassCard(item);
  };

  // Update mark for a student in Enter Marks mode
  const handleMarkChange = (studentId: string, val: string) => {
    const num = parseInt(val.replace(/[^0-9]/g, ''), 10);
    const validNum = isNaN(num) ? 0 : Math.min(totalMarks, Math.max(0, num));
    setMarksDatabase((prev) => ({
      ...prev,
      [currentKey]: {
        ...(prev[currentKey] || {}),
        [studentId]: validNum,
      },
    }));
  };

  // Save Marks handler
  const handleSaveMarks = async () => {
    if (!selectedClassCard || !activeExamSubject?.id) {
      Alert.alert('Unable to Save', 'Select an exam that includes this subject.');
      return;
    }
    if (students.length === 0) {
      Alert.alert('Unable to Save', 'No student roster is available for this class.');
      return;
    }
    const unmarked = students.filter((student) => activeMarksMap[student.id] === undefined);
    if (unmarked.length > 0) {
      Alert.alert(
        'Marks Incomplete',
        `Enter marks for all students. ${unmarked.length} still have no mark.`
      );
      return;
    }
    setSaving(true);
    try {
      const entries = students.map((s) => ({
        studentId: s.id,
        marksObtained: activeMarksMap[s.id],
      }));
      await saveMarksApi({
        examSubjectId: activeExamSubject.id,
        classSectionId: selectedClassCard.classSectionId,
        entries,
      });

      setEnteredKeys((prev) => {
        const next = new Set(prev);
        next.add(currentKey);
        return next;
      });
      setEditingStudentIds(new Set());
      setIsAllEditing(false);

      Alert.alert(
        'Marks Saved',
        `Marks for ${selectedClass} - Section ${selectedSection} (${selectedSubject}) - ${selectedExam} have been saved successfully!`
      );
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save marks');
    } finally {
      setSaving(false);
    }
  };

  // CSV & Excel Extraction Helpers (Extracts USN, Student Name, Marks)
  const extractRowsData = (rawRows: any[][]) => {
    if (!rawRows || rawRows.length === 0) {
      setParsedRows([]);
      return;
    }

    const nonEmptyRows = rawRows.filter(
      (r) => Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== '')
    );

    if (nonEmptyRows.length === 0) {
      setParsedRows([]);
      setCsvError('No rows found in the spreadsheet.');
      return;
    }

    let startIdx = 0;
    let usnCol = -1;
    let nameCol = -1;
    let marksCol = -1;

    // Detect header row if present
    for (let r = 0; r < Math.min(3, nonEmptyRows.length); r++) {
      const row = nonEmptyRows[r];
      const strRow = row.map((cell) => String(cell || '').trim().toLowerCase());

      const foundUsn = strRow.findIndex((c) => /usn|roll|reg|adm|id|student\s*id/i.test(c));
      const foundName = strRow.findIndex((c) => /name|student\s*name/i.test(c) && !/exam|sub/i.test(c));
      const foundMarks = strRow.findIndex((c) => /mark|score|total|obtained|points/i.test(c));

      if (foundUsn !== -1 || foundMarks !== -1) {
        usnCol = foundUsn;
        nameCol = foundName;
        marksCol = foundMarks;
        startIdx = r + 1;
        break;
      }
    }

    const results: ParsedCsvStudent[] = [];

    for (let i = startIdx; i < nonEmptyRows.length; i++) {
      const row = nonEmptyRows[i];
      if (!row || row.length < 2) continue;

      let roll = '';
      let name = '';
      let marks = 0;

      if (usnCol !== -1 && row[usnCol] !== undefined) {
        roll = String(row[usnCol]).trim().replace(/^["']|["']$/g, '');
      }
      if (nameCol !== -1 && row[nameCol] !== undefined) {
        name = String(row[nameCol]).trim().replace(/^["']|["']$/g, '');
      }
      if (marksCol !== -1 && row[marksCol] !== undefined) {
        const val = parseFloat(String(row[marksCol]).trim().replace(/[^0-9.]/g, ''));
        marks = isNaN(val) ? 0 : Math.round(val);
      }

      // Fallback heuristics if column headers are missing or not fully matched
      if (!roll || usnCol === -1 || marksCol === -1) {
        const tokens = row
          .map((c) => String(c || '').trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);

        if (tokens.length === 2) {
          const num = parseFloat(tokens[1].replace(/[^0-9.]/g, ''));
          if (!isNaN(num)) {
            roll = tokens[0];
            marks = Math.round(num);
          } else {
            const num0 = parseFloat(tokens[0].replace(/[^0-9.]/g, ''));
            if (!isNaN(num0)) {
              marks = Math.round(num0);
              roll = tokens[1];
            }
          }
        } else if (tokens.length >= 3) {
          const lastNum = parseFloat(tokens[tokens.length - 1].replace(/[^0-9.]/g, ''));
          if (!isNaN(lastNum)) {
            marks = Math.round(lastNum);
            if (tokens.length === 3) {
              roll = tokens[0];
              name = tokens[1];
            } else {
              roll = tokens[1];
              name = tokens[2];
            }
          } else {
            roll = tokens[0];
            name = tokens[1];
            marks = parseInt(tokens[2], 10) || 0;
          }
        }
      }

      if (!roll) continue;

      const rollLower = roll.toLowerCase();
      const matched = students.find(
        (s) =>
          s.rollNo.toLowerCase() === rollLower ||
          (name && s.studentName.toLowerCase() === name.toLowerCase())
      );

      results.push({
        rollNo: roll,
        name: name || (matched ? matched.studentName : 'Student'),
        marks: Math.max(0, marks),
        matchedStudentId: matched?.id,
      });
    }

    setParsedRows(results);
    if (results.length === 0) {
      setCsvError('No valid student data found. Please ensure file contains USN, Student Name, and Marks.');
    } else {
      setCsvError(null);
    }
  };

  const parseCsvText = (raw: string) => {
    setCsvText(raw);
    setCsvError(null);
    if (!raw.trim()) {
      setParsedRows([]);
      return;
    }

    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rows = lines.map((line) =>
      line.split(/[,\t;]+/).map((t) => t.trim().replace(/^["']|["']$/g, ''))
    );
    extractRowsData(rows);
  };

  const processWorkbook = (workbook: XLSX.WorkBook) => {
    try {
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setCsvError('The Excel file contains no sheets.');
        return;
      }
      const worksheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
      if (!rawRows || rawRows.length === 0) {
        setCsvError('The Excel sheet is empty.');
        return;
      }

      extractRowsData(rawRows);
    } catch (err: any) {
      setCsvError('Error parsing Excel sheet: ' + (err?.message || 'Invalid format'));
    }
  };

  const handlePickCsvFile = async () => {
    try {
      setCsvError(null);
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'text/csv',
          'text/comma-separated-values',
          'text/tab-separated-values',
          'text/plain',
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          '*/*',
        ],
        copyToCacheDirectory: true,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const file = res.assets[0];
        setCsvFileName(file.name);

        const isExcel = /\.(xlsx|xls)$/i.test(file.name);

        if (isExcel) {
          if (Platform.OS === 'web') {
            const resp = await fetch(file.uri);
            const arrayBuffer = await resp.arrayBuffer();
            const workbook = XLSX.read(arrayBuffer, { type: 'array' });
            processWorkbook(workbook);
          } else {
            const base64Data = await FileSystem.readAsStringAsync(file.uri, {
              encoding: FileSystem.EncodingType.Base64,
            });
            const workbook = XLSX.read(base64Data, { type: 'base64' });
            processWorkbook(workbook);
          }
        } else {
          let content = '';
          try {
            if (Platform.OS === 'web') {
              const resp = await fetch(file.uri);
              content = await resp.text();
            } else {
              content = await FileSystem.readAsStringAsync(file.uri);
            }
          } catch {
            const resp = await fetch(file.uri);
            content = await resp.text();
          }

          if (content) {
            parseCsvText(content);
          } else {
            setCsvError('Could not read file content.');
          }
        }
      }
    } catch (err: any) {
      setCsvError(err?.message || 'Failed to pick file');
    }
  };

  const handleApplyCsvMarks = () => {
    const matchedItems = parsedRows.filter((r) => r.matchedStudentId);
    if (matchedItems.length === 0) {
      Alert.alert('No Matches', 'None of the rows matched students in this class roster.');
      return;
    }

    setMarksDatabase((prev) => {
      const current = { ...(prev[currentKey] || {}) };
      matchedItems.forEach((r) => {
        if (r.matchedStudentId) {
          current[r.matchedStudentId] = Math.min(totalMarks, Math.max(0, r.marks));
        }
      });
      return { ...prev, [currentKey]: current };
    });

    Alert.alert(
      'Marks Auto-Filled!',
      `Successfully populated marks for ${matchedItems.length} students from the imported file.`
    );
    setShowCsvModal(false);
    setCsvText('');
    setParsedRows([]);
    setCsvFileName(null);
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
            <Text style={styles.classesHeaderTitle}>Marks</Text>
          </View>

          {/* Search Box */}
          <View style={styles.classSearchBox}>
            <Feather name="search" size={16} color="#9CA3AF" />
            <TextInput
              style={styles.classSearchInput}
              placeholder="Search class or section..."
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
                {filteredTeacherClasses.length} {filteredTeacherClasses.length === 1 ? 'Class' : 'Classes'}
              </Text>
            </View>
          </View>

          {/* Rectangular Containers List */}
          <View style={styles.classListWrap}>
            {loading ? (
              <TeacherMarksSkeleton />
            ) : filteredTeacherClasses.length === 0 ? (
              <View style={styles.emptyClassesCard}>
                <Text style={styles.emptyClassesText}>
                  {dataError || 'No assigned classes are available for marks entry.'}
                </Text>
              </View>
            ) : (
              filteredTeacherClasses.map((item) => (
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
                        <Text style={styles.cardSubjectText}>{item.subjectName || '—'}</Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.classCardRight}>
                    <View style={styles.enterMarksBtn}>
                      <Text style={styles.enterMarksBtnText}>Enter Marks</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // =========================================================================
  // VIEW 2: CURRENT MARKS ENTRY PAGE (OPENS AFTER CLICKING A RECTANGULAR BOX)
  // =========================================================================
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
        {/* Top Navigation Bar: Back button to return to the rectangular class selection */}
        <View style={styles.topNavRow}>
          <TouchableOpacity
            style={styles.backBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => setSelectedClassCard(null)}
          >
            <Feather name="arrow-left" size={18} color="#171717" />
          </TouchableOpacity>
          <View style={styles.topNavTextWrap}>
            <Text style={styles.topNavTitle}>
              {selectedClass} · Section {selectedSection}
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

        {/* Exam filter */}
        <View style={styles.filtersWrapper}>
          <View style={styles.filtersRow}>
            <View style={styles.filterCol}>
              <Text style={styles.filterLabel}>Exam</Text>
              <TouchableOpacity
                style={[
                  styles.filterBox,
                  openFilter === 'exam' && styles.filterBoxActive,
                ]}
                activeOpacity={0.8}
                onPress={() => {
                  setOpenFilter(openFilter === 'exam' ? null : 'exam');
                }}
              >
                <Text
                  style={[
                    styles.filterVal,
                    openFilter === 'exam' && styles.filterValActive,
                  ]}
                  numberOfLines={1}
                >
                  {selectedExam}
                </Text>
                <Feather
                  name={openFilter === 'exam' ? 'chevron-up' : 'chevron-down'}
                  size={13}
                  color={openFilter === 'exam' ? '#0284C7' : '#4B5563'}
                />
              </TouchableOpacity>
            </View>

          </View>
        </View>

        {/* Inline Dropdown for Exam - Single Search with Dropdown */}
        {openFilter === 'exam' && (
          <View style={styles.inlineFilterWrapper}>
            <InlineSearchDropdown
              placeholder="Search exam..."
              emptyText="No exams yet. The admin creates exams in Academics → Marks."
              selectedValue={selectedExam}
              options={examsList.map((e) => {
                const exam = examRecords.find((record) => record.name === e);
                return {
                  label: e,
                  value: e,
                  subtext: [exam?.term, exam?.academicYear].filter(Boolean).join(' • '),
                  badge: exam?.status ? String(exam.status).toUpperCase() : undefined,
                  badgeColor: '#047857',
                };
              })}
              isOpen={true}
              menuOnly={true}
              onToggle={() => setOpenFilter(null)}
              onSelect={(e) => {
                setSelectedExam(e);
                setOpenFilter(null);
              }}
              iconName="file-document-edit-outline"
              iconType="material"
            />
          </View>
        )}

        {/* Quick Tools Row: Import CSV */}
        <View style={styles.toolsRow}>
          <TouchableOpacity
            style={styles.toolBtn}
            activeOpacity={0.8}
            onPress={() => setShowCsvModal(true)}
          >
            <MaterialCommunityIcons name="file-excel-outline" size={17} color="#047857" />
            <Text style={styles.toolBtnText}>Import CSV / Excel</Text>
          </TouchableOpacity>
        </View>

        {/* 3. Search Bar & Students Count Badge */}
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Feather name="search" size={16} color="#9CA3AF" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search student by name or USN..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
                <Feather name="x" size={15} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{filteredStudents.length} Students</Text>
          </View>
        </View>

        {/* 4. Marks Table */}
        <View style={styles.tableCard}>
          {/* Table Header */}
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.thText, styles.colRollNo]} numberOfLines={1}>
              USN
            </Text>
            <Text style={[styles.thText, styles.colName]} numberOfLines={1}>
              Student Name
            </Text>
            <Text style={[styles.thText, styles.colMarksHeader]} numberOfLines={1}>
              Marks ( / {totalMarks} )
            </Text>
            <View style={styles.colActionHeader}>
              {isEntered && (
                <TouchableOpacity
                  style={styles.pencilBtn}
                  activeOpacity={0.6}
                  hitSlop={8}
                  onPress={() => {
                    if (isAllEditing) {
                      setIsAllEditing(false);
                      setEditingStudentIds(new Set());
                    } else {
                      setIsAllEditing(true);
                    }
                  }}
                >
                  <Feather
                    name={isAllEditing ? 'check' : 'edit-2'}
                    size={14}
                    color={isAllEditing ? '#16A34A' : '#64748B'}
                  />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Table Rows */}
          {rosterLoading ? (
            <View style={styles.emptyTableBox}>
              <ActivityIndicator size="small" color="#171717" />
              <Text style={styles.emptyTableText}>Loading marks register...</Text>
            </View>
          ) : dataError ? (
            <View style={styles.emptyTableBox}>
              <Text style={styles.emptyTableText}>{dataError}</Text>
              <TouchableOpacity onPress={loadMarksRoster} style={styles.toolBtn}>
                <Text style={styles.toolBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : filteredStudents.length === 0 ? (
            <View style={styles.emptyTableBox}>
              <Text style={styles.emptyTableText}>No students found</Text>
            </View>
          ) : (
            filteredStudents.map((st) => {
              const currentScore = activeMarksMap[st.id];
              const isRowEditing = !isEntered || isAllEditing || editingStudentIds.has(st.id);
              const isSingleActive = editingStudentIds.has(st.id);

              return (
                <View key={st.id} style={styles.tableRow}>
                  <Text style={[styles.tdRollNo, styles.colRollNo]} numberOfLines={1}>
                    {st.rollNo}
                  </Text>
                  <Text style={[styles.tdName, styles.colName]} numberOfLines={1}>
                    {st.studentName}
                  </Text>

                  {/* Marks Column */}
                  <View style={[styles.colMarksWrap, styles.colMarksHeader]}>
                    {!isRowEditing ? (
                      <Text style={styles.viewMarksText}>{currentScore ?? '—'}</Text>
                    ) : (
                      <TextInput
                        style={styles.marksInputBox}
                        value={currentScore === undefined ? '' : String(currentScore)}
                        keyboardType="numeric"
                        maxLength={3}
                        onChangeText={(val) => handleMarkChange(st.id, val)}
                        selectTextOnFocus
                      />
                    )}
                  </View>

                  {/* Action Column */}
                  <View style={styles.colAction}>
                    {isEntered && !isAllEditing && (
                      <TouchableOpacity
                        style={styles.pencilBtn}
                        activeOpacity={0.6}
                        hitSlop={8}
                        onPress={() => toggleStudentEdit(st.id)}
                      >
                        <Feather
                          name={isSingleActive ? 'check' : 'edit-2'}
                          size={14}
                          color={isSingleActive ? '#16A34A' : '#64748B'}
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* 5. Save Marks Button */}
        {(!isEntered || isAllEditing || editingStudentIds.size > 0) && (
          <TouchableOpacity
            style={styles.saveBtn}
            activeOpacity={0.85}
            onPress={handleSaveMarks}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#111827" />
            ) : (
              <Text style={styles.saveBtnText}>
                {isEntered ? 'Update Marks' : 'Save Marks'}
              </Text>
            )}
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* CSV / Excel Import Modal with Automatic Filling */}
      <Modal
        visible={showCsvModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowCsvModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.csvCard}>
            <View style={styles.csvHeaderRow}>
              <Text style={styles.csvHeaderTitle}>Import CSV file </Text>
              <TouchableOpacity onPress={() => setShowCsvModal(false)} hitSlop={8}>
                <Feather name="x" size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* File Pick Button */}
            <TouchableOpacity
              style={styles.csvPickBtn}
              activeOpacity={0.8}
              onPress={handlePickCsvFile}
            >
              <Text style={styles.csvPickBtnText}>Select CSV</Text>
            </TouchableOpacity>

            {csvFileName && (
              <Text style={styles.csvSelectedFile}>Selected: {csvFileName}</Text>
            )}

            {csvError && <Text style={styles.csvErrorText}>{csvError}</Text>}

            {/* Match summary */}
            {parsedRows.length > 0 && (
              <View style={styles.csvSummaryRow}>
                <Text style={styles.csvSummaryText}>
                  {parsedRows.filter((r) => r.matchedStudentId).length} of {parsedRows.length} matched
                </Text>
                <Text style={{ fontSize: 11, color: '#0369A1', fontFamily: FontFamily.medium }}>
                  Max score: {totalMarks}
                </Text>
              </View>
            )}

            {/* Preview List with Table Header */}
            {parsedRows.length > 0 && (
              <View style={styles.csvTableWrap}>
                <View style={styles.csvTableHeader}>
                  <Text style={[styles.csvThText, styles.csvItemRoll]}>USN</Text>
                  <Text style={[styles.csvThText, styles.csvItemName]}>Student Name</Text>
                  <Text style={[styles.csvThText, styles.csvItemMarks]}>Marks</Text>
                </View>
                <ScrollView style={styles.csvPreviewList}>
                  {parsedRows.map((r, i) => (
                    <View key={i} style={styles.csvPreviewItem}>
                      <Text style={styles.csvItemRoll}>{r.rollNo}</Text>
                      <Text style={styles.csvItemName} numberOfLines={1}>
                        {r.name}
                      </Text>
                      <Text
                        style={[
                          styles.csvItemMarks,
                          !r.matchedStudentId && { color: '#DC2626' },
                        ]}
                      >
                        {r.matchedStudentId ? `${r.marks} pts` : 'No Match'}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Actions */}
            <View style={styles.csvModalActions}>
              <TouchableOpacity
                style={styles.csvCancelBtn}
                onPress={() => setShowCsvModal(false)}
              >
                <Text style={styles.csvCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.csvApplyBtn,
                  parsedRows.filter((r) => r.matchedStudentId).length === 0 &&
                  styles.csvApplyBtnDisabled,
                ]}
                disabled={parsedRows.filter((r) => r.matchedStudentId).length === 0}
                onPress={handleApplyCsvMarks}
              >
                <Text
                  style={[
                    styles.csvApplyText,
                    parsedRows.filter((r) => r.matchedStudentId).length === 0 &&
                    styles.csvApplyTextDisabled,
                  ]}
                >
                  {parsedRows.filter((r) => r.matchedStudentId).length > 0
                    ? `Auto- fill (${parsedRows.filter((r) => r.matchedStudentId).length})`
                    : 'Auto- fill'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>


    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFDF7',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 110,
  },

  // ==========================================
  // VIEW 1: Classes Taken Selection Styles
  // ==========================================
  classesScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 110,
  },
  classesHeader: {
    marginBottom: 14,
  },
  classesHeaderTitle: {
    fontSize: 20,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  classesHeaderSubtitle: {
    fontSize: 12.5,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    marginTop: 2,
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
    color: '#171717',
    fontFamily: FontFamily.regular,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  classBadgeCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FDE047',
    alignItems: 'center',
    justifyContent: 'center',
  },
  classCardTextWrap: {
    flex: 1,
    gap: 2,
  },
  classNameSectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardClassName: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  cardSectionText: {
    fontSize: 13,
    fontFamily: FontFamily.semibold,
    color: '#4B5563',
  },
  cardSubText: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
  },
  classCardRight: {
    marginLeft: 10,
  },
  enterMarksBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F4C430',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 5,
  },
  enterMarksBtnText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  emptyClassesCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 8,
    paddingVertical: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyClassesText: {
    fontSize: 13,
    color: '#9CA3AF',
    fontFamily: FontFamily.medium,
  },

  // ==========================================
  // VIEW 2: Top Nav Bar on Marks Entry Page
  // ==========================================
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
  backBtn: {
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
  topNavTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: '#171717',
  },
  topNavSubtitle: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    color: '#6B7280',
    marginTop: 1,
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

  // 1. Top Filters
  filtersWrapper: {
    marginBottom: 10,
  },
  filtersRow: {
    flexDirection: 'row',
    gap: 6,
  },
  filterCol: {
    flex: 1,
    gap: 3,
  },
  filterLabel: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
    color: '#4B5563',
    paddingLeft: 1,
  },
  filterBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 8,
    height: 38,
  },
  filterBoxActive: {
    borderColor: '#0284C7',
    backgroundColor: '#F0F9FF',
  },
  filterVal: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
    flex: 1,
    paddingRight: 2,
  },
  filterValActive: {
    color: '#0284C7',
  },
  inlineFilterWrapper: {
    marginBottom: 10,
  },


  // 3. Search Bar
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 10,
    height: 38,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    color: '#111827',
    fontFamily: FontFamily.medium,
    paddingVertical: 0,
  },
  countBadge: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    borderRadius: 5,
    paddingHorizontal: 8,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#4B5563',
  },

  // 4. Marks Table
  tableCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    marginBottom: 14,
    overflow: 'hidden',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF9C3',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E8E5DC',
  },
  thText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  tdRollNo: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
    color: '#6B7280',
  },
  tdName: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  viewMarksText: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
    textAlign: 'center',
  },

  // Column Dimensions
  colRollNo: {
    width: 65,
  },
  colName: {
    flex: 1,
    paddingHorizontal: 4,
  },
  colMarksHeader: {
    width: 100,
    textAlign: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  colMarksWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  colActionHeader: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colAction: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pencilBtn: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marksInputBox: {
    width: 50,
    height: 30,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 5,
    textAlign: 'center',
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
    paddingVertical: 0,
  },

  emptyTableBox: {
    paddingVertical: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTableText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    color: '#9CA3AF',
  },

  // 5. Save Marks Button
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
    marginBottom: 10,
  },
  saveBtnText: {
    color: '#111827',
    fontFamily: FontFamily.bold,
    fontSize: 14,
  },

  // Subject display styles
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
  topNavSubjectBadge: {
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  topNavSubjectText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#6B7280',
  },
  marksContextBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    flexWrap: 'wrap',
  },
  contextPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E5DC',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
  },
  contextPillLabel: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    color: '#6B7280',
  },
  contextPillVal: {
    fontFamily: FontFamily.bold,
    color: '#111827',
  },

  // Tools row (CSV & Reference Images)
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  toolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  toolBtnActive: {
    borderColor: '#0284C7',
    backgroundColor: '#F0F9FF',
  },
  toolBtnText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#1E293B',
  },

  // Reference Images Card
  refImagesCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 12,
  },
  refHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  refTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  refCardTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#1E293B',
  },
  refCountBadge: {
    backgroundColor: '#E0F2FE',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  refCountText: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
    color: '#0284C7',
  },
  refBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addPhotosBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0284C7',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 5,
  },
  addPhotosBtnText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  cameraIconBtn: {
    padding: 5,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  refEmptyWrap: {
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  refEmptyText: {
    fontSize: 11.5,
    fontFamily: FontFamily.regular,
    color: '#64748B',
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  refEmptyAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 5,
  },
  refEmptyActionText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#0284C7',
  },
  refScrollRow: {
    gap: 10,
    paddingVertical: 4,
  },
  refThumbItem: {
    width: 76,
    alignItems: 'center',
    position: 'relative',
  },
  refImageThumb: {
    width: 72,
    height: 72,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  refZoomIcon: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 3,
    padding: 2,
  },
  refDeleteBtn: {
    position: 'absolute',
    top: -4,
    right: 0,
    backgroundColor: '#DC2626',
    borderRadius: 9,
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refImageLabel: {
    fontSize: 10,
    fontFamily: FontFamily.medium,
    color: '#64748B',
    marginTop: 4,
    textAlign: 'center',
    width: 72,
  },

  // CSV Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  csvCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    width: '100%',
    maxHeight: '88%',
    padding: 18,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 6,
  },
  csvHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  csvHeaderTitle: {
    fontSize: 15.5,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  csvPickBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 6,
    paddingVertical: 11,
    marginBottom: 6,
  },
  csvPickBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#065F46',
  },
  csvSelectedFile: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#047857',
    textAlign: 'center',
    marginBottom: 6,
  },
  csvDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
    gap: 8,
  },
  csvDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5E7EB',
  },
  csvDividerText: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
    color: '#9CA3AF',
  },
  csvTableWrap: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 6,
    marginBottom: 10,
    overflow: 'hidden',
  },
  csvTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 8,
    backgroundColor: '#F9FAFB',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  csvThText: {
    fontSize: 10.5,
    fontFamily: FontFamily.bold,
    color: '#6B7280',
    textTransform: 'uppercase',
  },
  csvInput: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 6,
    padding: 10,
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: '#111827',
    height: 75,
    textAlignVertical: 'top',
    marginBottom: 6,
  },
  csvErrorText: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    color: '#DC2626',
    marginBottom: 6,
  },
  csvSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    marginBottom: 6,
  },
  csvSummaryText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
    color: '#0284C7',
  },
  csvPreviewList: {
    maxHeight: 110,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    borderRadius: 4,
    marginBottom: 10,
  },
  csvPreviewItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  csvItemRoll: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: '#374151',
    width: 65,
  },
  csvItemName: {
    fontSize: 11.5,
    fontFamily: FontFamily.medium,
    color: '#111827',
    flex: 1,
    paddingHorizontal: 4,
  },
  csvItemMarks: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    color: '#047857',
  },
  csvModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  csvCancelBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  csvCancelText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    color: '#4B5563',
  },
  csvApplyBtn: {
    flex: 1.5,
    paddingVertical: 10,
    borderRadius: 6,
    backgroundColor: '#F4C430',
    alignItems: 'center',
    justifyContent: 'center',
  },
  csvApplyBtnDisabled: {
    backgroundColor: '#E5E7EB',
  },
  csvApplyText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  csvApplyTextDisabled: {
    color: '#9CA3AF',
  },

  // Image preview modal
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  previewCloseBtn: {
    position: 'absolute',
    top: 48,
    right: 20,
    zIndex: 10,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewFullImage: {
    width: '100%',
    height: '75%',
    borderRadius: 8,
  },
});
