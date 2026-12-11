# TeamUp: live, working, portfolio-ready (plan, 2026-12-10)

## Where it stands today
- `teamup.parsaj.dev` (GitHub Pages) loads, but every API call fails: `api.teamup.parsaj.dev`
  is an nginx on a GCP e2-micro whose Node process died (502). Nobody was alerted.
- Neon Postgres and the Cognito pool are both alive (seed job re-run 2026-12-10: green).
- The daily seed job was silently disabled by GitHub after 60 days without commits (last run 2026-07-31).
- Backend: no tests, no CI, schema managed by `synchronize`, boilerplate README, raw CORS string.
- Frontend: 1.17 MB main bundle, no tests, no CI gate, "Failed to fetch" shown raw to users.

## Decisions
1. **API host: Vercel Functions (Hobby, no card)** instead of the VM. A VM process that dies
   quietly is exactly what broke the demo; a function has no process to babysit and no 50 s
   cold start like Render free. The Docker image stays as the local/dev/CI artifact.
2. **Keep** Neon (free, no card), Cognito (always-free tier, existing account), GitHub Pages.
3. **Schema by migrations**, not `synchronize`; existing database is baselined, not dropped.
4. **Redis cache** in front of the LLM recommendations (free-tier LLM quota is the scarce
   resource); in-memory fallback when no `REDIS_URL`, so prod works with or without Upstash.
5. **Monitoring that would have caught this outage**: scheduled probe of API + site that
   opens a GitHub issue (email) on failure and closes it on recovery, plus a keepalive so
   GitHub never disables the schedules again.

## Work, in order
Backend (this repo)
- [ ] Hardening: env validation, helmet, rate limits, CORS list, error shape, request IDs, JSON logs, `/health` + `/health/ready`, Swagger at `/docs`
- [ ] TypeORM migrations + baseline script; seed no longer relies on `synchronize`
- [ ] Jest unit tests + Supertest e2e against real Postgres (auth, ownership/IDOR, application flow, recommendations parsing/fallback)
- [ ] Redis cache-aside for recommendations (+ invalidation), tested against real Redis
- [ ] Docker: non-root multi-stage image, compose for API + Postgres + Redis
- [ ] CI: lint, typecheck, unit, e2e (service containers), image build + Trivy, CodeQL; deploy to Vercel on main
- [ ] Uptime probe + schedule keepalive workflows
- [ ] README (honest), architecture doc, runbook, postmortem of the outage

Frontend (`TeamUp-Frontend`)
- [ ] API client: timeout, retry, readable error states; error boundary; 404 page
- [ ] Route code-splitting and bundle diet, with before/after numbers
- [ ] UI pass at 390 px and 1440 px on every page; remove placeholder/dead content
- [ ] Vitest + Testing Library, Playwright smoke + axe checks, CI gate before the Pages deploy
- [ ] README (honest)

Ship
- [ ] Deploy API, point the frontend at it, verify the full demo flow on phone and laptop sizes
- [ ] Before/after screenshots, numbers for the parsaj.dev case study

## Skill gaps this closes (from the 2026-12-01 gap report)
Jest (thin) · Redis/caching (gap) · Docker beyond "has a Dockerfile" (thin) · Security practices /
OWASP (thin) · Observability basics + on-call/incident write-up (thin) · Web performance with
numbers (gap) · Accessibility checks (thin) · Serverless (thin). Kubernetes, Terraform and Azure
were closed in Natural Queries and are not repeated here.

## Needs Parsa
- One Vercel sign-in (free, GitHub login, no card). Optional: a free Upstash Redis URL.
- DNS is not touched here. If `api.teamup.parsaj.dev` should front the new API, it becomes
  `CNAME api.teamup -> cname.vercel-dns.com` (replacing `A 35.212.166.11`); until then the
  frontend calls the `*.vercel.app` URL directly.
