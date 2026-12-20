# KIVQUO — School ERP System

Full-stack school management system: a React Native (Expo) mobile app and a
Fastify + PostgreSQL (Neon) backend. One codebase serves 13 role-scoped
experiences — Developer, Admin, Principal, HOD, Teacher, Counselor, Student,
Parent, Librarian, Accountant, Driver, Placement Officer, and Admission Officer.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React Native 0.88.0, React 19.3, Expo SDK 58, Expo Router 58, TypeScript 5.9 |
| State & data | Zustand 5, TanStack React Query 5 (server cache) |
| UI/motion | react-native-reanimated 4, react-native-svg + chart-kit, react-native-maps, Expo modules |
| Backend | Fastify 5, TypeScript 5.7, Drizzle ORM 0.38 |
| Database | PostgreSQL on Neon (`pg` 8.13) — 68 tables |
| Auth | Firebase Authentication (email/password), server-side `firebase-admin` |
| Payments | Razorpay (`react-native-razorpay` + server SDK) |
| Email | AWS SES v2 + SNS (bounce/complaint webhook) |
| Push | Expo Push (`push_tokens`) |
| Hosting | Fly.io (backend) · EAS (mobile builds) · Neon (database) |
| Testing | Vitest 3 — 464 tests / 39 files (backend) |

## Quick Start

### Frontend (Mobile App)

```bash
npm install
npx expo start          # or: npm start (--host lan)
```

Scan the QR code with Expo Go, or press `a` (Android), `i` (iOS), `w` (web).

### Backend (API Server)

```bash
cd server
npm install
npm run dev             # hot reload (tsx watch)
npm run build           # compile TypeScript
npm start               # production (node dist/index.js)
```

The API listens on `http://localhost:5000/api/v1`.

### Environment Variables

Copy `.env.example` to `.env` in the repo root and in `server/`:

```bash
# Root (.env) — Expo app
EXPO_PUBLIC_API_URL=http://localhost:5000/api/v1

# server/.env
DATABASE_URL=postgresql://user:pass@host/db   # Neon branch connection string
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
CORS_ORIGINS=http://localhost:5173            # required in production
TRUST_PROXY=                                   # self-hosted proxy CIDR; leave empty on Fly (uses Fly-Client-IP)
```

See `server/.env.example` for the full list (payments, SES, scheduler cadence,
etc.). Local Node DB work may need `NODE_OPTIONS="--import ./scripts/dns-shim.mjs"`
if `.neon.tech` does not resolve on your network.

## Test Credentials

> **No passwords are stored in this repository.** Ask a teammate for demo
> credentials, or provision your own account against the shared Firebase
> project (see `server/scripts/`).

| Role | Email | How to get access | Institution |
|------|-------|-------------------|-------------|
| Developer | dev@schoolerp.com | Set `DEV_SEED_PASSWORD` in `server/.env`, then `npx tsx scripts/create-dev.ts` | — |
| Admin | safwancoding1919@gmail.com | Ask a teammate, or reset with `RESET_PASSWORD` + `npx tsx scripts/reset-admin-pw.ts` | TST001 |
| Teacher (Kadar) | kadar@gmail.com | Ask a teammate | TST001 |
| Student (Safwan) | safwanhaneef786@gmail.com | Ask a teammate | TST001 |
| Test Students | `<name>.student@schoolerp.test` | (fake Firebase — cannot login) | TST001 |

> Test students (`*.student@schoolerp.test`) have synthetic Firebase UIDs and
> **cannot authenticate**. Use real accounts only.

## Folder Structure

```
schoolerpsystem/
├── app/                       # Expo Router — file-based routing
│   ├── _layout.tsx            #   Root layout (fonts, providers, maintenance gate)
│   ├── auth.tsx / welcome.tsx #   Login + onboarding
│   └── (<role>)/              #   13 role route groups:
│       # (admin) (principal) (hod) (teacher) (counselor) (student)
│       # (parent) (librarian) (accountant) (driver) (developer)
│       # (admission) (placement)
│
├── features/                  # Role-based feature modules (~263 components)
│   ├── admin/ teacher/ student/ parent/ accountant/ developer/
│   ├── shared/                #   Reusable components (AppButton, AppCard, …)
│   ├── announcements/ library/ counselor/ placement/ ... 
│   └── <role>/
│
├── api/                       # Client API layer (~280 functions)
│   ├── client.ts              #   Base apiClient (auth headers, error handling)
│   └── auth.ts academics.ts admin.ts users.ts payments.ts library.ts ...
│
├── store/                     # Global Zustand stores
│   ├── useUserStore.ts        #   Auth state, user, roles
│   ├── useConfigStore.ts      #   Institution config + maintenance
│   └── secureStorage.ts       #   Secure token persistence
│
├── constants/                 # theme.ts (colors, spacing), fonts.ts (Poppins)
├── utils/                     # errorHandler.ts (AppError)
├── schemas/                   # Zod validation schemas
├── assets/  design/           # Static assets · UI mockups
├── docs/  specs/              # Documentation · feature specs
├── .agents/rules/             # AI agent coding guidelines
├── .github/workflows/         # backend.yml (CI/CD) · app.yml (lint + typecheck)
│
├── server/                    # Fastify backend
│   ├── src/
│   │   ├── index.ts           #   Entry: plugins, route registration, schedulers
│   │   └── modules/           #   18 modules, each routes → controller → service → repository
│   │       ├── academics/ admin/ admission/ admissions/ announcements/
│   │       ├── auth/ counseling/ developer/ hod/ institutions/ library/
│   │       ├── notifications/ payments/ payroll/ placement/ transport/ users/
│   │       └── shared/        #     config/firebase.ts, db/index.ts, db/schema.ts,
│   │                          #     middleware/{auth,authCache,verifiedTokenCache}.ts,
│   │                          #     db/keepAlive.ts, utils/
│   ├── tests/                 #   Vitest suites (464 tests)
│   ├── scripts/               #   Migration/seed/Ops scripts
│   ├── drizzle/               #   0000_full_schema.sql (+ legacy history)
│   ├── Dockerfile
│   ├── fly.toml               #   Production Fly config
│   └── fly.staging.toml       #   Staging Fly config
│
├── developer-console/         # Standalone Vite + React super-admin console
│
├── ARCHITECTURE.md / .html    # System architecture (routes, tables, diagrams)
├── CONTRIBUTING.md            # Branch model, PR flow, deploys, secrets
├── PAYMENTS.md  DEFERRED.md   # Payments design · deferred features
└── README.md
```

## Backend Architecture

Every backend module follows the same 4-layer pattern:

```
routes.ts  →  controller.ts  →  service.ts  →  repository.ts  →  PostgreSQL (Drizzle ORM)
```

- **routes.ts** — Fastify route definitions with auth middleware
- **controller.ts** — request/response handling
- **service.ts** — business logic (`withTransaction()` on multi-write paths)
- **repository.ts** — database queries — **no silent in-memory fallback**
- **schema.ts** — Zod validation schemas (per module)

`server/src/index.ts` composes the Fastify app and registers 21 route files,
17 controllers, 20 services, and 11 repositories. Auth middleware verifies the
Firebase ID token, caches the revocation check for 60s, and **fails closed**
(503) when the database is unreachable.

### Background jobs

Started after `listen()`, stopped on `SIGINT`/`SIGTERM`: notification queue,
announcement scheduler, payroll scheduler, payment-order sweeper, and DB
keep-alive. Their cadence is env-configurable (`*_SWEEP_INTERVAL_MS`,
`NOTIFICATION_QUEUE_INTERVAL_MS`, `DB_KEEPALIVE_INTERVAL_MS`) — see
`server/.env.example` and `ARCHITECTURE.md` for the Neon scale-to-zero tuning.

## API Endpoints

~290 endpoints registered under `/api/v1`:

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
| `/admin/hod` | HOD | 13 |
| `/admin/counseling` | counseling | 3 |

Full route map: `ARCHITECTURE.md` §6.

## Database

**78 tables** managed by Drizzle ORM (`server/src/modules/shared/db/schema.ts`,
`server/drizzle/0000_full_schema.sql` and the numbered migrations after it, e.g.
`0001_fee_ledger.sql`, applied with `npx tsx scripts/apply-fee-ledger.ts`, and
`0002_campus_operations.sql`, applied with `npx tsx scripts/apply-campus-operations.ts`). Every table carries `institution_code`
for multi-tenant isolation — 70 institutions / 404 users are seeded in the
shared test project.

Domain clusters include: users & auth, academics (classes, subjects, timetable,
attendance, exams, marks, homework), finance (fee structures and installments, per-student
fee charges, concessions with principal approval, receipts and allocations,
payment orders/transactions, payroll), library, transport, admissions &
placement, notifications/announcements/email, and institution/admin config.
See `ARCHITECTURE.md` §2 for the full table list.

## Key Features

- **13 role-based dashboards** — tailored home screens, sidebars, and permissions per role
- **Academics** — attendance marking/rosters, exams & marks, timetable builder, homework
- **Finance** — fee structures, dues, online payments via Razorpay (orders, receipts, refunds), payroll schedules
- **Library** — catalog/inventory, circulation (issue/return/renew), fines, PYQ archive, reports
- **Transport** — driver location sharing, live bus tracking (SSE) for parents/students
- **Admissions & placement** — two-phase admission with seat matrix, placement drives/applications
- **Notifications** — in-app + push + email (SES) with campaigns, templates, and preferences
- **Announcements** — targeted, scheduled, read-tracking
- **Multi-role staff** — one account, multiple roles with workspace switching

## Environment & Deployment

| Branch | Backend (Fly.io) | Database (Neon) | App build (EAS) | API URL baked into app |
|--------|------------------|-----------------|-----------------|------------------------|
| `main` | `kivquo-test-backend` (region `sin`, always on) | `production` branch | `production` (AAB) | `https://kivquo-test-backend.fly.dev/api/v1` |
| `staging` | `kivquo-backend-staging` (region `sin`, scales to zero) | `staging` branch | `preview` (APK, internal) | `https://kivquo-backend-staging.fly.dev/api/v1` |
| local | `npm run dev` on `localhost:5000` | `dev` branch | dev client | `http://<lan-ip>:5000/api/v1` |

- Push to `staging` → auto-deploys `kivquo-backend-staging`; push to `main` → auto-deploys `kivquo-test-backend`.
- CI: `.github/workflows/backend.yml` (**Build & test** → deploy) and `.github/workflows/app.yml` (**Lint & typecheck**).
- Both `main` and `staging` are protected — land changes through a pull request after checks pass.
- EAS builds via `npx eas build --profile preview|production`; the API URL is baked at build time (OTA will not change it).

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for the full branch model, PR flow, local checks, and deploy and secret commands.

Quick version:

1. Branch off `staging` (`feat/*`, `fix/*`); open a PR into `staging`. CI (`Build & test`, `Lint & typecheck`) must pass.
2. Promote with a PR from `staging` into `main` to ship to production.
3. Read `ARCHITECTURE.md` for the system overview and `.agents/rules/` for coding guidelines.
4. Each role's code lives in `features/<role>/` and `app/(<role>)/`; backend changes go in `server/src/modules/`.
5. After backend changes, rebuild with `npm run build` in `server/`; run `npx tsc --noEmit` in root to verify frontend types.

## License

Private — school internal use only.
