/**
 * KIVQUOCOL01 college demo: institution + one account per college role + linked data.
 * Idempotent. Run from server/: node scripts/seed-kivquo-college.mjs
 */
import admin from 'firebase-admin';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const INST = 'KIVQUOCOL01';
const COLLEGE = 'Kivquo College';
const SESSION = 'as_kivcol_2026_27';
const SESSION_NAME = '2026-27';
const PASSWORD = 'Kivquo@2026';
const DEPARTMENTS = ['Computer Science', 'Electronics', 'Mechanical'];
const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
const SECTIONS = ['A', 'B'];
const PROGRAMS = ['B.Tech Computer Science', 'B.Tech Electronics', 'B.Tech Mechanical'];
const TERMS = [{ terms: ['Term 1', 'Term 2'], academicYear: '2026-27' }];
const json = (v) => JSON.stringify(v ?? null);

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    }),
  });
}

async function ensureAuth(email, displayName) {
  try {
    const u = await admin.auth().getUserByEmail(email);
    await admin.auth().updateUser(u.uid, { password: PASSWORD, displayName, emailVerified: true });
    return u.uid;
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
    const u = await admin.auth().createUser({ email, password: PASSWORD, displayName, emailVerified: true });
    return u.uid;
  }
}

async function upsert(client, table, cols, row, conflictCols) {
  const params = [];
  const tuples = [`(${cols.map((c) => { params.push(row[c] === undefined ? null : row[c]); return `$${params.length}`; }).join(', ')})`];
  const quoted = cols.map((c) => `"${c}"`).join(', ');
  let sql = `INSERT INTO ${table} (${quoted}) VALUES ${tuples.join(', ')}`;
  if (conflictCols && conflictCols.length) {
    const keys = conflictCols.map((c) => `"${c}"`).join(', ');
    const sets = cols.filter((c) => !conflictCols.includes(c)).map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ');
    sql += ` ON CONFLICT (${keys}) DO ${sets ? `UPDATE SET ${sets}` : 'NOTHING'}`;
  } else {
    sql += ' ON CONFLICT DO NOTHING';
  }
  await client.query(sql, params);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

async function main() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');

    await upsert(client, 'institutions',
      ['id', 'institution_code', 'institution_name', 'institution_type', 'subscription_status', 'departments', 'academic_years', 'years_of_study', 'courses', 'sections', 'class_subjects', 'terms', 'blocked_dates', 'profile_form_fields', 'default_temp_password', 'maintenance_enabled', 'maintenance_min_version', 'timezone'],
      {
        id: 'inst_kivquocol01',
        institution_code: INST,
        institution_name: COLLEGE,
        institution_type: 'college',
        subscription_status: 'active',
        departments: json(DEPARTMENTS),
        academic_years: json([]),
        years_of_study: json(YEARS),
        courses: json(PROGRAMS),
        sections: json(SECTIONS),
        class_subjects: json({}),
        terms: json(TERMS),
        blocked_dates: json([]),
        profile_form_fields: json({}),
        default_temp_password: '',
        maintenance_enabled: false,
        maintenance_min_version: '0.0.0',
        timezone: 'Asia/Kolkata',
      }, ['institution_code']);

    await upsert(client, 'academic_sessions',
      ['id', 'institution_code', 'name', 'start_date', 'end_date', 'is_current'],
      { id: SESSION, institution_code: INST, name: SESSION_NAME, start_date: '2026-06-01', end_date: '2027-04-30', is_current: true },
      ['institution_code', 'name']);

    const users = {
      admin: { email: 'adminkivquo@college.com', fullName: 'Kivquo College Admin', role: 'admin' },
      principal: { email: 'principalkivquo@college.com', fullName: 'Priya Kivquo', role: 'principal' },
      hod: { email: 'hodkivquo@college.com', fullName: 'Arjun Kivquo', role: 'hod' },
      teacher: { email: 'teacherkivquo@college.com', fullName: 'Meera Kivquo', role: 'teacher' },
      student: { email: 'studentkivquo@college.com', fullName: 'Karan Kivquo', role: 'student' },
      parent: { email: 'parentkivquo@college.com', fullName: 'Rahul Kivquo', role: 'parent' },
      accountant: { email: 'accountantkivquo@college.com', fullName: 'Neha Kivquo', role: 'accountant' },
      librarian: { email: 'librariankivquo@college.com', fullName: 'Divya Kivquo', role: 'librarian' },
      driver: { email: 'driverkivquo@college.com', fullName: 'Suresh Kivquo', role: 'driver' },
      placement_officer: { email: 'placement_officerkivquo@college.com', fullName: 'Asha Kivquo', role: 'placement_officer' },
      admission_officer: { email: 'admission_officerkivquo@college.com', fullName: 'Vikram Kivquo', role: 'admission_officer' },
      counselor: { email: 'counselorkivquo@college.com', fullName: 'Ananya Kivquo', role: 'counselor' },
    };

    for (const [key, u] of Object.entries(users)) {
      u.uid = await ensureAuth(u.email, u.fullName);
      u.id = `usr_kivquo_college_${key}`;
    }

    const primaryName = 'Computer Science 1st Year A';
    const classRows = [];
    for (const dept of DEPARTMENTS) {
      for (const year of YEARS) {
        for (const section of SECTIONS) {
          classRows.push({
            id: `kivcol_cs_${slug(`${dept} ${year} ${section}`)}`,
            name: `${dept} ${year} ${section}`,
            department: dept,
            academicYear: year,
            section,
          });
        }
      }
    }

    const periodRows = [];
    const times = [['Period 1', '09:00', '09:45'], ['Period 2', '09:45', '10:30'], ['Period 3', '10:45', '11:30'], ['Period 4', '11:30', '12:15'], ['Period 5', '13:00', '13:45'], ['Period 6', '13:45', '14:30'], ['Period 7', '14:30', '15:15'], ['Period 8', '15:15', '16:00']];
    for (const [label, startTime, endTime] of times) {
      periodRows.push({ id: `kivcol_per_${label.replace(/\s+/g, '_')}`, label, startTime, endTime, sortOrder: Number(label.split(' ')[1]) });
    }

    const scope = {
      admin: { departments: DEPARTMENTS, academicYears: YEARS },
      principal: { experience: '15', qualification: 'Ph.D' },
      hod: { department: 'Computer Science', academicYear: '1st Year', section: 'A' },
      teacher: { department: 'Computer Science', employeeId: 'EMP-KIV-001', academicYear: '1st Year', section: 'A', rank: 'assistant_professor', status: 'present' },
      student: { classSectionId: '', classSectionName: primaryName, classDepartment: 'Computer Science', department: 'Computer Science', academicYear: '1st Year', section: 'A', rollNoOrUSN: 'KIV-CS-101' },
      parent: { relation: 'Father', childName: users.student.fullName, institutionCode: INST, collegeName: COLLEGE },
      accountant: {},
      librarian: { employeeId: 'LIB-KIV-001' },
      driver: { vehicleNumber: 'KA-02-KIV-2026', licenseNumber: 'KA-DL-2026-001' },
      placement_officer: {},
      admission_officer: {},
      counselor: { department: 'Computer Science' },
    };
    const adminPermissions = ['Students:Read', 'Students:Create', 'Students:Update', 'Students:Delete', 'Teachers:Read', 'Teachers:Create', 'Teachers:Update', 'Attendance:Manage', 'Reports:View', 'Settings:Manage', 'Fees:Manage'];

    for (const u of Object.values(users)) {
      await upsert(client, 'users',
        ['id', 'firebase_uid', 'email', 'full_name', 'role', 'roles', 'institution_code', 'institution_name', 'institution_type', 'roll_no_usn', 'must_change_password', 'profile_completed', 'email_verified', 'email_verified_at', 'student_phone', 'parent_phone', 'scope', 'permissions'],
        {
          id: u.id, firebase_uid: u.uid, email: u.email, full_name: u.fullName, role: u.role, roles: json([u.role]),
          institution_code: INST, institution_name: COLLEGE, institution_type: 'college',
          roll_no_usn: u.role === 'student' ? 'KIV-CS-101' : '',
          must_change_password: false, profile_completed: true, email_verified: true,
          email_verified_at: new Date().toISOString(),
          student_phone: '9876510001', parent_phone: u.role === 'student' ? '9876510002' : '',
          scope: json(scope[u.role] || {}), permissions: json(u.role === 'admin' ? adminPermissions : []),
        }, ['id']);
      u.dbId = (await client.query(`SELECT id FROM users WHERE email = $1`, [u.email])).rows[0].id;
    }
    const { admin, principal, hod, teacher, student, parent, accountant, librarian, driver, placement_officer, admission_officer, counselor } = users;

    await upsert(client, 'academic_sessions',
      ['id', 'institution_code', 'name', 'start_date', 'end_date', 'is_current'],
      { id: SESSION, institution_code: INST, name: SESSION_NAME, start_date: '2026-06-01', end_date: '2027-04-30', is_current: true },
      ['institution_code', 'name']);

    for (const row of classRows) {
      await upsert(client, 'class_sections',
        ['id', 'institution_code', 'name', 'department', 'academic_year', 'section', 'class_teacher_id', 'session_id'],
        { id: row.id, institution_code: INST, name: row.name, department: row.department, academic_year: row.academicYear, section: row.section, class_teacher_id: row.name === primaryName ? teacher.dbId : '', session_id: SESSION },
        ['institution_code', 'name']);
    }

    for (const p of periodRows) {
      await upsert(client, 'periods',
        ['id', 'institution_code', 'label', 'start_time', 'end_time', 'sort_order'],
        { id: p.id, institution_code: INST, label: p.label, start_time: p.startTime, end_time: p.endTime, sort_order: p.sortOrder },
        ['id']);
    }

    const classRow = (await client.query(`SELECT * FROM class_sections WHERE institution_code = $1 AND name = $2`, [INST, primaryName])).rows[0];
    if (!classRow) throw new Error(`Missing primary class ${primaryName}`);
    const primary = classRow;

    const periodRowsQ = (await client.query(`SELECT id, sort_order FROM periods WHERE institution_code = $1 ORDER BY sort_order`, [INST])).rows;
    if (periodRowsQ.length === 0) throw new Error('Missing periods for college');

    await client.query(
      `UPDATE class_sections SET class_teacher_id = $1, updated_at = NOW() WHERE institution_code = $2 AND id = $3`,
      [teacher.dbId, INST, primary.id]
    );

    const subjectDefs = [
      ['Data Structures', 'CS101'], ['Database Systems', 'CS102'], ['Operating Systems', 'CS103'],
      ['Computer Networks', 'CS104'], ['Engineering Mathematics', 'MA101'], ['Professional English', 'EN101'],
      ['Digital Electronics', 'EC101'], ['Thermodynamics', 'ME101'], ['Business Management', 'MG101'],
    ];
    const subjects = [];
    for (const [name, code] of subjectDefs) {
      const id = `kivcol_sub_${slug(name)}`;
      await upsert(client, 'subjects',
        ['id', 'institution_code', 'name', 'code'],
        { id, institution_code: INST, name, code },
        ['institution_code', 'name']);
      subjects.push({ id, name });
    }
    const subj = (name) => {
      const s = subjects.find((x) => x.name === name);
      if (!s) throw new Error(`Missing subject: ${name}`);
      return s;
    };

    await client.query(
      `UPDATE users SET scope = $1, updated_at = NOW() WHERE id = $2`,
      [json({ classSectionId: primary.id, classSectionName: primary.name, classDepartment: primary.department, department: primary.department, academicYear: primary.academic_year, section: primary.section, rollNoOrUSN: 'KIV-CS-101' }), student.dbId]
    );

    const coreSubjects = ['Data Structures', 'Database Systems', 'Operating Systems', 'Computer Networks', 'Engineering Mathematics', 'Professional English'];
    for (const name of coreSubjects) {
      await upsert(client, 'subject_teachers',
        ['id', 'institution_code', 'class_section_id', 'subject_id', 'teacher_id'],
        { id: `kivcol_st_${slug(name)}`, institution_code: INST, class_section_id: primary.id, subject_id: subj(name).id, teacher_id: teacher.dbId },
        ['class_section_id', 'subject_id']);
    }

    await upsert(client, 'student_classes',
      ['id', 'institution_code', 'student_id', 'class_section_id', 'roll_no', 'academic_year', 'session_id', 'effective_from', 'is_active'],
      { id: 'kivcol_sc_1', institution_code: INST, student_id: student.dbId, class_section_id: primary.id, roll_no: 'KIV-CS-101', academic_year: primary.academic_year, session_id: SESSION, effective_from: '2026-06-01', is_active: true },
      ['id']);

    await upsert(client, 'parent_links',
      ['id', 'institution_code', 'parent_id', 'student_id', 'relationship', 'permissions', 'is_primary', 'is_active'],
      { id: 'kivcol_pl_1', institution_code: INST, parent_id: parent.dbId, student_id: student.dbId, relationship: 'Father', permissions: json(['attendance', 'marks', 'fees', 'homework']), is_primary: true, is_active: true },
      ['id']);

    await upsert(client, 'placement_members',
      ['id', 'institution_code', 'user_id', 'access_level', 'granted_by'],
      { id: 'kivcol_pm_1', institution_code: INST, user_id: placement_officer.dbId, access_level: 'head', granted_by: admin.uid },
      ['id']);

    await upsert(client, 'timetables',
      ['id', 'institution_code', 'class_section_id', 'academic_year', 'term', 'version', 'effective_from', 'created_by', 'session_id'],
      { id: 'kivcol_tt_1', institution_code: INST, class_section_id: primary.id, academic_year: primary.academic_year, term: 'Term 1', version: 1, effective_from: '2026-06-01', created_by: principal.uid, session_id: SESSION },
      ['class_section_id', 'version']);

    const slotMeta = [];
    for (let day = 1; day <= 5; day++) {
      for (const p of periodRowsQ) {
        const name = coreSubjects[(Number(p.sort_order) + day - 2) % coreSubjects.length];
        const id = `kivcol_ts_${day}_${p.sort_order}`;
        await upsert(client, 'timetable_slots',
          ['id', 'timetable_id', 'institution_code', 'class_section_id', 'subject_id', 'teacher_id', 'period_id', 'day_of_week', 'room'],
          { id, timetable_id: 'kivcol_tt_1', institution_code: INST, class_section_id: primary.id, subject_id: subj(name).id, teacher_id: teacher.dbId, period_id: p.id, day_of_week: day, room: `CS101-${p.sort_order}` },
          ['timetable_id', 'day_of_week', 'period_id']);
        slotMeta.push({ id, day });
      }
    }

    const dates = ['2026-10-28', '2026-10-29', '2026-10-30', '2026-11-02', '2026-11-03'];
    for (const dateStr of dates) {
      const utcDay = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
      const daySlots = slotMeta.filter((s) => s.day === utcDay);
      let i = 0;
      for (const slot of daySlots) {
        const rid = `kivcol_ar_${dateStr.replace(/-/g, '')}_${i}`;
        const absent = (dateStr === '2026-10-29' && i === 0) || (dateStr === '2026-11-02' && i === 2);
        const late = dateStr === '2026-11-03' && i === 1;
        await upsert(client, 'attendance_records',
          ['id', 'institution_code', 'timetable_slot_id', 'date', 'taken_by_teacher_id', 'status', 'submitted_at'],
          { id: rid, institution_code: INST, timetable_slot_id: slot.id, date: dateStr, taken_by_teacher_id: teacher.dbId, status: 'submitted', submitted_at: new Date(`${dateStr}T10:00:00Z`).toISOString() },
          ['timetable_slot_id', 'date']);
        await upsert(client, 'attendance_entries',
          ['id', 'attendance_record_id', 'student_id', 'attendance_status', 'remarks'],
          { id: `kivcol_ae_${dateStr.replace(/-/g, '')}_${i}`, attendance_record_id: rid, student_id: student.dbId, attendance_status: absent ? 'absent' : late ? 'late' : 'present', remarks: absent ? 'Absent - informed' : late ? 'Late by 10 min' : '' },
          ['attendance_record_id', 'student_id']);
        i++;
      }
    }

    await upsert(client, 'exams',
      ['id', 'institution_code', 'name', 'term', 'academic_year', 'session_id', 'start_date', 'end_date', 'status', 'created_by'],
      { id: 'kivcol_ex_1', institution_code: INST, name: 'Mid-Semester Examination', term: 'Term 1', academic_year: primary.academic_year, session_id: SESSION, start_date: '2026-10-15', end_date: '2026-10-24', status: 'published', created_by: principal.uid },
      ['id']);

    const scores = { 'Data Structures': 92, 'Database Systems': 88, 'Operating Systems': 95, 'Computer Networks': 84, 'Engineering Mathematics': 90, 'Professional English': 96 };
    const grade = (n) => (n >= 91 ? 'A1' : n >= 81 ? 'A2' : n >= 71 ? 'B1' : n >= 61 ? 'B2' : 'C1');
    for (const name of coreSubjects) {
      const esId = `kivcol_es_${slug(name)}`;
      await upsert(client, 'exam_subjects',
        ['id', 'exam_id', 'institution_code', 'subject_id', 'max_marks', 'pass_marks'],
        { id: esId, exam_id: 'kivcol_ex_1', institution_code: INST, subject_id: subj(name).id, max_marks: 100, pass_marks: 35 },
        ['exam_id', 'subject_id']);
      await upsert(client, 'marks',
        ['id', 'exam_id', 'exam_subject_id', 'institution_code', 'student_id', 'class_section_id', 'subject_id', 'marks_obtained', 'grade', 'remarks', 'entered_by', 'entered_at'],
        { id: `kivcol_mk_${slug(name)}`, exam_id: 'kivcol_ex_1', exam_subject_id: esId, institution_code: INST, student_id: student.dbId, class_section_id: primary.id, subject_id: subj(name).id, marks_obtained: scores[name], grade: grade(scores[name]), remarks: '', entered_by: teacher.uid, entered_at: new Date('2026-10-27T09:00:00Z').toISOString() },
        ['exam_subject_id', 'student_id']);
    }

    const hw = [
      ['kivcol_hw_1', 'Data Structures', 'Binary tree lab assignment', 'Implement AVL tree rotations and submit complexity analysis.', '2026-11-06', '2026-11-03', 'normal'],
      ['kivcol_hw_2', 'Operating Systems', 'Process scheduling simulation', 'Simulate FCFS and SJF scheduling and compare waiting times.', '2026-11-07', '2026-11-04', 'high'],
      ['kivcol_hw_3', 'Professional English', 'Technical report writing', 'Write a 300-word technical report for your project.', '2026-11-10', '2026-11-04', 'normal'],
    ];
    for (const [id, subject, title, description, due, assigned, priority] of hw) {
      await upsert(client, 'homework',
        ['id', 'institution_code', 'class_section_id', 'subject_id', 'teacher_id', 'title', 'description', 'due_date', 'assigned_date', 'priority', 'status', 'attachments', 'created_by'],
        { id, institution_code: INST, class_section_id: primary.id, subject_id: subj(subject).id, teacher_id: teacher.uid, title, description, due_date: due, assigned_date: assigned, priority, status: 'active', attachments: json([]), created_by: teacher.uid },
        ['id']);
    }

    const fee1 = 'kivcol_fs_tuition';
    const fee2 = 'kivcol_fs_transport';
    await upsert(client, 'fee_structures',
      ['id', 'institution_code', 'class_section_id', 'title', 'category', 'amount', 'term', 'academic_year', 'due_date', 'status', 'created_by'],
      { id: fee1, institution_code: INST, class_section_id: primary.id, title: 'Tuition Fee - Term 1', category: 'student_fee', amount: 60000, term: 'Term 1', academic_year: primary.academic_year, due_date: '2026-11-30', status: 'active', created_by: accountant.dbId },
      ['id']);
    await upsert(client, 'fee_structures',
      ['id', 'institution_code', 'class_section_id', 'title', 'category', 'amount', 'term', 'academic_year', 'due_date', 'status', 'created_by'],
      { id: fee2, institution_code: INST, class_section_id: primary.id, title: 'Transport Fee - Term 1', category: 'transport_fee', amount: 12000, term: 'Term 1', academic_year: primary.academic_year, due_date: '2026-11-30', status: 'active', created_by: accountant.dbId },
      ['id']);
    await upsert(client, 'fee_payments',
      ['id', 'institution_code', 'fee_structure_id', 'student_id', 'amount', 'payment_method', 'payment_date', 'status', 'receipt_no', 'notes', 'created_by'],
      { id: 'kivcol_fp_1', institution_code: INST, fee_structure_id: fee1, student_id: student.dbId, amount: 60000, payment_method: 'cash', payment_date: '2026-11-02', status: 'paid', receipt_no: 'RCPT-KIV-COL-0001', notes: 'Demo payment', created_by: accountant.dbId },
      ['id']);

    await upsert(client, 'bus_vehicles',
      ['id', 'institution_code', 'registration_no', 'capacity', 'status'],
      { id: 'kivcol_bus_1', institution_code: INST, registration_no: 'KA-02-KIV-2026', capacity: 45, status: 'active' },
      ['id']);
    await upsert(client, 'bus_routes',
      ['id', 'institution_code', 'name', 'vehicle_id', 'driver_id'],
      { id: 'kivcol_route_1', institution_code: INST, name: 'Kivquo College Route', vehicle_id: 'kivcol_bus_1', driver_id: driver.dbId },
      ['id']);
    const stops = [
      ['kivcol_bs_1', 'College Gate', 12.9716, 77.5946, 1],
      ['kivcol_bs_2', 'MG Road', 12.9756, 77.6068, 2],
      ['kivcol_bs_3', 'Indiranagar', 12.9784, 77.6408, 3],
    ];
    for (const [id, name, lat, lng, seq] of stops) {
      await upsert(client, 'bus_stops',
        ['id', 'institution_code', 'route_id', 'name', 'latitude', 'longitude', 'sequence'],
        { id, institution_code: INST, route_id: 'kivcol_route_1', name, latitude: lat, longitude: lng, sequence: seq },
        ['id']);
    }
    await upsert(client, 'student_transport',
      ['id', 'institution_code', 'student_id', 'route_id', 'stop_id', 'is_active'],
      { id: 'kivcol_stu_tr_1', institution_code: INST, student_id: student.dbId, route_id: 'kivcol_route_1', stop_id: 'kivcol_bs_2', is_active: true },
      ['student_id', 'route_id']);
    await upsert(client, 'bus_trips',
      ['id', 'institution_code', 'route_id', 'driver_id', 'trip_type', 'status', 'started_at', 'ended_at'],
      { id: 'kivcol_bt_1', institution_code: INST, route_id: 'kivcol_route_1', driver_id: driver.dbId, trip_type: 'pickup', status: 'completed', started_at: new Date('2026-11-03T07:30:00Z').toISOString(), ended_at: new Date('2026-11-03T08:15:00Z').toISOString() },
      ['id']);

    const notices = [
      ['kivcol_sn_1', 'Annual Tech Fest', 'Annual Tech Fest will be held on 21 November 2026 at the main auditorium. All students must report by 8:00 AM.', 'all', '', 'important'],
      ['kivcol_sn_2', 'Parent Orientation', 'Parent and student orientation is scheduled on 15 November 2026, 10:00 AM-1:00 PM. Parents are requested to attend.', 'parents', '', 'urgent'],
      ['kivcol_sn_3', 'Computer Science Lab Rules', 'Students of Computer Science 1st Year A must carry lab coats for all programming practicals starting next week.', 'students', 'Computer Science', 'normal'],
    ];
    for (const [id, title, content, audience, department, priority] of notices) {
      await upsert(client, 'school_notices',
        ['id', 'institution_code', 'title', 'content', 'target_audience', 'department', 'priority', 'author_id', 'author_name', 'author_role', 'created_at'],
        { id, institution_code: INST, title, content, target_audience: audience, department, priority, author_id: principal.uid, author_name: principal.fullName, author_role: 'principal', created_at: new Date('2026-11-01T05:00:00Z').toISOString() },
        ['id']);
    }
    const anns = [
      ['kivcol_ann_1', 'Welcome to Semester 1', 'Semester 1 begins on 5 November. Check your timetable and assignments for updates.', 'NOTICE', 'NORMAL', 'PUBLISHED', '2026-11-01T05:00:00Z', '2026-11-30T05:00:00Z'],
      ['kivcol_ann_2', 'Internal Assessment Schedule', 'Internal Assessment 2 runs from 24 to 28 November. The detailed schedule is on the department notice board.', 'ACADEMIC', 'HIGH', 'PUBLISHED', '2026-11-02T05:00:00Z', null],
    ];
    for (const [id, title, content, type, priority, status, publish, expires] of anns) {
      await upsert(client, 'announcements',
        ['id', 'institution_code', 'title', 'content', 'type', 'priority', 'status', 'created_by', 'publish_at', 'expires_at'],
        { id, institution_code: INST, title, content, type, priority, status, created_by: principal.uid, publish_at: new Date(publish).toISOString(), expires_at: expires ? new Date(expires).toISOString() : null },
        ['id']);
      await upsert(client, 'announcement_targets',
        ['id', 'announcement_id', 'target_type', 'target_role', 'class_id', 'section_id'],
        { id: `${id}_t`, announcement_id: id, target_type: 'all', target_role: 'all', class_id: '', section_id: '' },
        ['id']);
    }

    const payConfig = (await client.query(`SELECT gateway, key_id, key_secret_enc, webhook_secret_enc, is_active FROM institution_payment_config WHERE institution_code = 'KIVQUOSCH01'`)).rows[0];
    if (payConfig) {
      await upsert(client, 'institution_payment_config',
        ['institution_code', 'gateway', 'key_id', 'key_secret_enc', 'webhook_secret_enc', 'is_active'],
        { institution_code: INST, gateway: payConfig.gateway, key_id: payConfig.key_id, key_secret_enc: payConfig.key_secret_enc, webhook_secret_enc: payConfig.webhook_secret_enc, is_active: true },
        ['institution_code']);
    }

    const roleMsg = {
      admin: ['Institution ready', 'Kivquo College structure and role accounts are ready.', 'general'],
      principal: ['Announcement published', 'Welcome to Semester 1 is live for everyone.', 'announcement'],
      hod: ['Department ready', 'Computer Science 1st Year A is linked to the department.', 'general'],
      teacher: ['Timetable published', 'Your Semester 1 timetable is now available.', 'general'],
      student: ['Assignment assigned', 'Binary tree lab assignment is due on 6 November.', 'homework'],
      parent: ['Parent Orientation', 'Orientation is on 15 November, 10:00 AM-1:00 PM.', 'announcement'],
      accountant: ['Pending dues', 'Transport fee collection is pending for Computer Science 1st Year A.', 'fee'],
      librarian: ['Library ready', 'Your library workspace is ready for the college.', 'general'],
      driver: ['Route assigned', 'You are assigned to Kivquo College Route.', 'general'],
      placement_officer: ['Placement ready', 'The placement workspace is ready for the college.', 'general'],
      admission_officer: ['Admissions ready', 'The admissions workspace is ready for the college.', 'general'],
      counselor: ['Counseling ready', 'Computer Science student counseling is ready.', 'general'],
    };
    let n = 0;
    for (const u of Object.values(users)) {
      const [title, body, type] = roleMsg[u.role];
      for (const [suffix, t, b, ty] of [['w', 'Welcome to Kivquo College', 'Your Kivquo College account is fully set up.', 'general'], ['r', title, body, type]]) {
        await upsert(client, 'notifications',
          ['id', 'institution_code', 'recipient_id', 'title', 'body', 'type', 'priority', 'channel', 'data', 'status', 'read_at', 'sent_at'],
          { id: `kivcol_ntf_${++n}_${suffix}`, institution_code: INST, recipient_id: u.uid, title: t, body: b, type: ty, priority: 'normal', channel: 'in_app', data: json({}), status: 'sent', read_at: null, sent_at: new Date('2026-11-01T05:00:00Z').toISOString() },
          ['id']);
      }
    }

    await client.query('COMMIT');
    console.log('KIVQUOCOL01 demo data seeded.');
    console.log('Accounts (password: %s):', PASSWORD);
    for (const u of Object.values(users)) console.log(` - ${u.role.padEnd(18)} ${u.email}`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
