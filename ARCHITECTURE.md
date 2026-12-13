# KIVQUO School ERP — Complete Architecture

> Auto-generated from the full codebase. Open in any Mermaid-compatible viewer (GitHub, VS Code, Notion, etc.)
>
> 20 diagrams · **~290** API endpoints · **68** DB tables · **18** user roles · **464** server tests · **21** route files. See also `DEFERRED.md` and `PAYMENTS.md`.

---

## 1. System Architecture (High-Level)

```mermaid
graph TB
    subgraph Client["Mobile App — React Native 0.88 / Expo SDK 58"]
        direction TB
        APP["Expo Router v6 (13 role route groups)"]
        STATE["Zustand Stores — useUserStore · useConfigStore"]
        RQ["TanStack React Query (server cache)"]
        API["API Client Layer — api/*.ts, 280+ functions"]
        FIREBASE_SDK["Firebase Auth SDK (Expo)"]
    end

    subgraph Roles["Role-Based Screens (18 roles)"]
        DEV["Developer"]
        ADMIN["Admin · Principal · HOD"]
        STAFF["Teacher · Librarian · Accountant · Counselor"]
        STUDENT["Student · Parent"]
        OTHER["Driver · Placement Officer · Admission Officer"]
    end

    subgraph Server["Backend — Fastify 5 + Node.js"]
        direction TB
        ENTRY["index.ts — Port 5000 · Helmet · CORS · Rate Limit · profiler · schedulers · keepAlive"]
        AUTH_MW["Auth Middleware — Firebase Verify · 60s cache · revocation · DB fail to 503 (fail closed)"]
        ROUTES["21 Route Modules — /api/v1/*"]
        CTRL["17 Controllers"]
        ZOD["Zod Schemas (per-module)"]
        SVC["20 Services — withTransaction()"]
        REPO["11 Repositories — no silent memory fallback"]
        JOBS["Background Jobs — notification queue · announcement · payroll · payment sweep"]
    end

    subgraph DB["Database"]
        PG[("PostgreSQL (Neon) — 68 tables")]
        DRIZZLE["Drizzle ORM — schema.ts · 0000_full_schema.sql"]
    end

    subgraph External["External Services"]
        FAUTH["Firebase Auth (Identity)"]
        FSTORE["Firebase Storage (Docs, Photos)"]
        RAZOR["Razorpay (Fee Payments)"]
        SES["AWS SES v2 (Email) + SNS webhook"]
    end

    APP --> API
    APP --> FIREBASE_SDK
    APP --> STATE
    APP --> RQ
    Roles --> APP
    API -->|"HTTP/REST"| ENTRY
    FIREBASE_SDK -->|"ID Token"| FAUTH
    ENTRY --> AUTH_MW
    AUTH_MW -->|"verifyIdTokenWithCachedRevocation()"| FAUTH
    ENTRY --> ROUTES
    ROUTES --> CTRL
    CTRL --> ZOD
    CTRL --> SVC
    SVC --> REPO
    REPO --> DRIZZLE
    DRIZZLE --> PG
    SVC -->|"HMAC-signed"| RAZOR
    SVC -->|"SendEmail"| SES
    CTRL --> FSTORE
    JOBS --> PG

    style Client fill:#1a1b26,stroke:#7aa2f7,color:#c0caf5
    style Roles fill:#1a1b26,stroke:#9ece6a,color:#c0caf5
    style Server fill:#1a1b26,stroke:#ff9e64,color:#c0caf5
    style DB fill:#1a1b26,stroke:#7dcfff,color:#c0caf5
    style External fill:#1a1b26,stroke:#bb9af7,color:#c0caf5
```

---

## 2. Database Schema (Domain Cluster Map)

68 tables grouped by domain. All tables carry `institution_code` for tenant isolation.

```mermaid
graph TB
    subgraph Core["Core / Tenancy"]
        institutions
        users
        parent_links
        audit_events
        academic_sessions
    end

    subgraph Academics["Academics"]
        class_sections
        subjects
        subject_teachers
        department_courses
        periods
        timetables
        timetable_slots
        student_classes
    end

    subgraph Attendance["Attendance & Exams"]
        attendance_records
        attendance_entries
        exams
        exam_subjects
        exam_eligibility
        marks
        homework
        student_documents
    end

    subgraph Finance["Finance & Payments"]
        fee_structures
        fee_payments
        expense_records
        payment_orders
        payment_transactions
        payment_receipt_sequences
        institution_payment_config
        payroll_schedules
    end

    subgraph Library["Library"]
        library_books
        library_book_copies
        library_categories
        library_authors
        library_loans
        library_fines
        library_reservations
        library_question_papers
        library_settings
        library_payment_transactions
    end

    subgraph Transport["Transport"]
        bus_vehicles
        bus_routes
        bus_stops
        bus_trips
        bus_locations
        student_transport
    end

    subgraph AdmissionsD["Admissions (Public + Officer)"]
        admissions
        admission_applications
        admission_courses
        admission_form_configs
    end

    subgraph PlacementD["Placement & Counseling"]
        placement_drives
        placement_members
        placement_announcements
        drive_applications
        student_placement_profiles
        counseling_records
    end

    subgraph Messaging["Announcements & Notifications"]
        announcements
        announcement_reads
        announcement_targets
        school_notices
        notifications
        notification_preferences
        notification_templates
        notification_campaigns
        notification_audit_log
        institution_email_config
        email_suppressions
        email_verification_tokens
        push_tokens
    end

    institutions ==> users
    users ==> student_classes
    users ==> subject_teachers
    users ==> parent_links
    class_sections ==> timetables
    timetables ==> timetable_slots
    timetable_slots ==> attendance_records
    attendance_records ==> attendance_entries
    exams ==> exam_subjects
    exams ==> marks
    fee_structures ==> fee_payments
    payment_orders ==> payment_transactions
    library_books ==> library_book_copies
    library_loans ==> library_fines
    bus_routes ==> bus_stops
    bus_routes ==> bus_trips
    bus_trips ==> bus_locations
    placement_drives ==> drive_applications
    notifications ==> notification_audit_log

    style Core fill:#1a1b26,stroke:#7aa2f7,color:#c0caf5
    style Academics fill:#1a1b26,stroke:#9ece6a,color:#c0caf5
    style Attendance fill:#1a1b26,stroke:#bb9af7,color:#c0caf5
    style Finance fill:#1a1b26,stroke:#F4C430,color:#c0caf5
    style Library fill:#1a1b26,stroke:#73daca,color:#c0caf5
    style Transport fill:#1a1b26,stroke:#e0af68,color:#c0caf5
    style AdmissionsD fill:#1a1b26,stroke:#ff9e64,color:#c0caf5
    style PlacementD fill:#1a1b26,stroke:#f7768e,color:#c0caf5
    style Messaging fill:#1a1b26,stroke:#7dcfff,color:#c0caf5
```

Full table list (68): `academic_sessions, admission_applications, admission_courses, admission_form_configs, admissions, announcement_reads, announcement_targets, announcements, attendance_entries, attendance_records, audit_events, bus_locations, bus_routes, bus_stops, bus_trips, bus_vehicles, class_sections, counseling_records, department_courses, drive_applications, email_suppressions, email_verification_tokens, exam_eligibility, exam_subjects, exams, expense_records, fee_payments, fee_structures, homework, institution_email_config, institution_payment_config, institutions, library_authors, library_book_copies, library_books, library_categories, library_fines, library_loans, library_payment_transactions, library_question_papers, library_reservations, library_settings, marks, notification_audit_log, notification_campaigns, notification_preferences, notification_templates, notifications, parent_links, payment_orders, payment_receipt_sequences, payment_transactions, payroll_schedules, periods, placement_announcements, placement_drives, placement_members, push_tokens, school_notices, student_classes, student_documents, student_placement_profiles, student_transport, subject_teachers, subjects, timetable_slots, timetables, users`.

---

## 3. Core Academics ERD (Key Relationships)

```mermaid
erDiagram
    institutions ||--o{ users : "has"
    institutions ||--o{ class_sections : "has"
    institutions ||--o{ subjects : "has"
    institutions ||--o{ academic_sessions : "has"

    users ||--o{ student_classes : "enrolled in"
    users ||--o{ subject_teachers : "teaches"
    users ||--o{ timetables : "creates"
    users ||--o{ attendance_records : "takes"
    users ||--o{ marks : "receives"
    users ||--o{ parent_links : "child of"
    users ||--o{ student_documents : "has"

    class_sections ||--o{ student_classes : "contains"
    class_sections ||--o{ subject_teachers : "has"
    class_sections ||--o{ timetables : "has"

    subjects ||--o{ subject_teachers : "taught by"
    subjects ||--o{ exam_subjects : "examined in"
    subjects ||--o{ marks : "for subject"

    timetables ||--o{ timetable_slots : "contains"
    timetable_slots ||--o{ attendance_records : "has"
    attendance_records ||--o{ attendance_entries : "contains"

    exams ||--o{ exam_subjects : "contains"
    exam_subjects ||--o{ marks : "for subject"

    fee_structures ||--o{ fee_payments : "collected as"
    payment_orders ||--o{ payment_transactions : "settled by"

    institutions {
        text id PK
        varchar institution_code UK
        text institution_name
        varchar institution_type
        varchar subscription_status
        jsonb departments
        jsonb academic_years
        jsonb terms
    }

    users {
        text id PK
        text firebase_uid UK
        varchar email UK
        text full_name
        varchar role
        varchar institution_code FK
        varchar roll_no_usn
        boolean must_change_password
        jsonb scope
        jsonb permissions
    }

    parent_links {
        text id PK
        varchar institution_code FK
        text parent_id FK
        text student_id FK
        varchar linked_student_usn
    }

    academic_sessions {
        text id PK
        varchar institution_code FK
        varchar label
        boolean is_current
    }

    subjects {
        text id PK
        varchar institution_code FK
        varchar name
        varchar code
    }

    timetables {
        text id PK
        text class_section_id FK
        varchar academic_year
        varchar term
        integer version
    }
```

---

## 4. Authentication & Authorization Flow

```mermaid
sequenceDiagram
    participant U as User (Mobile)
    participant FA as Firebase Auth
    participant API as Fastify API
    participant MW as Auth Middleware
    participant VTC as verifiedTokenCache
    participant DB as PostgreSQL

    U->>FA: Login (email + password)
    FA-->>U: ID Token + Refresh Token

    U->>API: POST /auth/login-sync
    API->>MW: authenticate()
    MW->>FA: verifyIdToken(token)

    alt Token revoked (logout / password change)
        FA-->>MW: tokensValidAfterTime > token.iat
        MW->>VTC: markTokenRevoked(token)
        MW-->>U: 401 INVALID_TOKEN
    else Valid token
        FA-->>MW: {uid, email}
        MW->>DB: dbFindByUid(firebaseUid)
        alt DB OK
            DB-->>MW: {id, role, institutionCode}
            MW->>MW: cache 60s (authCache)
        else DB failure
            MW-->>U: 503 SERVICE_UNAVAILABLE (fail closed)
        end
    end

    MW-->>API: request.user = {uid, email, role, institutionCode}
    Note over API: extractInstCode(session only)<br/>empty to 403 NO_INSTITUTION<br/>never trust body/query tenant
    API->>DB: Enrich with institution data + parent-child links
    DB-->>API: Full user profile
    API-->>U: 200 OK + user profile

    Note over U,DB: Subsequent requests reuse cached auth (60s TTL)
    U->>API: GET /admin/students
    API->>MW: authenticate() cache hit
    MW-->>API: request.user
    API->>MW: requireAdmin()
    MW-->>API: role === admin OK
    API->>DB: Query students (tenant-scoped)
    DB-->>API: Student list
    API-->>U: 200 OK + students
```

**Logout revocation note:** Firebase's `tokensValidAfterTime` is second-precision, so a token minted in the *same second* as logout would otherwise survive. `verifiedTokenCache.markTokenRevoked(token)` records the exact token hash on `POST /auth/logout` and `POST /auth/change-password`, so same-second tokens are rejected (live-verified: 6/6 cycles to `401 INVALID_TOKEN`).

---

## 5. Role-Based Access Control (RBAC)

```mermaid
graph TB
    subgraph Guards["Middleware Guards (10)"]
        G1["authenticate — any valid token"]
        G2["requireDeveloper — dev only"]
        G3["requireAdmin — admin only"]
        G4["requireAdminOrPrincipal — admin | principal"]
        G5["requireHODOrAdmin — admin | principal | hod | counselor"]
        G6["requireCounselorOrAdmin — admin | principal | counselor"]
        G7["requireTeacherOrAdmin — admin | teacher | hod"]
        G8["requireStudentDirectoryReader — staff reading student directory"]
        G9["requireStaff — admin | hod | principal | teacher"]
        G10["requireLibraryStaff — librarian | admin"]
        G11["requireRole(...roles) — custom list, e.g. parent|student"]
    end

    subgraph Access["API Access"]
        A1["DEV: /developer/*"]
        A2["ADM: /admin/* full CRUD"]
        A3["PRN: /principal-notices, /admin/hod, counseling"]
        A4["HOD: /admin/hod/* dept scope"]
        A5["TCH: /attendance, /marks, /timetable, /homework"]
        A6["STD: /marks/me, /attendance/history/student, /fees/student, /library/me"]
        A7["PAR: /marks/parent, /attendance/history/parent, /fees/parent, /payments/order"]
        A8["LIB: /library/* staff, catalog open to all"]
        A9["ACC: /fees, /fee-payments, /payments/orders"]
        A10["DRV: /transport/driver/*"]
        A11["PLACE: /placement/*"]
        A12["ADMO: /admission/*"]
    end

    G1 --> G2 --> A1
    G1 --> G3 --> A2
    G1 --> G4 --> A3
    G1 --> G5 --> A4
    G1 --> G7 --> A5
    G1 --> G11 --> A6
    G1 --> G11 --> A7
    G1 --> G10 --> A8
    G1 --> G11 --> A9
    G1 --> G11 --> A10
    G1 --> G11 --> A11
    G1 --> G3 --> A12
```

| Guard | Allowed Roles |
|-------|--------------|
| `authenticate` | Any valid token |
| `requireDeveloper` | `dev` |
| `requireAdmin` | `admin` |
| `requireAdminOrPrincipal` | `admin`, `principal` |
| `requireHODOrAdmin` | `admin`, `principal`, `hod`, `counselor` |
| `requireCounselorOrAdmin` | `admin`, `principal`, `counselor` |
| `requireTeacherOrAdmin` | `admin`, `teacher`, `hod` |
| `requireStudentDirectoryReader` | staff roles that may read the student directory |
| `requireStaff` | `admin`, `hod`, `principal`, `teacher` |
| `requireLibraryStaff` | `librarian`, `admin` |
| `requireRole(...)` | Custom list per endpoint (e.g. `requireRole('parent','student')`) |

19 valid roles: `admin, principal, hod, teacher, student, parent, librarian, accountant, staff, driver, placement_officer, admission_officer, counselor, coordinator, professor, assistant_professor, associate_professor, lab_instructor, dev`. `normalizeRole` folds `developer` to `dev`; `isValidRole` validates the list.

---

## 6. API Route Map (~290 Endpoints)

Registered under `/api/v1` in `server/src/index.ts`. Aggregates per prefix:

```mermaid
graph TB
    subgraph Auth["/auth — 8"]
        A1["POST /login-sync, /logout, /change-password"]
        A2["POST /forgot-password, /reset-password"]
        A3["POST /verify-email/verify, /resend; GET /verify-email/status"]
    end

    subgraph Users["/users — 4"]
        U1["GET /me, PATCH /me"]
        U2["POST /complete-profile, GET /profile-fields"]
    end

    subgraph Admin["/admin — admin + academics — 102"]
        AD1["Users, students, teachers, bulk-create, reset-password"]
        AD2["Fees, fee-payments, expenses, fees/parent, fees/student"]
        AD3["class-sections, subjects, subject-teachers, periods, sessions"]
        AD4["timetable (build/class/teacher/me/parent/versions)"]
        AD5["attendance (roster/mark/slot/history/stats/class/export/report)"]
        AD6["exams, marks, homework, single-feed, bulk-feed"]
    end

    subgraph Dev["/developer — 15"]
        D1["institutions CRUD, import, export, :id/stats"]
        D2["stats, audit, admins CRUD, reset-password"]
    end

    subgraph Library["/library — 42"]
        L1["books, categories, authors, copies"]
        L2["loans (issue/return/renew), fines (pay/waive/damage)"]
        L3["pyqs, settings, members, dashboard, reports, me"]
    end

    subgraph Payments["/payments — 8"]
        P1["POST /order, GET /:orderId, /:orderId/cancel"]
        P2["GET /orders, /:orderId/refund (admin)"]
        P3["GET/PUT /config, POST /webhook/:institutionCode"]
    end

    subgraph Transport["/transport — 18"]
        T1["driver: assignment, trips start/location/end"]
        T2["rider: /my-bus, /stream (SSE)"]
        T3["admin: overview, routes, stops, vehicles, assignments"]
    end

    subgraph Messaging["messaging — notifications 17, announcements 15, notices 4, email 3"]
        M1["notifications feed, read, preferences, tokens, campaigns, templates"]
        M2["announcements feed, upcoming, publish, cancel, read"]
        M3["principal-notices CRUD, school notices"]
        M4["email config, SNS webhook"]
    end

    subgraph Other["Other Modules"]
        O1["/admission 16, /admissions 5 — public directory + officer"]
        O2["/placement 16 — drives, members, applications, results"]
        O3["/payroll 8 — staff, schedules, pay, bonus, generate-due"]
        O4["/admin/hod 13, /admin/counseling 3"]
    end
```

| Prefix | Module(s) | ~Endpoints |
|--------|-----------|-----------|
| `/auth` | auth + email verification | 8 |
| `/users` | users | 4 |
| `/admin` | admin + academics | 102 |
| `/developer` | developer | 15 |
| `/library` | library | 42 |
| `/notifications` | notifications | 17 |
| `/announcements` | announcements (+ principal notices) | 19 |
| `/email` | email config + SNS webhook | 3 |
| `/payments` | payments (Razorpay) | 8 |
| `/payroll` | payroll | 8 |
| `/transport` | transport | 18 |
| `/admission` | admission (officer) | 16 |
| `/admissions` | admissions (public + officer) | 5 |
| `/placement` | placement | 16 |
| `/admin/hod` | hod | 13 |
| `/admin/counseling` | counseling | 3 |

---

## 7. Attendance Flow

```mermaid
sequenceDiagram
    participant ADM as Admin
    participant TCH as Teacher
    participant STD as Student
    participant PAR as Parent
    participant API as Fastify API
    participant DB as PostgreSQL

    Note over ADM,DB: Setup Phase
    ADM->>API: POST /admin/academic-sessions (+ set-current)
    ADM->>API: POST /admin/class-sections
    ADM->>API: POST /admin/subjects, /admin/subject-teachers
    ADM->>API: POST /admin/periods, POST /admin/timetable
    ADM->>API: POST /admin/students, /admin/students/promote

    Note over TCH,DB: Daily Attendance
    TCH->>API: GET /admin/timetable/me?date=...
    API-->>TCH: Today's slots
    TCH->>API: GET /admin/attendance/roster?timetableSlotId=ts_x
    API->>DB: student_classes WHERE class_section_id = ?
    DB-->>API: [{studentId, name, rollNo}]
    API-->>TCH: Roster
    TCH->>API: POST /admin/attendance/mark {timetableSlotId, date, entries}
    API->>DB: withTransaction to INSERT records + entries
    API-->>TCH: 200 OK

    Note over STD,PAR: View
    STD->>API: GET /admin/attendance/history/student
    PAR->>API: GET /admin/attendance/history/parent
    API-->>STD: [{date, subject, status, remarks}]

    Note over TCH,DB: Reports
    TCH->>API: GET /admin/attendance/report?classSectionId=...
    API-->>TCH: {summary, subjects, dailyTrend, lowAttendance}
    TCH->>API: GET /admin/attendance/export?classSectionId=...
    API-->>TCH: CSV download
```

---

## 8. Marks & Exam Flow

```mermaid
sequenceDiagram
    participant ADM as Admin
    participant TCH as Teacher
    participant STD as Student
    participant PAR as Parent
    participant API as Fastify API
    participant DB as PostgreSQL

    Note over ADM,DB: Exam Setup
    ADM->>API: POST /admin/exams {name, term, subjects:[{maxMarks, passMarks}]}
    API->>DB: withTransaction to INSERT exams + exam_subjects
    API-->>ADM: Exam created (draft)
    ADM->>API: PUT /admin/exams/:id {status:"published"}
    API-->>ADM: Published

    Note over TCH,DB: Marks Entry
    TCH->>API: GET /admin/marks?examSubjectId=es_x&classSectionId=cs_x
    API-->>TCH: Current marks
    TCH->>API: POST /admin/marks {examSubjectId, entries:[...]}
    API->>DB: UPSERT marks
    API-->>TCH: 200 OK

    Note over STD,PAR: View
    STD->>API: GET /admin/marks/me
    PAR->>API: GET /admin/marks/parent
    API-->>STD: [{exam, subject, marks, grade, pass/fail}]

    Note over ADM,DB: Finalize
    ADM->>API: PUT /admin/exams/:id {status:"locked"}
    API->>DB: exam locked (no more edits)
```

---

## 9. Homework Flow

```mermaid
sequenceDiagram
    participant TCH as Teacher
    participant STD as Student
    participant PAR as Parent
    participant API as Fastify API
    participant DB as PostgreSQL

    TCH->>API: POST /admin/homework {classSectionId, subjectId, title, dueDate, priority}
    API->>DB: INSERT homework
    API-->>TCH: 201 Created

    STD->>API: GET /admin/homework/mine (or /admin/homework/student)
    API-->>STD: [{title, subject, dueDate, priority, status}]

    PAR->>API: GET /admin/homework/parent
    API->>DB: resolve linked child, then class, then homework
    API-->>PAR: Child's homework

    TCH->>API: PUT /admin/homework/:id {status:'completed'}
    TCH->>API: DELETE /admin/homework/:id
    API-->>TCH: 200 OK
```

---

## 10. Timetable & Academic-Session Flow

```mermaid
sequenceDiagram
    participant ADM as Admin
    participant TCH as Teacher
    participant STD as Student
    participant API as Fastify API
    participant DB as PostgreSQL

    Note over ADM,DB: Session + Build
    ADM->>API: POST /admin/academic-sessions, /:id/set-current
    ADM->>API: POST /admin/periods, /admin/class-sections, /admin/subjects, /admin/subject-teachers
    ADM->>API: POST /admin/timetable {classSectionId, term, effectiveFrom, slots:[...]}
    API->>DB: INSERT timetables (version auto-increment) + timetable_slots
    API-->>ADM: Timetable vN created

    Note over TCH,STD: View
    TCH->>API: GET /admin/timetable/me?date=... (also /today, /teacher/:id)
    API->>DB: latest version, filter day_of_week
    API-->>TCH: [{period, subject, class, room}]
    STD->>API: GET /admin/timetable/class?classSectionId=...
    API-->>STD: Today's schedule

    Note over ADM,DB: Version Control
    ADM->>API: POST /admin/timetable (new version)
    API->>DB: version = prev + 1 (old kept for history)
    ADM->>API: GET /admin/timetable/class/:id/versions
    API-->>ADM: Version list
```

---

## 11. Finance Flow (Fees → Razorpay → Statement)

```mermaid
sequenceDiagram
    participant ACC as Accountant/Admin
    participant PAR as Parent/Student
    participant API as Fastify API
    participant RAZOR as Razorpay
    participant DB as PostgreSQL

    Note over ACC,DB: Fee Setup
    ACC->>API: POST /admin/fees {title, amount, dueDate, classSectionId?}
    API->>API: requireRole(admin|accountant) + Zod
    API->>DB: INSERT fee_structures (institutionCode from session)
    API-->>ACC: 201 fee created

    Note over PAR,RAZOR: Online Checkout (Razorpay)
    PAR->>API: POST /payments/order {feeStructureId}
    API->>API: requireRole(parent|student)
    API->>RAZOR: create order (per-tenant keys, encrypted at rest)
    RAZOR-->>API: order_id
    API->>DB: INSERT payment_orders
    API-->>PAR: order details
    RAZOR-->>API: POST /payments/webhook/:institutionCode (HMAC)
    API->>DB: verify signature, INSERT payment_transactions, mark order paid
    PAR->>API: GET /payments/:orderId (poll status)
    API-->>PAR: paid

    Note over ACC,DB: Offline Collection + Reconciliation
    ACC->>API: POST /admin/fee-payments {feeStructureId, studentId, amount}
    API->>DB: INSERT fee_payments (createdBy = session uid; receipt_no)
    ACC->>API: GET /payments/orders (reconcile)
    ACC->>API: POST /payments/:orderId/refund (admin)

    Note over PAR,DB: Statements
    PAR->>API: GET /admin/fees/parent, child from session scope
    API-->>PAR: [{title, amount, status, dueDate, receiptNo}]
```

**Tenancy rules:** `extractInstCode` reads the institution **only from the session**; body/query tenant values are ignored. Fee/payment update+delete are `WHERE institution_code = session`. `payment_receipt_sequences` guarantees per-tenant receipt numbers.

---

## 12. Library Flow

```mermaid
sequenceDiagram
    participant LIB as Librarian
    participant STD as Student
    participant API as Fastify API
    participant DB as PostgreSQL

    Note over LIB,DB: Catalog (open to any authenticated user)
    LIB->>API: POST /library/books, categories, authors, copies
    STD->>API: GET /library/books, /library/books/:id
    API-->>STD: Catalog

    Note over LIB,DB: Circulation
    LIB->>API: POST /library/loans/issue {copyId, memberId}
    API->>DB: INSERT library_loans (due date)
    LIB->>API: POST /library/loans/:id/return
    API->>DB: close loan, assess fine if overdue/damaged
    LIB->>API: POST /library/loans/:id/renew

    Note over LIB,DB: Fines
    LIB->>API: POST /library/fines/:id/pay, /:id/waive, /fines/damage
    API->>DB: library_fines + library_payment_transactions

    Note over STD,DB: Self-service
    STD->>API: GET /library/me (my loans + fines)
    API-->>STD: My library

    Note over LIB,DB: Admin
    LIB->>API: GET /library/dashboard, /library/reports, /library/members
    LIB->>API: POST /library/pyqs, /pyqs/:id/download (question papers)
```

---

## 13. Transport / Bus Tracking Flow

```mermaid
sequenceDiagram
    participant ADM as Admin
    participant DRV as Driver
    participant PAR as Parent/Student
    participant API as Fastify API
    participant DB as PostgreSQL

    Note over ADM,DB: Setup
    ADM->>API: POST /transport/admin/vehicles, /admin/routes, /admin/routes/:id/stops
    ADM->>API: POST /transport/admin/assignments (student to stop)

    Note over DRV,DB: Trip Telemetry
    DRV->>API: GET /transport/driver/assignment
    DRV->>API: POST /transport/driver/trips/start
    loop every few seconds
        DRV->>API: POST /transport/driver/trips/:id/location {lat,lng}
        API->>DB: INSERT bus_locations
    end
    DRV->>API: POST /transport/driver/trips/:id/end

    Note over PAR,DB: Live View
    PAR->>API: GET /transport/my-bus (assignment)
    PAR->>API: GET /transport/stream (SSE live location)
    API-->>PAR: live bus position stream
```

---

## 14. Admissions / Admission Flow

```mermaid
sequenceDiagram
    participant PUB as Applicant (public)
    participant ADMO as Admission Officer
    participant API as Fastify API
    participant DB as PostgreSQL

    Note over PUB,DB: Public directory (no auth)
    PUB->>API: GET /admissions/public-institutions
    PUB->>API: GET /admissions/public-institutions/:code

    Note over ADMO,DB: Officer Pipeline
    ADMO->>API: GET /admission/stats, /admission/courses
    ADMO->>API: POST /admission/courses, GET/POST /admission/form-config
    ADMO->>API: GET /admission/applications, POST /admission/applications
    ADMO->>API: POST /admission/applications/:id/allocate
    ADMO->>API: POST /admission/applications/:id/confirm (or /unallocate, /cancel)
    API->>DB: admission_applications to admission_courses seat allocation
    ADMO->>API: PATCH /admissions/:id/status
```

---

## 15. Notifications, Email & Announcements Flow

```mermaid
sequenceDiagram
    participant ADM as Admin/Principal
    participant API as Fastify API
    participant JOB as Queue + Scheduler
    participant SES as AWS SES v2
    participant PUSH as Expo Push
    participant U as Users

    Note over ADM,API: Author
    ADM->>API: POST /announcements (targets), POST /:id/publish
    ADM->>API: POST /principal-notices
    ADM->>API: POST /notifications/send, /campaigns, /campaigns/:id/launch

    Note over JOB,SES: Delivery
    API->>JOB: enqueue
    JOB->>SES: SendEmail (SES v2, config set)
    JOB->>PUSH: Expo push (push_tokens)
    SES-->>API: POST /email/webhook/sns/:secret (bounces/complaints)
    API->>API: requireNotifyServiceRequest (verifyNotifyServiceRequest)
    API->>JOB: notification_audit_log

    Note over U,API: Consume
    U->>API: GET /announcements/feed, /upcoming-events, /unread-count
    U->>API: GET /notifications, /preferences, PUT /read-all
```

---

## 16. Frontend Component Architecture

```mermaid
graph TB
    subgraph Root["app/_layout.tsx"]
        NAV["Expo Router (13 role groups)"]
        FONT["Poppins / Montserrat (Global)"]
        GUARD["ProtectedRoute + routeGuards.ts"]
        SEC["secureStorage.ts (expo-secure-store)"]
    end

    subgraph Shared["features/shared/ — 39 components, 12 dirs"]
        SH1["AppButton, AppInput, AppCard, AppModal"]
        SH2["LoadingView, EmptyState, ErrorState, ShimmerSkeleton"]
        SH3["useAuthGuard, useAppSync, usePushNotifications"]
        SH4["permissions.ts, routeGuards.ts, roles.ts"]
        SH5["maps/, payments/, transport/, formFields/"]
    end

    subgraph AdminF["features/admin — 20"]
        A1["AdminHome*, Drawer, Dashboard/Students/Teachers/Users"]
        A2["Academics, Attendance, Timetable, Institution, Profile"]
    end

    subgraph TeacherF["features/teacher — 39"]
        T1["Home (donut/bar/periods/announcements), TimetableView"]
        T2["AttendanceMarkingView, ClassAttendanceReport"]
        T3["HomeworkView, ChatView, LocateStudents, leave"]
    end

    subgraph StudentF["features/student — 24"]
        S1["Home (attendance card, periods, announcements, fees)"]
        S2["Timetable, Attendance, Marks, Homework"]
        S3["BusTrackingView, skeletons/"]
    end

    subgraph ParentF["features/parent — 23"]
        P1["HomeDashboard, Attendance, Marks, Track (bus)"]
        P2["Homework, FeesView (self-fetch + mapParentFees)"]
    end

    subgraph RoleF["Other role features"]
        LIBF["librarian 22, home, catalog, loans, fines, PYQ"]
        PRNF["principal 12, notices, reviews"]
        HODF["hod 12, kpis, faculty, courses, eligibility"]
        ACCF["accountant 13, fees, dues, income"]
        DRVF["driver 8, trips, profile"]
        PLACEF["placement 8, drives, members, applications"]
        ADMF["admission 10, courses, applications, form-config"]
        ANNF["announcements 10, feed, composer"]
        RC["review-cycle 3, staff evaluation"]
        AUTHF["auth 2, LoginForm, ChangePasswordForm"]
    end

    Root --> Shared
    Root --> AUTHF
    Shared --> AdminF
    Shared --> TeacherF
    Shared --> StudentF
    Shared --> ParentF
    Shared --> RoleF

    style Root fill:#1a1b26,stroke:#7aa2f7,color:#c0caf5
    style Shared fill:#1a1b26,stroke:#565f89,color:#c0caf5
    style AdminF fill:#1a1b26,stroke:#ff9e64,color:#c0caf5
    style TeacherF fill:#1a1b26,stroke:#bb9af7,color:#c0caf5
    style StudentF fill:#1a1b26,stroke:#9ece6a,color:#c0caf5
    style ParentF fill:#1a1b26,stroke:#73daca,color:#c0caf5
    style RoleF fill:#1a1b26,stroke:#F4C430,color:#c0caf5
```

---

## 17. Data Flow by Role

```mermaid
graph LR
    subgraph Developer["Developer"]
        D1["Manage Institutions"] --> D2["Manage Admins"] --> D3["Revenue Stats, Audit"]
    end

    subgraph Admin["Admin / Principal / HOD"]
        A1["Students, Teachers, Users"]
        A2["Classes, Subjects, Timetable, Sessions"]
        A3["Exams, Fees, Payroll"]
        A4["Announcements, Notices, Dashboard"]
        A1 --> A2 --> A3 --> A4
    end

    subgraph Teacher["Teacher"]
        T1["Timetable"] --> T2["Mark Attendance"] --> T3["Enter Marks"]
        T1 --> T4["Homework"] --> T5["Chat Parents"]
    end

    subgraph Student["Student"]
        S1["Schedule"] --> S2["Attendance"] --> S3["Marks"]
        S4["Library, Documents"] --> S5["Fees (pay online)"]
        S6["Homework, Bus Tracking"]
    end

    subgraph Parent["Parent"]
        P1["Select Child"] --> P2["Attendance, Marks"]
        P1 --> P3["Homework, Bus Tracking"]
        P1 --> P4["Fees (Razorpay checkout)"]
    end

    subgraph Librarian["Librarian"]
        L1["Catalog (books/copies)"] --> L2["Loans Issue/Return"] --> L3["Fines, Members, Reports"]
    end

    subgraph Driver["Driver"]
        DR1["Assignment"] --> DR2["Start Trip"] --> DR3["Stream Location"] --> DR4["End Trip"]
    end

    style Developer fill:#1a1b26,stroke:#f7768e,color:#c0caf5
    style Admin fill:#1a1b26,stroke:#ff9e64,color:#c0caf5
    style Teacher fill:#1a1b26,stroke:#bb9af7,color:#c0caf5
    style Student fill:#1a1b26,stroke:#9ece6a,color:#c0caf5
    style Parent fill:#1a1b26,stroke:#73daca,color:#c0caf5
    style Librarian fill:#1a1b26,stroke:#7dcfff,color:#c0caf5
    style Driver fill:#1a1b26,stroke:#e0af68,color:#c0caf5
```

---

## 18. Technology Stack

```mermaid
graph TB
    subgraph FE["Frontend"]
        RN["React Native 0.88.0, React 19.3"]
        EXPO["Expo SDK 58 (~58.0.19)"]
        ROUTER["Expo Router ~58.0.26"]
        ZUSTAND["Zustand ^5.0.12"]
        RQ["TanStack React Query ^5.96.2"]
        REANIMATED["react-native-reanimated 4.7.1"]
        SVG["react-native-svg 15.16.0, chart-kit"]
        MAPS["react-native-maps 1.29.11"]
        RAZOR_SDK["react-native-razorpay ^3.0.0"]
        FIREBASE_FE["firebase ^12.12.0"]
        ZOD_FE["zod ^4.4.3"]
    end

    subgraph BE["Backend"]
        FASTIFY["Fastify ^5.2.0"]
        TS["TypeScript ^5.7.2"]
        DRIZZLE["Drizzle ORM ^0.38.3 + kit ^0.30.1"]
        PG["PostgreSQL (Neon), pg ^8.13.1"]
        ZOD["Zod ^3.24.1"]
        FBADMIN["firebase-admin ^13.0.1"]
        RAZOR["razorpay ^2.9.8"]
        SES_SDK["@aws-sdk/client-sesv2 ^3.1157.0"]
        FASTRATE["@fastify/rate-limit ^11.2.0"]
        HELMET["@fastify/helmet ^13.1.2, cors ^10.0.1"]
        VITEST["Vitest ^3.2.7 — 464 tests / 39 files"]
    end

    subgraph EXT["External"]
        E1["Firebase Authentication"]
        E2["Firebase Storage"]
        E3["Razorpay"]
        E4["AWS SES v2 + SNS"]
    end

    RN --> EXPO --> ROUTER
    ZUSTAND --> RN
    RQ --> RN
    SVG --> RN
    MAPS --> RN
    RAZOR_SDK --> RN
    FIREBASE_FE --> RN
    ZOD_FE --> RN

    FASTIFY --> TS --> DRIZZLE --> PG
    ZOD --> FASTIFY
    FBADMIN --> FASTIFY
    RAZOR --> FASTIFY
    SES_SDK --> FASTIFY
    E1 --> FBADMIN
    E2 --> FBADMIN
    E3 --> RAZOR
    E4 --> SES_SDK

    style FE fill:#1a1b26,stroke:#7aa2f7,color:#c0caf5
    style BE fill:#1a1b26,stroke:#ff9e64,color:#c0caf5
    style EXT fill:#1a1b26,stroke:#bb9af7,color:#c0caf5
```

---

## 19. Color & Design System

```mermaid
graph LR
    subgraph Theme["Theme Constants"]
        P["Primary: #F4C430 (Gold)"]
        S["Secondary: #171717 (Near Black)"]
        B["Border: #E8E5DC (Warm Gray)"]
        C["Card BG: #FFFEFE (Off White)"]
        D["Dark: #1A1B1C (Teacher Cards)"]
    end

    subgraph Fonts["Typography"]
        F1["Poppins 400-800"]
        F2["Montserrat (@expo-google-fonts)"]
    end

    subgraph Borders["Border Radius"]
        BR1["input: 6, button: 7, card: 8"]
        BR2["modal: 10, bottomSheet: 12"]
    end
```

Styling is plain React Native `StyleSheet` using `constants/theme` (`Colors`, `BorderRadius`). No NativeWind/Tailwind config exists.

---

## 20. Security & Data Integrity

```mermaid
graph TB
    subgraph IDOR["Tenant Isolation (IDOR fixes)"]
        I1["extractInstCode(session only), empty to 403 NO_INSTITUTION"]
        I2["Fee/Payment update + delete WHERE institution_code = session"]
        I3["createdBy / stamps from request.user.uid"]
        I4["Parent/Student statements, child resolved only from session"]
    end

    subgraph Fallback["Silent Fallback Removed"]
        F1["db === null to memory mode OK (dev)"]
        F2["db !== null + query fails to rethrow"]
        F3["Auth DB lookup fails to 503 (fail closed)"]
    end

    subgraph Revocation["Session Revocation"]
        R1["verifiedTokenCache (60s TTL)"]
        R2["markTokenRevoked() on logout + change-password"]
        R3["same-second token rejected (401 INVALID_TOKEN)"]
    end

    subgraph TX["withTransaction()"]
        T1["createStudent, promote, graduate"]
        T2["bulkFeed, markAttendance, createExam"]
        T3["Firebase Auth calls stay OUTSIDE tx"]
    end

    subgraph Hardening["HTTP Hardening"]
        H1["Helmet headers + HSTS in prod"]
        H2["CORS exact-origin (refuses wildcard in prod)"]
        H3["Rate limit 3000/min (prod), early error handler"]
        H4["trustProxy = CIDR only (never 'true' in prod)"]
        H5["bodyLimit 1MB, request 30s, connection 10s"]
    end

    subgraph Secrets["Secrets"]
        S1["Payment creds encrypted (PAYMENT_CONFIG_MASTER_KEY)"]
        S2["Webhook auth via per-tenant HMAC + SNS secret"]
        S3["Passwords / OTP hashed (password.ts, encryption.ts)"]
    end

    subgraph Test["Vitest (server)"]
        X1["464 tests, 39 files"]
        X2["auth, authCache, authGate, verifiedTokenCache"]
        X3["extractInstCode, normalizeRole, adminSchema"]
        X4["payments (schema/config/service/razorpay/receipt)"]
        X5["library, payroll, announcements, transport, hod"]
    end

    subgraph DEF["Explicitly Deferred (see DEFERRED.md)"]
        Z1["SMS, PDF receipts"]
        Z2["npm audit follow-ups"]
    end

    style IDOR fill:#1a1b26,stroke:#f7768e,color:#c0caf5
    style Fallback fill:#1a1b26,stroke:#ff9e64,color:#c0caf5
    style Revocation fill:#1a1b26,stroke:#7dcfff,color:#c0caf5
    style TX fill:#1a1b26,stroke:#9ece6a,color:#c0caf5
    style Hardening fill:#1a1b26,stroke:#7aa2f7,color:#c0caf5
    style Secrets fill:#1a1b26,stroke:#bb9af7,color:#c0caf5
    style Test fill:#1a1b26,stroke:#73daca,color:#c0caf5
    style DEF fill:#1a1b26,stroke:#565f89,color:#c0caf5
```

---

## 21. File Count Summary

| Layer | Count |
|-------|-------|
| **Server — Modules** | 18 (academics, admin, admission, admissions, announcements, auth, counseling, developer, hod, institutions, library, notifications, payments, payroll, placement, shared, transport, users) |
| **Server — Route files** | 21 · ~290 endpoints |
| **Server — Controllers** | 17 |
| **Server — Services** | 20 (+ `withTransaction` on multi-write paths) |
| **Server — Repositories** | 11 (no silent DB to memory fallback) |
| **Server — Middleware** | 3 files, 11 guards (`auth.ts`, `authCache.ts`, `verifiedTokenCache.ts`) |
| **Server — Schema** | `schema.ts` + `0000_full_schema.sql`, **68 tables** (+ legacy history in `drizzle/legacy/`) |
| **Server — Tests** | Vitest — **464 tests / 39 files** |
| **Server — Background jobs** | notification queue, announcement scheduler, payroll scheduler, payment sweeper, DB keepAlive — all intervals env-configurable |
| **Frontend — App route groups** | 13 role groups · 82 `.tsx` under `app/` |
| **Frontend — Features** | 17 feature dirs · 263 `.tsx` |
| **Frontend — API Client** | 19 files · 286 exported functions |
| **Frontend — Stores** | 3 (`secureStorage.ts`, `useUserStore.ts`, `useConfigStore.ts`) |
| **Frontend — Shared** | 39 components across 12 subdirs |
| **Database** | 68 tables · consolidated migration + legacy history |

---

## 22. External Integrations

| Service | Purpose | Config |
|---------|---------|--------|
| **Firebase Auth** | Identity, tokens, revocation | `FIREBASE_PROJECT_ID`, Admin SDK |
| **Firebase Storage** | Profile pics, documents | `FIREBASE_STORAGE_BUCKET` |
| **Razorpay** | Fee payment orders/refunds | `institution_payment_config` (encrypted), `PAYMENT_MODE` |
| **AWS SES v2** | Transactional + campaign email | `AWS_ACCESS_KEY_ID`, `SES_REGION`, `EMAIL_FROM` |
| **AWS SNS** | SES bounce/complaint webhook | `EMAIL_SNS_WEBHOOK_SECRET` |
| **Expo Push** | Mobile push notifications | `push_tokens` |
| **Neon PostgreSQL** | Primary data store (68 tables) | `DATABASE_URL`, pool max 30 |
| **Fly.io** | Backend hosting | `kivquo-test-backend.fly.dev`, region `sin` |

---

## 23. Environment & Runtime Notes

- **Ports:** server `5000` (`HOST` default `0.0.0.0`).
- **Rate limiting** is enabled only when `NODE_ENV=production`; route-level `config.rateLimit` overrides are inert otherwise.
- **CORS:** exact-origin allowlist in production; the server refuses to start with an empty `CORS_ORIGINS` in prod. Mobile/curl (no `Origin`) always allowed.
- **`TRUST_PROXY`:** for a self-hosted proxy, set to its specific CIDR (e.g. `127.0.0.1`); **never** `true` in production. On Fly leave it empty: the rate limiter keys on `Fly-Client-IP` (see `shared/utils/clientIp.ts`), or on `RATE_LIMIT_IP_HEADER` if set.
- **DNS:** `.neon.tech` may not resolve on some networks — local Node DB work uses `--import ./scripts/dns-shim.mjs`.
- **DB keepAlive + schedulers** start after `listen()`; stopped on `SIGINT`/`SIGTERM` with a 10s forced-exit guard.
- **Scheduler cadence & Neon cost:** every sweep is a DB query, so on a scale-to-zero Neon branch set `DB_KEEPALIVE_INTERVAL_MS=0` and the `*_SWEEP_INTERVAL_MS` vars above the 5-min idle window. Notification latency is unaffected — creating a notification nudges the queue, so `NOTIFICATION_QUEUE_INTERVAL_MS` only governs the safety-net poll.
- **Token revocation:** Firebase `tokensValidAfterTime` is second-precision; `verifiedTokenCache.markTokenRevoked` rejects same-second tokens.
