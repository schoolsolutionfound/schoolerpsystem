# How KIVQUO Works — A Simple End-to-End Flow Guide

This document explains, in plain words, how the whole system works: what
happens when someone opens the app, signs in, taps a button, and how that tap
travels all the way to the database and back as an answer on the screen.

No file names or folder names are used. Only the *layers* and the *steps*.

---

## 1. The big picture

The system is made of a few simple pieces:

| Piece | Plain name | What it really is (technical) |
|-------|-----------|-------------------|
| The App | **The App (client)** | What the user sees and taps (mobile + web). — React Native / Expo app |
| The Server | **The Server (API)** | Receives requests, checks who you are, does the work, and answers. — Fastify API |
| The Database | **The Database (PostgreSQL)** | The warehouse where all records live. — PostgreSQL (Neon), read/written via Drizzle |
| Identity Service | **The Login Service (Firebase Auth)** | Checks emails and passwords and hands out an "ID badge" (token). |
| Side helpers | **The Helpers** | Email (OTP / receipts), Push notifications, Payment gateway. — Amazon SES, Expo push, Razorpay |

The golden rule:

> **The App never talks to the Database directly.**
> The App only talks to the Server. The Server is the only one allowed to read
> and write the Database.

Why? Because the Server is where security lives — it decides if *you* are
allowed to do what you asked.

---

## 2. The layers inside the Server (the universal pattern)

Every request, in every feature, moves through the same layers in the same
order. Think of it like a restaurant:

```
App  →  API window  →  Gatekeeper  →  Handler  →  Brain  →  Records Keeper  →  Database
                                                                    ↑
                                                              (query runs here)
        ←  ←  ←  ←  ←  ←  ←  ←  the answer travels back the same way  ←  ←  ←
```

| Layer | Plain name | What it does |
|-------|-----------|--------------|
| API window | **The Window (API route / endpoint)** | A fixed address the App is allowed to knock on, e.g. `/library/books`. |
| Gatekeeper | **The Gatekeeper (auth middleware)** | Checks the ID badge (token) on every private request. If bad, it stops the request right here with "Unauthorized". |
| Handler | **The Handler (controller)** | The receptionist for that one endpoint. Reads what was sent, calls the Brain, and shapes the reply. |
| Brain | **The Brain (service)** | The business rules. "Is this allowed? Is this data valid? Combine two things before saving." |
| Records Keeper | **The Records Keeper (repository)** | The only layer that knows how to talk to the Database. It turns a request into a **query**. |
| Database | **The Database (SQL / query engine)** | Runs the query and returns raw rows. |

So a full trip is always:

```
user taps → App sends request → Window → Gatekeeper → Handler → Brain
→ Records Keeper → query → Database returns rows
→ back up the same chain → App shows the result
```

That is the whole architecture. Everything below is just this pattern applied to
each feature.

---

## 3. A concrete example: teacher opens the class list

1. **The App:** the teacher taps "My Classes". The screen calls a function that
   asks the Server for the class list.
2. **The App adds the ID badge:** before sending, it attaches the teacher's
   token (`Authorization: Bearer <token>`).
3. **The Window (API route):** the request lands on an endpoint like `GET /.../classes`.
4. **The Gatekeeper (auth middleware):** verifies the token, finds the teacher's account, sees
   role = *teacher* and institution = *TST001*, and lets it pass.
5. **The Handler (controller):** reads the teacher's id from the verified request.
6. **The Brain (service):** decides *which* classes this teacher may see (only their own
   institution, only their assigned ones).
7. **The Records Keeper (repository):** builds a query such as
   `select * from classes where institution_code = 'TST001' and teacher_id = ...`.
8. **The Database (SQL):** runs the query, returns the rows.
9. **Back up the chain:** the rows are shaped into a clean JSON answer:
   `{ success: true, data: [ ... ] }`.
10. **The App:** receives `data`, and re-renders the screen with the list.

If anything is wrong at any layer, the answer comes back shaped like
`{ success: false, error: { message, code } }` and the App shows the message.

---

## 4. Signing in (login) — step by step

This is the most important flow, so here it in full.

1. **Splash screen** shows for a moment while the App loads saved state.
2. **Login screen:** the user types **email** and **password** and taps
   **Sign in**. (As they type, the App quietly "pings" the Server's `/health`
   so a sleeping server wakes up ahead of time.)
3. **The Login Service (Firebase):** the App sends the email + password straight
   to the Login Service (not to our Server). It answers with the user's identity
   **and an ID badge (token)**.
   - Wrong password / no such account → the Login Service rejects it and the App
     shows "Incorrect email or password." (This never reaches our Server.)
4. **The App now has a token.** It immediately calls our Server endpoint
   `/auth/login-sync` with that token attached.
5. **The Gatekeeper (auth middleware):** verifies the token with the Login Service. If valid, it
   looks the user up in the Database to find their **role** and **institution**.
   - No account row exists → stops with "No account is provisioned for this
     email. Contact your administrator."
   - No role assigned → stops with "No role assigned."
   - If the token is bad → "Unauthorized".
6. **The Brain (login-sync):** gathers everything the App needs to start: name,
   role, institution details, whether the password must be changed, whether the
   email is verified, whether the profile is complete, and any special access
   (e.g. placement).
7. **The App stores that profile** and marks the session "ready".
8. **Routing:** the App sends the user to the correct place based on the flags
   (see section 5).

> Note: the badge that the Login Service gives is short-lived. Just before each
> request, the App refreshes it. The Server also remembers (briefly) that a
> badge is valid, so it doesn't ask the Login Service on *every* single request.

---

## 5. What happens right after login (finding your dashboard)

Once the profile is ready, the App asks a few simple questions **in order** and
sends the user to the first place that matches:

```
Is the account blocked?          → No-access screen
Is the email verified?           → "Verify your email" screen
Must the password be changed?    → "Change your password" screen
Is the profile incomplete?       → "Complete your profile" screen
Otherwise                        → The home dashboard for your role
```

Each role has its own dashboard and its own set of screens. The App is split
into role areas (Admin area, Teacher area, Student area, Parent area, and so
on), and the user can only reach the area that matches their role.

Some people hold **more than one role** (for example a teacher who also manages
the library). They get a "switch workspace" option, and the App swaps to the
other role's dashboard without logging out.

---

## 6. First-time users (the onboarding gates)

New or reset accounts go through three gates, always in this order:

1. **Password change** — if the account was created with a temporary password,
   the Gatekeeper blocks everything except the few screens needed to change it.
   The user sets a new password; all old sessions are invalidated.
2. **Email verification** — when enforced, an unverified user is held on the
   "verify email" screen. The App asks the Server to send a **6-digit code** by
   email, the user enters it, and the Server marks the email verified.
3. **Complete profile** — the user fills any missing details their role needs
   (phone, guardian info, and so on).

Only after all three does the user reach the dashboard.

---

## 7. How accounts come into existence (there is no public sign-up)

Users **cannot sign themselves up**. Accounts are created by the people
responsible for them:

```
Developer            → onboards an Institution
Institution Admin    → creates Teachers, Staff and Students
                      (one by one, or by importing a list)
Admission Officer    → processes applicant admissions (a different door)
```

For each created account, the system makes two things:
- an **identity** in the Login Service (with a temporary password), and
- a **record** in the Database with a role and an institution.

That pair is what lets the person log in and land in the right place.

---

## 8. Forgot password / reset

1. The user taps **Forgot password** and enters their email.
2. The App calls the Server (`/auth/forgot-password`).
3. **The Brain:** generates a **6-digit code**, stores it with a short expiry,
   and emails it (via the Email Helper / Amazon SES).
4. The user enters the code + a new password.
5. The App calls the Server (`/auth/reset-password`). The Brain checks the code
   (and counts wrong attempts), then updates the password in the Login Service.
6. The user is signed out everywhere and signs in again with the new password.

---

## 9. Logout

1. The user taps **Logout**.
2. The App calls the Server (`/auth/logout`).
3. **The Brain** tells the Login Service to revoke all of that user's sessions,
   so no old badge can be reused.
4. The App clears the saved profile and returns to the login screen.

---

## 10. Who can do what (roles)

Every request carries a role. The Gatekeeper and the Brain use it to decide
whether an action is allowed. The main roles:

| Role | Roughly, they… |
|------|----------------|
| **Developer** | Onboards institutions, manages the whole platform. Sees everything. |
| **Institution Admin** | Runs one institution: people, classes, fees, config. |
| **Principal** | Oversees the institution; approves, views reports, notices. |
| **HOD** | Runs a department: faculty, courses, timetables for the department. |
| **Teacher** | Attendance, marks, homework, their classes only. |
| **Counselor** | Student counseling records and student directory. |
| **Student** | Views their own attendance, marks, homework, timetable, fees. |
| **Parent** | Views their linked child's information. |
| **Librarian** | Library catalog and circulation (issue/return/fines). |
| **Accountant** | Fees, collection, receipts, payroll views. |
| **Driver** | Shares the bus location; transport duties. |
| **Placement Officer** | Placement drives, companies, applications. |
| **Admission Officer** | Admissions, applicants, seat matrix. |

**Two rules that always apply:**
- **Institution isolation:** an Admin of school A can never see or change
  school B's data. Every query is filtered by the user's institution.
- **Least privilege:** each endpoint names the roles allowed to use it; anything
  else gets "Access denied".

---

## 11. The feature flows (all the same shape)

Each of these is just section 2's pattern with different words. Read each block
as: *the tap → the request → the work → the answer.*

### Attendance
```
Teacher taps "Mark Attendance" for a class
 → App sends the class + list of present/absent students
 → Gatekeeper (teacher) → Handler → Brain (checks it is their class, today's date)
 → Records Keeper writes an attendance record (one row per student)
 → Database saves → answer "saved" → App shows a success tick
Student views their attendance
 → request → Brain filters to that student only → query → rows → App shows %
```

### Marks, Exams & Homework
```
Teacher enters exam marks → request → Brain validates range & subject
 → Records Keeper upserts marks rows → Database → answer → App confirms
Student views results → request → Brain restricts to own student id
 → query → rows → App renders a report card
```

### Timetable
```
HOD/Admin builds the timetable → request → Brain checks for clashes
 → Records Keeper saves slots → Database → answer → App shows the grid
Student/Teacher views timetable → query by their class/teacher → rows → App
```

### Fees & Payments
```
Admin sets a fee structure → request → Brain splits it into per-student dues
 → Records Keeper creates due rows → Database
Accountant records a cash payment → request → Brain builds a receipt
 → Records Keeper saves payment → Database → App shows the receipt
Parent pays online
 → App asks Server to create a payment order → Brain computes the amount
 → Server creates a Razorpay order (Payment Helper) and stores a pending order
 → App opens the Razorpay screen → user pays
 → Razorpay tells the Server ("webhook") it is paid → Gatekeeper (special
   signature check) → Brain marks the dues paid and issues a receipt
 → Database updated → App shows "paid"
(A quiet background job expires unpaid orders after a set time.)
```

### Library
```
Librarian adds a book → request → Brain checks for duplicates
 → Records Keeper saves the book → Database → App confirms
Librarian issues a book → request → Brain checks the member's limit & fines
 → Records Keeper writes a loan → Database
Return/renew/fine → same pattern → ledger updated → App shows the new state
```

### Transport (live bus tracking)
```
Driver's app shares its location → request → Records Keeper saves the point
Parent opens "Track bus"
 → App opens a live stream (not a one-time request) to the Server
 → Server keeps pushing the latest location as it changes
 → the marker moves on the parent's map in real time
```

### Announcements & Notifications
```
Admin creates an announcement → request → Brain decides the audience
 → Records Keeper saves it → a background job delivers push/email
 → App shows it; when opened, a "read" is recorded
Any action that creates a notification also "nudges" the delivery queue
 (so the user gets it fast, even though the queue normally runs slowly).
```

### Admissions
```
Admission Officer opens an applicant → request → Brain loads the application
 → Records Keeper updates stage/status → Database → App shows progress
When admitted → Brain creates the student account (identity + record)
```

### Placement
```
Placement Officer posts a drive/company → request → Records Keeper saves it
Student applies → request → Brain checks eligibility → Records Keeper saves
   an application → Database → App shows "applied"
Officer updates results → notification goes to the students
```

### Payroll
```
Accountant generates payroll for a month → request → Brain computes salaries,
   deductions, net pay → Records Keeper saves the run → Database
 (A background job can process scheduled runs on its own.)
Staff views payslips → query by their id → rows → App shows the payslip
```

### Counseling
```
Counselor logs a session for a student → request → Brain checks role
   (counselor/principal/admin only) → Records Keeper saves it → Database
Views the student directory → restricted to counselor/principal/admin
```

### Academics setup (classes, subjects, courses)
```
Admin/HOD creates a class/section/subject → request → Brain validates
   against the institution's structure → Records Keeper saves → Database
```

---

## 12. Things that run by themselves (background jobs)

Some work is not triggered by a tap — it happens on its own clock, inside the
Server, after it starts. Each looks at the Database, finds work to do, and does
it:

| Job | What it does |
|-----|--------------|
| **Notification queue** | Delivers queued in-app/push/email notifications. |
| **Announcement sweep** | Publishes announcements whose scheduled time has come. |
| **Payment-order sweeper** | Expires online payment orders that were never paid. |
| **Payroll scheduler** | Produces scheduled payroll runs. |
| **Database keep-alive** | Keeps the Database connection warm (optional). |

> These jobs each ask the Database a question on a timer. They are tuned with
> adjustable intervals so the Database is not woken up too often (which matters
> for cost on the hosted Database). Notifications are still delivered promptly
> because creating one **nudges** the queue immediately instead of waiting for
> the next tick.

---

## 13. The other two front doors

- **Developer Console (web):** a separate super-admin website used by the
  Developer role to onboard institutions and manage the platform. It signs in
  the same way (identity badge), then calls the Server's `/developer` endpoints.
- **Marketing Website:** a simple public website (no login) that describes the
  product.

Both still obey the same rule: they talk to the Server, and the Server talks to
the Database.

---

## 14. The one pattern to remember

Whatever the feature, the trip is identical:

```
User taps
  → App adds the ID badge
  → The Window (API route / endpoint)
  → The Gatekeeper (auth middleware: who are you? allowed?)
  → The Handler (controller: receive)
  → The Brain (service: rules & logic)
  → The Records Keeper (repository: build the query)
  → The Database (SQL: run it, return rows)
  → back up the chain, shaped as { success, data }
  → App updates the screen
```

Learn this one path, and you understand every screen in the app, the website,
and the developer console.

---

## 15. The backend services, the Database, and its branches

**The hosted services we run on** (the outside platforms behind each piece):

| Piece | Service we use | What it does for us |
|-------|----------------|---------------------|
| The Server | **Fly.io** | Hosts and runs the API (the staging and production servers). |
| The Database | **Neon** | Hosts the PostgreSQL database. |
| The Login Service | **Firebase Authentication** | Stores identities and checks passwords / issues tokens. |
| The App builds | **Expo / EAS** | Builds and ships the mobile app to the stores. |
| The code | **GitHub** | Holds the code and runs the automatic checks + deploys. |
| Payments | **Razorpay** | Online fee payments. |
| Email | **Amazon SES** | Sends OTP codes and receipts. |

**What it is:** the Database is **PostgreSQL**, hosted on a cloud service called
**Neon**. The Server talks to it through a query layer called **Drizzle** (this is
what the Records Keeper uses to build queries).

**Branches (copies of the data):** Neon can keep several *branches* of the same
database — exactly like Git branches, but for data. We keep three:

| Environment | What it is | Database branch |
|-------------|------------|-----------------|
| **Production** | The live system real users use. | `production` |
| **Staging** | A safe test copy, used to try changes before they go live. | `staging` |
| **Local / dev** | A single developer's own machine. | `dev` |

Each branch is a **full, separate copy** of the database with its own connection
URL (a secret). So:

> Testing on `staging` or `dev` can never touch the real `production` data.

**The connection URL** (which branch to use) is kept in an **environment
variable** per environment — it is never written in the code or pushed to GitHub:

- the local dev server reads the **`dev`** branch,
- the staging server reads the **`staging`** branch,
- the production server reads the **`production`** branch.

**Cost note:** Neon's free tier is billed in *compute-hours* and the database
**sleeps after a few minutes of no use**. That is why the background jobs
(section 12) are spaced out on a timer, and why a small "keep-alive" is
optional — so the database is not woken up more often than needed.

---

## 16. How to work with GitHub (the simple version)

GitHub is the shared online copy of the code, and it is the source of truth.

**The two permanent branches:**

| Branch | Is… |
|--------|-----|
| `main` | The **production** code — what real users get. |
| `staging` | The **test** code — used to try things before they go live. |

**The rule:** you never edit `main` or `staging` directly. Both are *protected*,
so a change can only arrive through a **Pull Request (PR)** — a proposed change
that gets checked and reviewed first.

**The everyday loop:**

```
1. Get the latest code and create a small branch for your change.
2. Make your edits, then "commit" them with a short message.
3. Push your branch up to GitHub.
4. Open a Pull Request against main (or staging).
5. Automatic checks run: "Build & test" and "Lint & typecheck". They must pass.
6. A teammate reviews and approves.
7. Merge the PR.
```

**What happens after a merge:**

- Changes to the **Server** deploy themselves: merge into `staging` → the
  **staging server** updates; merge into `main` → the **production server**
  updates.
- The **App** (mobile) is not auto-deployed: it is built and shipped on purpose
  (a new build is created and sent to the app stores).

**Secrets stay secret:** API keys, the database URLs from section 15, and other
passwords live in each service's settings (GitHub, Fly, Expo) — **never** in the
code or in a commit.

> Short version: branch → commit → push → Pull Request → checks pass → review →
> merge. Keep `main` = live, `staging` = test, and let the machines do the rest.
