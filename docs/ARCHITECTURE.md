# Architecture

## Components

NestJS 11 on Node 24, TypeORM against Postgres (Neon in production). The SPA
(GitHub Pages) calls the API with a Cognito ID token. On Vercel the whole app is
one function; locally it is a normal server (`src/main.ts`). Redis is optional.

## Data model

```mermaid
erDiagram
  users ||--|| user_profiles : has
  user_profiles }o--o{ skills : user_profile_skills
  user_profiles }o--o{ interests : user_profile_interests
  user_profiles ||--o{ work_experiences : has
  user_profiles ||--o{ portfolio_projects : has
  users ||--o{ projects : owns
  projects ||--o{ project_memberships : has
  users ||--o{ project_memberships : joins
  projects ||--o{ milestones : has
  milestones ||--o{ tasks : has
  users ||--o{ tasks : assigned
  users ||--o{ applications : submits
  projects ||--o{ applications : receives
  users ||--o{ user_project_bookmarks : saves
  projects ||--o{ user_project_bookmarks : saved
```

- `applications` has a unique index on (applicant, project): one application or invitation per user per project. Status is Pending, Accepted, Declined or Invited.
- `project_memberships.role` is Owner, Member or Mentor. The creator gets an Owner membership; no other path creates one.
- Deleting a project cascades to memberships, milestones, tasks, applications and bookmarks.
- The schema is defined by migrations in `src/migrations`. The initial migration was generated from the entities against an empty database and creates the `uuid-ossp` extension first.

## Request lifecycle

1. Request id middleware (reuses a sane incoming `x-request-id`, else generates one).
2. Helmet, CORS (allow list; `x-request-id` and `x-cache` exposed).
3. Throttler guard (Redis counters when configured), then the database guard, which connects lazily so health and the root route work without a database.
4. `JwtAuthGuard` on protected routes (see below).
5. `ValidationPipe` (whitelist, transform), controller, service.
6. `HttpExceptionFilter` formats errors as `{ statusCode, message, error, requestId }`. Unexpected errors become a generic 500 and are logged with their stack.

Logs are JSON lines (pino) with the request id; silent under test.

## Auth flow

Cognito signs ID tokens with RS256. `JwtStrategy` fetches the pool's JWKS (cached, rate limited, 2 s timeout) and checks signature, issuer, audience (the app client id), expiry and `token_use=id`. Then `validate()`:

1. Look up the user by `sub`. Found: done, no writes.
2. Not found: the token must carry an email. `createOrUpdateFromCognito` creates the user and an empty profile.
3. If the user was deleted and recreated in Cognito, the `sub` changes. When the token's email is verified and a row with that email exists, the row adopts the new `sub`. An unverified email never reconciles, so it cannot be used to take over an account (the unique email constraint turns that attempt into a 409).

## Recommendation flow

```mermaid
flowchart TD
  R[GET /recommendations/projects] --> P[Load profile + up to 50 candidate projects<br/>excluding own and joined]
  P --> H[Build prompt, hash it]
  H --> K{cache entry rec:userId<br/>with same hash?}
  K -- yes --> F[x-cache: HIT]
  K -- no --> M[Try models in order]
  M --> G1[groq: llama-3.3-70b] --> G2[groq: qwen3-32b] --> G3[groq: gpt-oss-20b] --> E[gemini-2.5-flash<br/>only if a Gemini key is set]
  M --> V[Validate: JSON shape, candidate ids only,<br/>no duplicates, max 5]
  V --> S[Store with TTL] --> X[x-cache: MISS]
  F --> D[Load full projects from the database]
  X --> D
  D --> O[Response: project + up to 2 reasons]
```

- The provider chain starts with `LLM_PROVIDER` (and `LLM_MODEL` overrides its model list). The other provider's default models are appended when its key is configured. Each attempt has an 8 s timeout. Any failure (HTTP error, timeout, empty content, invalid JSON, wrong shape) moves to the next entry.
- If every entry fails the response is 200 with an empty list. Failures are never cached.
- The cache stores the LLM's validated output, not project data, so project details in the response are always current.
- Cache key `rec:<userId>`; the entry holds the SHA-256 of the prompt, so a change in profile or candidate set is a miss. Profile, skill and interest updates also delete the key.
- Redis commands time out after 1.5 s and never queue offline. If Redis is down the request goes to the LLM and a warning is logged. With no `REDIS_URL` an in-memory LRU (500 entries) is used.

## Decisions

1. API on Vercel Functions (Hobby): a function has no process to leave dead, which is what broke the VM setup, and it avoids free-tier cold starts of tens of seconds. The Docker image is the local, CI and portable artifact.
2. Keep Neon, Cognito and GitHub Pages: free, and already in place.
3. Schema by migrations. The existing database is adopted with `db:baseline`, never dropped.
4. Redis cache in front of the LLM because the free-tier LLM quota is the scarce resource; in-memory fallback so production works with or without Upstash.
5. Monitoring that would have caught the outage: a scheduled probe that opens an issue, plus a step that re-enables the schedules.

## Migrations

`yarn migration:generate src/migrations/<Name>` compares the entities with the database in `DB_*` and writes a migration. Review it, run `yarn migration:run`. `yarn db:baseline` marks the initial migration as applied on a database that already has the tables but no migrations row, and warns if the existing schema differs from the entities. Neither command drops data.
