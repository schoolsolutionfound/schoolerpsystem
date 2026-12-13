# How KIVQUO Works — The File Way

This is the same end-to-end story as *how-it-works.md*, but with the **real file
paths**. Where that document used made-up names ("The Window", "The Gatekeeper"),
this one names the actual files, so you can open them and follow the code.

Use it to answer: *"I tapped this. Which file runs next, and where does it hit
the database?"*

---

## 1. The map (where everything lives)

```
schoolerpsystem/
├── app/                       ← Screens (Expo Router). One file = one screen.
│   ├── auth.tsx               ← The login screen (email + password form)
│   ├── _layout.tsx            ← Root layout: mounts the auth guard for every screen
│   ├── change-password.tsx    ← First-login "set a new password" screen
│   ├── verify-email.tsx       ← First-login "verify email" screen
│   └── <role>/…               ← One folder per role (admin, teacher, student…)
│
├── api/                       ← The App's calls to the Server (one file per feature)
│   ├── client.ts              ← THE HTTP client: base URL + Bearer token + timeout
│   ├── auth.ts                ← /auth/* calls (login-sync, logout, forgot-password…)
│   ├── library.ts             ← /library/* calls
│   ├── payments.ts            ← /payments/* calls
│   └── … (one per feature: admin, users, transport, placement…)
│
├── firebaseConfig.ts          ← The App's handle to Firebase Auth ("the Login Service")
│
├── features/                  ← UI logic grouped by role + shared hooks
│   └── shared/hooks/
│       ├── useAppSync.ts      ← After sign-in: calls login-sync, stores the profile
│       └── useAuthGuard.ts    ← Decides which screen you land on after login
│
├── store/useUserStore.ts      ← Holds the signed-in profile + flags in memory
│
└── server/                    ← The backend (Fastify). Runs on Fly.io.
    └── src/
        ├── index.ts           ← Boot: plugins, mounts every route under /api/v1
        └── modules/
            ├── auth/          ← Login, logout, password, email verification
            │   ├── auth.routes.ts        ← the /auth/* endpoints (API routes)
            │   ├── auth.controller.ts    ← the handlers
            │   ├── auth.service.ts       ← the business logic
            │   ├── auth.repository.ts    ← the DB-access layer for users
            │   ├── email.verification.routes.ts
            │   └── password-reset.service.ts
            ├── shared/
            │   ├── config/firebase.ts        ← Firebase Admin (verifies tokens)
            │   ├── middleware/auth.ts        ← THE GATEKEEPER + role guards
            │   ├── middleware/authCache.ts    ← short-lived role/institution cache
            │   ├── middleware/verifiedTokenCache.ts
            │   └── db/
            │       ├── index.ts              ← Drizzle client + all DB helpers
            │       ├── schema.ts             ← every table definition
            │       └── keepAlive.ts          ← warm-connection job
            └── <feature>/     ← EVERY feature has the same 4 files, e.g. library:
                ├── library.routes.ts        ← endpoints
                ├── library.controller.ts    ← handlers
                ├── library.service.ts       ← logic
                └── library.repository.ts    ← queries (Drizzle)
```

The one idea: **every feature is the same 4-file stack** (routes → controller →
service → repository) under `server/src/modules/<feature>/`, plus a matching
`api/<feature>.ts` in the App.

---

## 2. The universal request path (with file paths)

```
Screen (app/<role>/<something>.tsx)
  │  calls a function from…
  ▼
api/<feature>.ts        e.g. listBooksApi()  — the App's typed call
  │
  ▼
api/client.ts           apiClient(): resolves base URL, attaches "Authorization: Bearer <token>",
  │                     8s timeout (60s for login/logout), unwraps { success, data }
  │  ── HTTP over the network ──►
  ▼
server/src/index.ts     the route was mounted here under a prefix, e.g. '/library'
  │
  ▼
modules/<feature>/<feature>.routes.ts        ← THE WINDOW (the endpoint)
  │   { preHandler: [authenticate] }          ← runs the gatekeeper first
  ▼
modules/shared/middleware/auth.ts            ← THE GATEKEEPER
  │   authenticate(): verify token (config/firebase.ts),
  │                   load the user row, caches role+institution
  ▼
modules/<feature>/<feature>.controller.ts    ← THE HANDLER
  │   reads request.user + body, calls the service, shapes the reply
  ▼
modules/<feature>/<feature>.service.ts       ← THE BRAIN
  │   business rules (who may see what, validation, combine data)
  ▼
modules/<feature>/<feature>.repository.ts    ← THE RECORDS KEEPER
  │   builds a Drizzle query (select/insert/update) against schema.ts tables
  ▼
modules/shared/db/index.ts  +  modules/shared/db/schema.ts
  │   the Drizzle client (postgres-js) sends SQL to…
  ▼
Neon PostgreSQL (branch: dev | staging | production)
  │   returns rows
  ▲   ── the answer travels back up the exact same chain ──
  │
api/client.ts           unwraps { success:true, data } → returns data
  ▲
Screen re-renders with the data.
```

If any layer refuses, the reply is `{ success:false, error:{ message, code } }`
and `api/client.ts` throws an `AppError` that the screen shows.

---

## 3. Login — the full file path, step by step

```
1. app/auth.tsx                          (AuthScreen — the login form)
     • on mount: useEffect calls api/client.ts → warmUpBackendApi()  → GET /health
     • user taps “Sign in” → handleAuth()
     • handleAuth() calls signInWithEmailAndPassword(auth, email, password)

2. firebaseConfig.ts                     (the App's Firebase handle)
     • Firebase Authentication checks the password.
     • success → Firebase returns the user + a fresh ID token.
     • failure → the error stays in the App ("Incorrect email or password").
       (This step never touches our own server.)

3. features/shared/hooks/useAppSync.ts   (runs as soon as a user session exists)
     • calls syncLoginApi()  in api/auth.ts

4. api/auth.ts → syncLoginApi()
     • apiClient('/auth/login-sync', { method:'POST' }, { timeoutMs: 60000 })

5. api/client.ts → apiClient()
     • currentUser.getIdToken()  → token
     • headers['Authorization'] = `Bearer ${token}`
     • POST  {baseUrl}/auth/login-sync

6. server/src/index.ts                   (the route was mounted here)
     • await apiV1.register(authRoutes, { prefix: '/auth' })

7. server/src/modules/auth/auth.routes.ts        ← THE WINDOW
     • fastify.post('/login-sync', { preHandler: [authenticate] }, loginSyncHandler)

8. server/src/modules/shared/middleware/auth.ts  ← THE GATEKEEPER
     • reads the Authorization header
     • modules/shared/config/firebase.ts → verifyIdTokenWithCachedRevocation(token)
     • shared/db/index.ts → dbFindByUid(uid)   ← a SELECT on the users table
         ↳ no row  → 403 NO_ACCOUNT
         ↳ no role → 403 NO_ROLE_ASSIGNED
     • caches role + institution (middleware/authCache.ts)
     • sets request.user = { uid, role, institutionCode, … }

9. server/src/modules/auth/auth.controller.ts    ← THE HANDLER
     • loginSyncHandler(): calls authService.loginSync(request.user, request.dbUser)

10. server/src/modules/auth/auth.service.ts      ← THE BRAIN
     • this.repo.findByUid() → modules/auth/auth.repository.ts
     • institutionService.getInstitutionByCode()  → institutions/institution.service.ts
     • placement access from schema.ts → placementMembers table
     • setCachedAuth(...) and builds the profile payload
     • returns { id, fullName, userRole, roles, institutionName,
                 mustChangePassword, profileCompleted, isEmailVerified, … }

11. back up the chain → reply { success:true, data:{ …profile… } }
     • api/client.ts unwraps .data
     • useAppSync.ts stores it via store/useUserStore.ts (setUserProfile) and
       sets isProfileSynced = true

12. app/_layout.tsx → features/shared/hooks/useAuthGuard.ts   ← the router
     • reads the flags and redirects, in order:
         !isEmailVerified        → /verify-email
         mustChangePassword      → /change-password
         !profileCompleted       → /complete-profile
         otherwise               → the role's home (routeGuards.getHomeRouteForRole)
```

Where the login reads the database: **step 8** — `shared/db/index.ts →
dbFindByUid()` runs a `SELECT … FROM users WHERE firebase_uid = …` through
Drizzle against Neon.

---

## 4. The database layer — the files that actually touch Neon

```
server/src/modules/shared/db/index.ts
    const connectionString = process.env.DATABASE_URL;      // which branch to use
    export const queryClient = postgres(connectionString, {  // postgres-js driver
      max: 10, idle_timeout: 0, connect_timeout: 10, …
    });
    export const db = drizzle(queryClient, { schema });      // the Drizzle client

    // every DB helper lives here, e.g.:
    export async function dbFindByUid(uid) {                 // SELECT a user
      const rows = await db.select().from(schema.users)
        .where(eq(schema.users.firebaseUid, uid)).limit(1);
      return rows.length ? mapUserRow(rows[0]) : undefined;
    }
    export async function dbUpsertUser(user) { … }           // INSERT … ON CONFLICT

server/src/modules/shared/db/schema.ts   ← every table (users, class_sections,
                                           library_books, payment_orders, …)

server/src/modules/shared/db/keepAlive.ts ← pins warm connections so the first
                                           query after idle is not slow
```

- A **feature repository** (`library.repository.ts`, `payment.repository.ts`, …)
  is the only place feature code builds a query. It calls the Drizzle client
  from `shared/db/index.ts` and the tables from `shared/db/schema.ts`.
- `DATABASE_URL` chooses the branch:
  - the **local dev** server reads the **`dev`** branch,
  - the **staging** server reads the **`staging`** branch,
  - the **production** server reads the **`production`** branch.
- The value comes from `server/.env` on your machine, and from **Fly.io secrets**
  on the deployed servers — never from the code.

---

## 5. A real feature end-to-end — issuing a library book

```
Screen (app/librarian/… "Issue book" button)
  → api/library.ts            issueBookApi({ bookId, memberId })  → apiClient(...)
  → POST {baseUrl}/library/loans

server/src/index.ts           route mounted: register(libraryRoutes, { prefix:'/library' })

server/src/modules/library/library.routes.ts
  → fastify.post('/loans', { preHandler: [requireLibraryStaff] }, issueBookHandler)
        └─ requireLibraryStaff (shared/middleware/auth.ts): authenticate +
           check the role is librarian / admin / principal  → else 403 FORBIDDEN

server/src/modules/library/library.controller.ts
  → issueBookHandler(): validates the body, calls libraryService.issueBook(...)

server/src/modules/library/library.service.ts
  → checks the member's loan limit, existing fines, availability (business rules)

server/src/modules/library/library.repository.ts
  → builds the query against library_loans / library_book_copies (schema.ts)
        inside a transaction (shared/db/index.ts → withTransaction)

Neon PostgreSQL  → INSERT loan row, UPDATE copy status, returns rows

  ← back: repository → service → controller → controller sends { success:true, data }
  ← api/client.ts unwraps data → the screen shows "Issued".
```

Every other feature (payments, transport, payroll, admissions, placement,
counselling, academics…) is the same 5 files, just with different rules.

---

## 6. The App → Server contract (files on both sides)

| Job | App file | Server endpoint | Server files |
|-----|----------|-----------------|--------------|
| Sign in (bootstrap) | `app/auth.tsx` → `api/auth.ts` | `POST /auth/login-sync` | `auth.routes.ts → auth.controller.ts → auth.service.ts → auth.repository.ts` |
| Sign out | `api/auth.ts` | `POST /auth/logout` | same auth stack |
| Change password | `app/change-password.tsx` → `api/auth.ts` | `POST /auth/change-password` | auth stack + `shared/config/firebase.ts` |
| Forgot / reset password | `api/auth.ts` | `POST /auth/forgot-password`, `/auth/reset-password` | `password-reset.service.ts` |
| Verify email | `api/auth.ts` | `/auth/verify-email/*` | `email.verification.routes.ts` |
| Library | `api/library.ts` | `/library/*` | `library.routes.ts → … → library.repository.ts` |
| Fees / Razorpay | `api/payments.ts` | `/payments/*` (+ webhook) | `payment.routes.ts`, `payment.sweeper.ts`, `gateway/razorpay.ts` |
| Users / profile | `api/users.ts` | `/users/*` | `users/user.*.ts` |
| Transport tracking | `api/transport.ts` | `/transport/*` | `transport/transport.*.ts` |

---

## 7. Where the environment paths split (dev → staging → production)

```
                 App (Expo/EAS)                Server (Fly.io)            Database (Neon)
local dev   EXPO_PUBLIC_API_URL=…:5000   server/.env (DATABASE_URL)   →   dev      branch
staging     preview build → staging URL  Fly secret (DATABASE_URL)    →   staging  branch
production  store build  → prod URL      Fly secret (DATABASE_URL)    →   production branch
```

One code base, one set of file paths — the only thing that changes between
environments is the environment variables (which URL, which database branch).

---

## 8. The one sentence to remember

> A tap runs a screen → an `api/<feature>.ts` call → `api/client.ts` (adds the
> token) → a `*.routes.ts` endpoint → `shared/middleware/auth.ts` → a
> `*.controller.ts` → a `*.service.ts` → a `*.repository.ts` → `shared/db/`
> → **Neon PostgreSQL**, and the answer walks back up the same files.
