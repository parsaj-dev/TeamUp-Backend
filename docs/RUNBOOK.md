# Runbook

## Is it down?

1. `curl -i $API_URL/health` is liveness: 200 means the function runs.
2. `curl -i $API_URL/health/ready` checks the database. 503 means the database is unreachable. `"status":"degraded","redis":"down"` is 200: the API works without Redis.
3. The uptime workflow does this every 15 minutes. A failing check opens (or comments on) a GitHub issue labelled `incident`, which emails the repository owner; a later passing check closes it.
4. The browser symptom is "Failed to fetch" on the site. Check the API URL first, CORS second.

## Logs

- Vercel: project, Logs (runtime logs), or `npx vercel logs <deployment-url>`.
- Every line is JSON with `req.id`. Error responses return the same id as `requestId` and the `x-request-id` header, so a user report can be matched to a log line.
- Neon: the Neon console shows connection and query activity.

## Redeploy

- Normal path: merge to `main`; CI runs, migrates the production database, deploys to Vercel and checks `/health/ready`.
- Manual: Actions, `CI`, re-run the failed deploy job. Or locally: `npx vercel pull --environment=production && npx vercel build --prod && npx vercel deploy --prebuilt --prod`.
- If the deploy job is skipped, `VERCEL_TOKEN` is missing or was rejected. Create a new token and update the secret.

## Roll back

- Vercel: Deployments, pick the last good deployment, Promote to Production (Instant Rollback). No rebuild.
- Migrations are forward only in CI. If a migration is the cause: roll back the deployment first, then `yarn migration:revert` (one step) against the production database, then fix forward. Check the migration's `down()` before running it.

## Rotate secrets

| Secret | Where | Steps |
| --- | --- | --- |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Vercel env, GitHub secrets | create new key, update Vercel env, redeploy, revoke the old key |
| Database password | Neon, Vercel env, GitHub secrets (`DB_PASSWORD`) | reset in Neon, update both places, redeploy. The seed and deploy workflows read the GitHub copy |
| `REDIS_URL` | Vercel env | update and redeploy; the cache is disposable |
| `VERCEL_TOKEN` | GitHub secrets | new token, update secret |
| Cognito client id | Vercel env, frontend | changing it invalidates every session |

## Reseed the demo data

- Actions, `Daily seed reset`, Run workflow. It runs `db:baseline`, `migration:run`, then `seed`, which deletes projects, applications, bookmarks and profile items and recreates the demo network.
- The demo user (`DEMO_USER_EMAIL`) must exist: sign in once on the site first. The seed fails loudly if it does not.
- The schedule is also re-enabled by the uptime workflow; if the seed stopped running, check that workflow is enabled.

## Migrations

- Create: change the entity, run `yarn migration:generate src/migrations/Name` against a scratch database that has all earlier migrations applied, review the SQL, commit.
- Apply: `yarn migration:run` (CI does it before each deploy).
- Adopt a database built by the old `synchronize` setup: `yarn db:baseline` then `yarn migration:run`. Baseline only inserts a row into `migrations` when the tables exist and the row does not.
- Verified by hand against local Postgres: empty database, migrate, seed; and a database built from the initial migration SQL without the migrations row, baseline (records it, keeps data), baseline again (no-op), migrate (nothing pending).
