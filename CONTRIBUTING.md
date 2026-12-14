# Contributing

Workflow for the School ERP monorepo (Expo app + Fastify backend).

## Branch model

| Branch | Role | Protection |
|--------|------|-----------|
| `main` | Production. Every merge deploys the backend to `kivquo-test-backend`. | PR + status checks required |
| `staging` | Integration / pre-prod. Every merge deploys to `kivquo-backend-staging`. | PR + status checks required |
| `feat/*`, `fix/*`, `chore/*` | Short-lived feature branches off `staging`. | none |

Promotion path: **feature → PR → `staging` → PR → `main`**.

Direct pushes to `main` and `staging` are blocked. Land every change through a
pull request; status checks must pass and conversations must be resolved before
merge. Force pushes and branch deletion are disabled on both.

## Environments

| Where | Backend | Database (Neon) | App build | API URL baked into app |
|-------|---------|-----------------|-----------|------------------------|
| Local | `npm run dev` (localhost:5000) | Neon `dev` branch (`server/.env`) | Expo dev client | `http://<your-lan-ip>:5000/api/v1` (eas `development`) |
| `staging` | `kivquo-backend-staging` (region `sin`, scales to zero) | Neon `staging` branch | EAS `preview` (APK, internal) | `https://kivquo-backend-staging.fly.dev/api/v1` |
| `main` | `kivquo-test-backend` (region `sin`, always on) | Neon `production` branch | EAS `production` (AAB) | `https://kivquo-test-backend.fly.dev/api/v1` |

The API URL is **baked at build time**. Over-the-air updates do not change it —
rebuild to repoint an app at a different backend.

## Day-to-day

```bash
git switch staging && git pull
git switch -c feat/my-change
# ...edit...
# run the local checks below, then:
git add -A && git commit -m "feat: ..."
git push -u origin feat/my-change
```

Open a PR from `feat/my-change` **into `staging`**. Once green and reviewed,
merge. When staging looks good, open a PR from `staging` **into `main`** and
merge to ship to production.

## Local checks (run before pushing)

```bash
# App (repo root)
npm ci
npx tsc --noEmit
npm run lint

# Backend
cd server
npm ci
npm run build
npm test
```

## Continuous integration

`.github/workflows/backend.yml` — **Backend CI/CD**

- Triggers on changes under `server/**` (and on PRs touching `server/**`).
- Job **Build & test**: `npm ci` → `npm run build` → `npm test`.
- On push to `staging`: deploys `kivquo-backend-staging`.
- On push to `main`: deploys `kivquo-test-backend` (GitHub environment `production`).
- Requires repo secret `FLY_API_TOKEN` (org-scoped).

`.github/workflows/app.yml` — **App CI**

- Triggers on pushes to `main`/`staging` and on every PR.
- Job **Lint & typecheck**: `npm ci` → `npx tsc --noEmit` → `npm run lint`.

Required status checks on protected branches: `Build & test` and
`Lint & typecheck`.

## Deploys

Deploys are automatic (see CI above). To deploy manually:

```bash
cd server
flyctl deploy --remote-only                                  # production
flyctl deploy --config fly.staging.toml --remote-only        # staging
```

Both configs run `release_command = "npm run db:push"` before release; it is
safe on every deploy (exits 0 when the schema is already complete). On
PostgreSQL 18 `db:push` does not apply schema changes, so new tables ship as
idempotent SQL files in `server/drizzle/` with an apply script in
`server/scripts/` (for example `npx tsx scripts/apply-fee-ledger.ts`). Run it
against each database (staging, production) before deploying code that needs it.

## Configuration and secrets

Never commit secrets. `server/.env` and root `.env` are gitignored.

Fly secrets (per app):

```bash
flyctl secrets set KEY=VALUE --app kivquo-test-backend     # or kivquo-backend-staging
```

Backend scheduler cadence (set these above the 5-minute Neon idle window so the
`production` compute can scale to zero; see `server/.env.example`):

```bash
flyctl secrets set \
  DB_KEEPALIVE_INTERVAL_MS=0 \
  ANNOUNCEMENT_SWEEP_INTERVAL_MS=900000 \
  PAYMENT_SWEEP_INTERVAL_MS=900000 \
  PAYROLL_SWEEP_INTERVAL_MS=1800000 \
  NOTIFICATION_QUEUE_INTERVAL_MS=900000 \
  NOTIFICATION_CAMPAIGN_SWEEP_INTERVAL_MS=900000 \
  --app kivquo-test-backend
```

## App builds (EAS)

```bash
npx eas build --profile preview     --platform android   # -> staging backend
npx eas build --profile production  --platform android   # -> production backend
```

Add `--platform ios` or use `all` as needed. `eas.json` holds each profile's
`EXPO_PUBLIC_API_URL`.
</content>
