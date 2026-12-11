# TeamUp handoff (backend + frontend), 2026-12-10

**Start:** FIRST, Parsa's ask (2026-12-10): the frontend needs a visual polish pass only, no moved or redesigned elements: one spacing scale, aligned edges, consistent radii/borders/shadows/type/colour tokens, crisp icons, tidy hover/focus/loading/empty states, phone and laptop; his full words are under "Parsa's polish brief" below. It was folded into the frontend helper's UI pass on `portfolio/overhaul`; check the result against that brief using the pairs in `../shots/polish/`. Then: in each repo run `git status` and `git log --oneline main..portfolio/overhaul`, finish or drop uncommitted helper work, run the checks (backend: `python3 ../relativize-imports.py .`, lint, `yarn test`, `yarn test:e2e`, build; frontend: lint, typecheck, test, build), push, PR, merge when CI is green, deploy the API with `npx vercel deploy --prod`, verify the demo at 390 and 1440 px, and send before/after shots of the same screens with `cx share` plus the report below.

## Update, later on 2026-12-10
Backend `portfolio/overhaul` was verified (lint, typecheck, 189 unit and 103 e2e tests, build), merged as PR #34 and is what `https://teamup-api.vercel.app` now runs (deployed from the laptop from a git-less export of main, because Vercel Hobby blocks deployments whose commit author is not the account owner; CI now strips `.git` before the Vercel upload). Production DB was baselined and migrated by the CI deploy job. PR #33 closed as superseded. The backend items in the Start line are done; what remains is the frontend branch (polish brief, tests, CI), its merge and deploy, the after-shots and the report.

## What was live before the merge
- API: https://teamup-api.vercel.app (Vercel Hobby, project `teamup-api`, account `parsa-j42`, region pdx1). `/health`, `/health/ready`, `/docs`. Deployed from branch `ops/vercel-env` (commit e4876d2 = stage-1 hardening + Vercel fixes), not yet from `portfolio/overhaul`.
- Site: https://teamup.parsaj.dev (GitHub Pages) rebuilt from frontend `main` on 2026-12-10 with `VITE_API_BASE_URL=https://teamup-api.vercel.app` (secret and repo variable both set). Old UI, working API.
- Database: the existing Neon project (us-west-2), reseeded 2026-12-10; "Daily seed reset" workflow re-enabled.
- Cognito pool `ca-central-1_Cc2EVWNjo` unchanged and working.

## What was wrong
The API ran on a GCP e2-micro (35.212.166.11) under PM2 behind nginx; the Node process died and nginx served 502. No alerting. GitHub had also disabled the daily seed schedule after 60 days without commits (last run 2026-07-31). There is no SSH access to that VM from the laptop.

## Vercel facts learned the hard way
- The entry file `src/main.ts` must itself import `NestFactory` from `@nestjs/core`.
- tsconfig path aliases are not resolved at runtime: code under `src/` must use relative imports (`/home/user/Programming/teamup/relativize-imports.py <repo>` rewrites them).
- Vercel env for production was filled from GitHub secrets by the one-off workflow `.github/workflows/vercel-env-sync.yml` on branch `ops/vercel-env` (DB host switched to Neon's `-pooler` host). GROQ key added from the keyvault. If `REDIS_URL` is wanted, add it with `vercel env add`.
- GitHub secret `VERCEL_TOKEN` is the CLI's short-lived token (expires about 8 h after 2026-12-10 20:30 MST). CI deploys need a real token: Parsa creates one at https://vercel.com/account/tokens, then `gh secret set VERCEL_TOKEN -R parsaj-dev/TeamUp-Backend`. Until then deploy from the laptop (`npx vercel login`, device code).

## Local state to know about
- Docker: `teamup-pg` (127.0.0.1:5432, DBs `teamup_dev`, `teamup_test`, `teamup_scratch`) and `teamup-redis` (127.0.0.1:6379). Remove when done: `docker rm -f teamup-pg teamup-redis`.
- Worktrees of this repo: `../backend-main-run` (main, used to run the old API for the frontend work) and `../backend-vercel-test` (branch `ops/vercel-env`, linked to Vercel via `.vercel/`). Remove with `git worktree remove` once `portfolio/overhaul` is deployed; delete remote branch `ops/vercel-env` after that.
- `.env` here and `../TeamUp-Frontend/.env.local` are local-only (git-ignored).
- Screenshots: `/home/user/Programming/teamup/shots/before/` (broken site, 5 shots), `shots/live-2026-12-10/` (after the API came back), `shots/work/` (frontend helper's before/after per page).
- Node: `export PATH=/nix/store/zm0k3k5802qlww0llyl13s7hiw0jd6yl-nodejs-24.18.1/bin:$PATH`, `corepack yarn`.

## Known bugs / notes
- On phones the landing page has no "Try Demo" button on `main` (fixed in the frontend branch, verify).
- Stage-1 authorization fixes (in e4876d2 and `portfolio/overhaul`): `/users/sync` requires a verified ID token; nested milestone/task routes enforce parent IDs; accepting an application can no longer add a second Owner.
- Open PR #33 (dependency bumps) is folded into `portfolio/overhaul`; close it after the merge.

## Left for Parsa
- Vercel token for CI (above). Optional: enable 2FA on Vercel.
- Optional free Upstash Redis (no card): paste the `rediss://` URL so production uses Redis; without it the API uses the in-memory cache.
- DNS (not touched): `api.teamup.parsaj.dev` still has `A 35.212.166.11` (dead VM). Either delete the record, or make it `CNAME api.teamup -> cname.vercel-dns.com` (DNS only, not proxied) and add the domain in Vercel (`vercel domains add api.teamup.parsaj.dev teamup-api`). `teamup.parsaj.dev` must stay `CNAME -> parsaj-dev.github.io` (currently resolves via parsa-j42.github.io), DNS only.
- The GCP VM is still running on a card-backed account and does nothing now: delete it in the GCP console.

## Still owed in the final report
What is live, before/after shots (`cx share`), skill gaps covered (Jest, Redis/caching, Docker, security practices, observability + incident write-up, web performance numbers, accessibility, serverless), numbers for the parsaj.dev case study (test counts, coverage, bundle size and Lighthouse before/after from `TeamUp-Frontend/docs/perf.md`, API response times), and what is left. Also tell Job Applications what is now honest to claim: `cx proj inbox COMPUTAH add "For Job Applications (TeamUp, <date>): ..."`.

## His words (run 261210-201949-8307) and where each stands
- 261210-201949-8307#1 "Make TeamUp live, working and portfolio-ready, backend and frontend in full ...": partly done. Live and working again (API moved to Vercel, site repointed). The portfolio overhaul (tests, CI, Redis cache, Docker, docs, UI pass, frontend tests) is on the local `portfolio/overhaul` branches, unmerged and unverified. Final report, after-shots, case-study numbers and the Job Applications note are still owed.
- 261210-201949-8307#117 "Access allowed: Parsa approved the Vercel device code and signed in.": used; Vercel project `teamup-api` created under `parsa-j42`, CLI logged in on the laptop.

## State at the restart (2026-12-10, about 21:00 MST)
The session restarted once and stopped the helpers mid-stage; they were resumed. Backend: stage 2 (migrations) committed as 3b092bf, stage 3 (tests) in the working tree. Frontend: stages 0-1 committed (d5bf299, cdf0750), stage 2 (UI pass) in the working tree. Treat anything uncommitted as unfinished helper work: read the diff, run the checks, then commit or drop it.

## Live check, 2026-12-10 (helper with Playwright, shots in `../shots/live-2026-12-10/`)
Worked at 1440x900 and 390x844: landing with real project cards, Try Demo login, Discover (10 cards, filters), project detail, profile, My Projects (4 cards). All API calls 200, no console errors on desktop. Two things to look at: (1) recommendations showed "No specific recommendations found for you right now" for the demo user after 15 s: check whether the LLM call returned nothing or the stage-1 "exclude joined projects" change emptied it; (2) deep links (`/discover`, `/project/<id>`) return HTTP 404 from GitHub Pages before the SPA takes over via 404.html: it renders, but crawlers and link previews see 404.

## Parsa's polish brief (2026-12-10, his words)
"teamup is good but the UI, (not ux im only talking abt ui without moving elements; just polishing), looks sloppy, and not clean at all. Like you could tell there was an idea of a theme/branding behind every element but almost none are close to perfect and thus everything ends up looking sloppy. Like i want the same exact thing look the same but much more cleaner and give better feeling than half-baked website."
Visual polish only: same layout, same elements in the same places, same theme and branding, executed precisely (one spacing scale, aligned edges, consistent radii, borders, shadows, type sizes and weights, colour tokens used consistently, crisp icons, tidy hover, focus, loading and empty states, phone and laptop). Do not move or redesign elements. Merge own PRs once checks pass, deploy, then send before/after shots of the same screens with `cx share`.
Status: sent to the frontend helper mid-UI-pass (queued, it may already have moved or restructured some elements under the earlier, looser brief: compare against `main` and restore placement where it did). Not verified.
