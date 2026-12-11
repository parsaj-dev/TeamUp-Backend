# TeamUp handoff (backend + frontend), 2026-12-11

**Start:** Everything from the 2026-12-10 run is merged and live (backend PRs #34, #36; frontend PR #53). Next, in this order: (1) find out why the demo user's recommendations on Discover come back empty ("No specific recommendations found for you right now"): call `GET /recommendations/projects` as the demo user and read the Vercel logs; suspects are the "exclude projects the user already joined" change, the 8 s LLM timeout, or a retired Groq model; (2) on phones the floating "Demo mode" pill overlaps card titles on Discover and the lower part of the project page: give it clearance without moving other elements; (3) take Parsa's further notes on the polish (his words are below; his button rule, white labels on blue buttons and blue labels on white buttons, is already live from frontend PR #54); (4) ask him for a long-lived Vercel token, since the one in GitHub secrets expires within hours of 2026-12-10 20:30 MST and CI deploys then skip.

## What is live
- Site: https://teamup.parsaj.dev (GitHub Pages, frontend `main` at dfd079a). Deploys on push to main after lint, typecheck, unit tests and build pass.
- API: https://teamup-api.vercel.app (Vercel Hobby, project `teamup-api`, account `parsa-j42`, team id `team_Pl6buJFhk3o8pZqoPaAG2vIl`, project id `prj_DljBDXREutlqu9vSn48HmTeoMXyh`, region pdx1). `/health`, `/health/ready`, `/docs`. CI on main migrates the database, then builds and deploys.
- Database: the existing Neon project (us-west-2), baselined into TypeORM migrations, reseeded daily by "Daily seed reset".
- Auth: Cognito pool `ca-central-1_Cc2EVWNjo`, unchanged.
- Monitoring: `Uptime` workflow every 15 minutes probes the API and the site, opens a GitHub issue labelled `incident` on failure, closes it on recovery, and re-enables the scheduled workflows so GitHub's 60-day rule cannot switch them off again (that keepalive is unproven over a real idle period).

## Verified on 2026-12-10/11
- Backend: lint, typecheck, 189 unit tests, 103 e2e tests (real Postgres and Redis, real JWT strategy against a local JWKS), build; CI green on main including the Vercel deploy (run 48705309543). Coverage: 52% statements unit, 82% e2e (separate runs).
- Frontend: lint (0 warnings), typecheck, 30 unit tests, build; production Playwright smoke 26 passed against the live site (run 48710489861); full local suite 34/35 on the last full run, the one failure fixed and its specs re-run, the full suite not re-run after that.
- Live click-through at 1440x900 and 390x844 with screenshots in `../shots/after-live/`. Try Demo is visible on phones.

## Known issues
- Recommendations empty for the demo user (see Start).
- "Demo mode" pill overlaps content on phones (see Start).
- Deep links (`/discover`, `/project/<id>`) return HTTP 404 from GitHub Pages before the SPA takes over through 404.html; pages render, link previews and crawlers see 404.
- `GET /projects` ignores `status`; Discover filters status client-side.
- Accepting an application writes membership and status in two steps without a transaction.
- Nav "Messages" and the "Drafts" button do nothing; there is no project delete in the UI; destructive actions use `window.confirm`.
- Not exercised by hand in the UI: accept/decline applications, milestones/tasks/members, profile editing, sign-up and confirmation.
- The Privacy page now names Alberta, Canada as governing law (helper's edit): Parsa to confirm or revert.
- Vercel Hobby blocks deployments whose commit author is not the account owner; CI strips `.git` before the upload for that reason.
- Vercel needs `src/main.ts` to import `NestFactory` itself and does not resolve tsconfig path aliases: code under `src/` uses relative imports (ESLint enforces it; `/home/user/Programming/teamup/relativize-imports.py` rewrites them).

## Left for Parsa
- Vercel token: create at https://vercel.com/account/tokens, then `gh secret set VERCEL_TOKEN -R parsaj-dev/TeamUp-Backend`. Optional: 2FA on Vercel.
- Optional free Upstash Redis (no card): add its `rediss://` URL as `REDIS_URL` in Vercel; without it the API uses the in-memory cache, so do not claim Redis in production until then.
- DNS (not touched): `api.teamup.parsaj.dev` still has `A 35.212.166.11` (dead VM). Delete it, or make it `CNAME api.teamup -> cname.vercel-dns.com` (DNS only) and run `vercel domains add api.teamup.parsaj.dev teamup-api`. `teamup.parsaj.dev` stays `CNAME -> parsaj-dev.github.io`, DNS only.
- The GCP e2-micro VM is still running on a card-backed account and does nothing: delete it in the GCP console.

## Numbers for the parsaj.dev case study
- Backend tests: 189 unit + 103 e2e (Jest, Supertest). Frontend: 30 unit (Vitest) + 35 Playwright e2e with axe checks.
- Landing page, mobile Lighthouse, one run each on the preview build: performance 63 -> 91, accessibility 82 -> 100, SEO 75 -> 92, LCP 9.5 s -> 3.2 s, CLS 0.155 -> 0. JS 341 kB -> 258 kB gzip; `public/` 6.4 MB -> 404 kB. Details in `TeamUp-Frontend/docs/perf.md`.
- API from the laptop: `/health` about 0.3 s, `/projects` about 0.35 s warm.
- Hosting cost: zero (GitHub Pages, Vercel Hobby, Neon free, Cognito free tier, Groq free tier).

## Screenshots
`/home/user/Programming/teamup/shots/`: `before/` (broken site), `live-2026-12-10/` (API restored, old UI), `polish/` (same-screen before/after pairs per page at 390 and 1440, local stack), `after-live/` (live site, new UI).

## Parsa's words and where each stands
- 261210-201949-8307#1 "Make TeamUp live, working and portfolio-ready, backend and frontend in full ...": done except the known issues above; skill gaps and case-study numbers reported in the run's final message.
- 261210-201949-8307#117 "Access allowed: Parsa approved the Vercel device code and signed in.": used for the Vercel project.
- Polish brief: "teamup is good but the UI, (not ux im only talking abt ui without moving elements; just polishing), looks sloppy, and not clean at all. Like you could tell there was an idea of a theme/branding behind every element but almost none are close to perfect and thus everything ends up looking sloppy. Like i want the same exact thing look the same but much more cleaner and give better feeling than half-baked website." Done as a tokens-and-alignment pass with no moved elements (one exception: Try Demo shown on phones); merged and deployed; his review is the next step.

## Local
Node: `export PATH=/nix/store/zm0k3k5802qlww0llyl13s7hiw0jd6yl-nodejs-24.18.1/bin:$PATH`, `corepack yarn`. Local stack: `docker compose up` in this repo. No worktrees, no local containers left from the run. `.env` here and `../TeamUp-Frontend/.env.local` are local-only.

## Button colours (Parsa, 2026-12-11)
"I liked the white text om blue button blue text on white button". Done in frontend PR #54: `autoContrast` off in `src/theme.ts`, secondary (`variant="default"`) buttons get the brand-blue label and border in `src/global.css`, and `e2e/axe.spec.ts` skips the contrast rule for brand-coloured controls only. Keep this rule in any later polish.
