# TeamUp API

TeamUp is a project-matching app for students: people post projects, apply to
or invite each other, and run the project with milestones and tasks. It was
built as a SAIT capstone by a team of five. This repository is the team's
backend; it was later hardened by Parsa Jafari (migrations, tests, CI,
caching, deployment, monitoring).

- Live site: https://teamup.parsaj.dev
- API https://teamup-api.vercel.app, docs at /docs

## Architecture

```mermaid
flowchart LR
  B[Browser] --> S[SPA on GitHub Pages]
  S -->|HTTPS + Cognito ID token| A[API on Vercel Functions<br/>NestJS]
  A --> N[(Neon Postgres)]
  A -->|fetch signing keys| C[Cognito JWKS]
  A -.->|optional cache + rate limit counters| R[(Redis)]
  A -->|recommendations| L[Groq / Gemini]
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Features by module

| Module | What it does |
| --- | --- |
| auth / users | Verifies Cognito ID tokens (RS256, JWKS); creates the user and an empty profile on the first request; reconciles a recreated Cognito account by verified email |
| profiles, skills, interests | Own profile, skills and interests (shared by name), signup completion |
| work-experiences, portfolio-projects | CRUD on your own profile items |
| projects | Create/list/filter/update/delete projects; members and roles (Owner, Member, Mentor) |
| applications | Apply, invite, accept, decline; membership is created on accept |
| milestones, tasks | Per-project milestones (one active at a time) and tasks with assignees who must be project members |
| bookmarks | Save projects |
| recommendations | LLM-ranked project suggestions for the signed-in user, cached |
| health | `/health` (liveness), `/health/ready` (database, and Redis when configured) |

OpenAPI docs are served at `/docs`.

## Local setup

Requirements: Docker, and a Cognito user pool and app client (the API only
verifies tokens; it does not create users in Cognito).

```bash
cp .env.example .env            # fill in the Cognito values at least
export COGNITO_USER_POOL_ID=... COGNITO_CLIENT_ID=...
docker compose up --build       # postgres 17, redis 7, migrations, API on :3000
curl localhost:3000/health/ready
```

Without Docker: Node 24, `corepack enable`, `yarn install`, point the `DB_*`
variables at a Postgres, then `yarn db:baseline && yarn migration:run && yarn start:dev`.

Other scripts: `yarn migration:generate src/migrations/Name`, `yarn migration:revert`,
`yarn seed` (demo data; needs `DEMO_USER_EMAIL` to be a user that has signed in once).

## Configuration

Validated at boot (`src/config/environment.ts`); the process refuses to start on a bad value.

| Variable | Required | Notes |
| --- | --- | --- |
| `DB_HOST` `DB_PORT` `DB_USERNAME` `DB_PASSWORD` `DB_DATABASE` | yes | `DB_SSL=true` for Neon |
| `AWS_REGION` `COGNITO_USER_POOL_ID` `COGNITO_CLIENT_ID` | yes | Issuer and JWKS URL are derived from these |
| `COGNITO_ISSUER` `COGNITO_JWKS_URI` | no | Overrides (the tests point JWKS at a local server) |
| `CORS_ORIGIN` | yes | Comma or space separated origins |
| `NODE_ENV` `PORT` | no | `production` and 3000 by default |
| `LLM_PROVIDER` | no | `groq` (default) or `gemini` |
| `LLM_MODEL` | no | Comma separated models for the primary provider, tried in order |
| `GROQ_API_KEY` `GEMINI_API_KEY` | no | Without any key, recommendations return an empty list |
| `REDIS_URL` | no | `redis://` or `rediss://` (Upstash). Without it: in-memory cache, per-process rate limits |
| `RECOMMENDATIONS_CACHE_TTL_SECONDS` | no | Default 21600 (6 h) |
| `THROTTLE_LIMIT` `THROTTLE_TTL_MS` | no | Global rate limit per IP, default 120 per 60 s (recommendations: 10 per 60 s) |
| `COMMIT_SHA` | no | Returned by `/health` |
| `DEMO_USER_EMAIL` | seed only | |

## Testing

```bash
yarn test            # unit
yarn test:cov        # unit + coverage
yarn test:e2e        # needs Postgres (database teamup_test) and Redis (DB index 1) on localhost
yarn test:e2e:cov
```

- Unit: 12 suites, 189 tests (services with real logic, config validation, error filter, cache stores with the Redis client mocked, recommendations parsing and fallback with HTTP mocked).
- End to end: 9 suites, 103 tests with Supertest against real Postgres and real Redis. The real auth guard runs: the test generates an RSA key pair, serves a local JWKS and signs ID tokens. Migrations run in global setup; tables are truncated per suite.
- Coverage (statements): unit tests alone 52%; the e2e suite alone 82%. These were measured separately and are not merged, so the combined figure is higher than either but not measured.
- Connection settings: `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USERNAME`, `TEST_DB_PASSWORD`, `TEST_DB_DATABASE`, `TEST_REDIS_URL`.

## CI/CD

- `ci.yml` on pull requests and `main`: lint, typecheck and build, unit tests with a coverage summary, e2e with Postgres and Redis service containers, Docker build and Trivy scan (fails on fixable CRITICAL findings). On `main` it also pushes `ghcr.io/parsaj-dev/teamup-api` and deploys.
- Deploy: runs migrations against the production database, then `vercel pull/build/deploy --prod`, then checks `/health/ready`. It is skipped, not failed, when `VERCEL_TOKEN` is missing or rejected.
- `codeql.yml`, `.github/dependabot.yml` (npm and Actions, weekly, grouped).
- `uptime.yml` every 15 minutes checks the API and the site; opens or updates a GitHub issue labelled `incident` on failure and closes it on recovery. It also re-enables the scheduled workflows through the API.
- `daily-seed-reset.yml` resets the demo data daily (baseline, migrate, seed).

Deployment constraint: Vercel does not resolve tsconfig path aliases at runtime,
so everything under `src/` must use relative imports. ESLint enforces this
(`no-restricted-imports`). The entry file `src/main.ts` must itself import
`NestFactory` from `@nestjs/core` for Vercel to detect it. `vercel.json` pins the
region to `pdx1`, next to the Neon database in us-west-2.

## Security notes

- Only Cognito ID tokens for the configured app client are accepted (RS256, issuer, audience, expiry, `token_use=id`). Everything else is 401.
- Helmet, an explicit CORS allow list, a global rate limit, a tighter one on recommendations, JSON body size limit.
- Request validation with `whitelist`: unknown properties are dropped, so a body cannot set `ownerId` or `id`.
- Every resource is checked against the caller: owner-only project changes, member-or-owner for milestones and tasks, URL parents must match the child (no reaching another project's milestone through your own project id), profile items only through `/profiles/me/...`.
- Public responses (projects, users) no longer include email addresses or Cognito subs.
- Errors share one shape and carry a request id; unexpected errors never return internals.
- Schema changes only through reviewed migrations; `synchronize` is off.
- Secrets live in GitHub and Vercel secrets. The test suite never reads `.env`.

## Known limitations

- Accepting an application writes the membership and the application status in two steps without a transaction; a failure between them leaves a membership with a still-pending application.
- `GET /projects` and `GET /projects/:id` are public, as the demo site needs them to be.
- Rate limits are per client IP; without Redis they are per function instance, so on Vercel they are approximate.
- The recommendation cache is invalidated on profile, skill and interest changes and by input hash; work experience and portfolio changes do not affect the prompt and do not invalidate it.
- The skill and tag filters are substring matches on a comma-joined column, not an indexed array.
- The root cause of the 2026 outage could not be established (see the postmortem).
- The keepalive step is designed to stop GitHub's 60-day inactivity rule from disabling the schedules; I have not been able to observe a 60-day period to confirm it works.
- Test coverage of the seed script, `baseline.ts` and the migration files is by manual proof only (see docs/RUNBOOK.md), not automated.
