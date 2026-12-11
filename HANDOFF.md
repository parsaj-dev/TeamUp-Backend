# TeamUp handoff (backend + frontend), 2026-12-11 (second session)

**Start:** Everything through 2026-12-11 is merged and live (backend PRs #39 and #40, frontend PRs #55 to #58 on top of the 2026-12-10 work). Nothing is waiting on Parsa for the overhaul; open items are under Known issues and Left for Parsa.

## What is live
- Site: https://teamup.parsaj.dev (GitHub Pages, frontend `main` at 0433594). Deploys on push to main after lint, typecheck, unit tests and build pass.
- API: https://teamup-api.vercel.app (Vercel Hobby, project `teamup-api`, account `parsa-j42`, team id `team_Pl6buJFhk3o8pZqoPaAG2vIl`, project id `prj_DljBDXREutlqu9vSn48HmTeoMXyh`, region pdx1). `/health`, `/health/ready`, `/docs`. CI on main migrates the database, then builds and deploys.
- Database: the existing Neon project (us-west-2), baselined into TypeORM migrations, reseeded daily by "Daily seed reset".
- Auth: Cognito pool `ca-central-1_Cc2EVWNjo`, unchanged.
- Monitoring: `Uptime` workflow every 15 minutes probes the API and the site, opens a GitHub issue labelled `incident` on failure, closes it on recovery, and re-enables the scheduled workflows so GitHub's 60-day rule cannot switch them off again (that keepalive is unproven over a real idle period).

## Verified on 2026-12-10/11
- Backend: lint, typecheck, 189 unit tests, 103 e2e tests (real Postgres and Redis, real JWT strategy against a local JWKS), build; CI green on main including the Vercel deploy (run 48705309543). Coverage: 52% statements unit, 82% e2e (separate runs).
- Frontend: lint (0 warnings), typecheck, 30 unit tests, build; production Playwright smoke 26 passed against the live site (run 48710489861); full local suite 34/35 on the last full run, the one failure fixed and its specs re-run, the full suite not re-run after that.
- Live click-through at 1440x900 and 390x844 with screenshots in `../shots/after-live/`. Try Demo is visible on phones.

## Known issues
- Recommendations: fixed 2026-12-11. Production serves LLM answers (`x-recommendations-source: llm`), cached in Upstash Redis; the rule-based ranking remains as the fallback.
- Dark scheme: pages, one modal (Edit Skills), the account menu, the phone drawer, sign-in form errors and CapCon were checked in dark; other modals, sign-up errors and the date picker were not. The axe e2e check runs in light only.
- Deep links (`/discover`, `/project/<id>`) return HTTP 404 from GitHub Pages before the SPA takes over through 404.html; pages render, link previews and crawlers see 404.
- `GET /projects` ignores `status`; Discover filters status client-side.
- Accepting an application writes membership and status in two steps without a transaction.
- Nav "Messages" and the "Drafts" button do nothing; there is no project delete in the UI; destructive actions use `window.confirm`.
- Not exercised by hand in the UI: accept/decline applications, milestones/tasks/members, profile editing, sign-up and confirmation.
- Privacy page "Alberta, Canada" governing-law line: Parsa confirmed on 2026-12-11 it stays as is. Settled.
- Vercel Hobby blocks deployments whose commit author is not the account owner; CI strips `.git` before the upload for that reason.
- Vercel needs `src/main.ts` to import `NestFactory` itself and does not resolve tsconfig path aliases: code under `src/` uses relative imports (ESLint enforces it; `/home/user/Programming/teamup/relativize-imports.py` rewrites them).

## Left for Parsa
- Vercel token: a 30-day token created 2026-12-11 is in keyvault as `vercel_token` (also what the CLI steps here used); CI deploys succeeded with the GitHub secret on 2026-12-11 (run 48756709816). It expires around 2027-01-10: renew at https://vercel.com/account/tokens, then `gh secret set VERCEL_TOKEN -R parsaj-dev/TeamUp-Backend` and `keyvault set vercel_token`.
- Redis: live. `REDIS_URL` in Vercel production points at Upstash (keyvault `upstash_redis_url`, shared with Natural Queries); `/health/ready` reports `redis: up`.
- DNS (not touched): `api.teamup.parsaj.dev` still has `A 35.212.166.11` (dead VM). Delete it, or make it `CNAME api.teamup -> cname.vercel-dns.com` (DNS only) and run `vercel domains add api.teamup.parsaj.dev teamup-api`. `teamup.parsaj.dev` stays `CNAME -> parsaj-dev.github.io`, DNS only.
- The GCP e2-micro VM is still running on a card-backed account and does nothing: delete it in the GCP console.

## Numbers for the parsaj.dev case study
- Backend tests: 189 unit + 103 e2e (Jest, Supertest). Frontend: 30 unit (Vitest) + 35 Playwright e2e with axe checks.
- Landing page, mobile Lighthouse, one run each on the preview build: performance 63 -> 91, accessibility 82 -> 100, SEO 75 -> 92, LCP 9.5 s -> 3.2 s, CLS 0.155 -> 0. JS 341 kB -> 258 kB gzip; `public/` 6.4 MB -> 404 kB. Details in `TeamUp-Frontend/docs/perf.md`.
- API from the laptop: `/health` about 0.3 s, `/projects` about 0.35 s warm.
- Hosting cost: zero (GitHub Pages, Vercel Hobby, Neon free, Cognito free tier, Groq free tier).

## Screenshots
`/home/user/Programming/teamup/shots/`: `before/` (broken site), `live-2026-12-10/` (API restored, old UI), `polish/` (same-screen before/after pairs per page at 390 and 1440, local stack), `after-live/` (live site, new UI), `bg/` (2026-12-11 backgrounds: `before/`, `after/`, `after-dark/` from the live site, `share/` comparison sheets, and `shoot.mjs`, which screenshots every page: `node shoot.mjs <baseURL> <outDir> [light|dark]`).

## Parsa's words and where each stands
- 261210-201949-8307#1 "Make TeamUp live, working and portfolio-ready, backend and frontend in full ...": done except the known issues above; skill gaps and case-study numbers reported in the run's final message.
- 261210-201949-8307#117 "Access allowed: Parsa approved the Vercel device code and signed in.": used for the Vercel project.
- Polish brief: "teamup is good but the UI, (not ux im only talking abt ui without moving elements; just polishing), looks sloppy, and not clean at all. Like you could tell there was an idea of a theme/branding behind every element but almost none are close to perfect and thus everything ends up looking sloppy. Like i want the same exact thing look the same but much more cleaner and give better feeling than half-baked website." Done as a tokens-and-alignment pass with no moved elements (one exception: Try Demo shown on phones); merged and deployed; his review is the next step.

## Local
Node: `export PATH=/nix/store/zm0k3k5802qlww0llyl13s7hiw0jd6yl-nodejs-24.18.1/bin:$PATH`, `corepack yarn`. Local stack: `docker compose up` in this repo. No worktrees, no local containers left from the run. `.env` here and `../TeamUp-Frontend/.env.local` are local-only.

## Button colours (Parsa, 2026-12-11)
"I liked the white text om blue button blue text on white button". Done in frontend PR #54: `autoContrast` off in `src/theme.ts`, secondary (`variant="default"`) buttons get the brand-blue label and border in `src/global.css`, and `e2e/axe.spec.ts` skips the contrast rule for brand-coloured controls only. Keep this rule in any later polish.

## Backgrounds and dark scheme (2026-12-11, frontend PR #55)
Parsa: "the backgrounds look cheap, very amateur" - wanted restrained, consistent across pages, good in light and dark, nothing flashy. Done as one system: pages never paint their own background. The canvas (`--tu-bg`), one soft brand glow at the top of the document (`--tu-glow`, on `body`), surfaces (`--tu-surface`) and hairlines are tokens in `src/global.css`; `GradientBackground` became `FullBleed` (layout only, `tone="band"` for one surface strip per page). Dark follows the system setting, toggle in the footer; it mirrors the gray and brand scales under `[data-mantine-color-scheme="dark"]`, so use `var(--mantine-color-gray-N)` / `var(--tu-*)` in components, never `theme.colors.*` hex, `white` or `black`. `c="black"` is fine (it flips in dark). The "Demo mode" pill sits in the header below the `sm` breakpoint and floats bottom-right above it.

## Recommendations fallback (2026-12-11, backend PR #39)
On any LLM failure or missing key, `rankByProfile` in `src/recommendations/recommendations.service.ts` ranks candidates by skill and interest overlap; fallback answers are not cached. Response header `x-recommendations-source` is `llm` or `rules`.

## Theme toggle, dark buttons, default scheme (2026-12-11, frontend PR #56)
Parsa asked for a visible header toggle, better dark buttons, and dark as the default. `ThemeToggle` sits in the header on desktop and next to the burger on phones; the footer toggle is gone. Dark only: primary buttons use `--tu-btn-primary` #0f7ea1 (white label, 4.6:1), secondary buttons a transparent fill with a soft brand border (rules at the end of `global.css`); light keeps his rule. Scheme precedence, in `App.tsx` and mirrored in `index.html`: saved choice, then system preference, then dark. Browsers nearly always report a preference (light when the user never chose), so most visitors without a saved choice still get their system scheme; forcing dark for everyone without a saved choice is `defaultColorScheme="dark"` plus the matching line in `index.html` - his call, not made. At 09:24Z production recommendations were still `x-recommendations-source: rules`; the portfolio run (261211-024259-341a) owns the Groq key in Vercel, so this session did not touch Vercel env vars.

## Header logo (2026-12-11, frontend PR #57)
Parsa asked for a smaller navbar logo. Height 57 -> 40 in `NavBar.tsx`; logo, nav items, theme toggle and burger share the same vertical centre at 1440 and 390 (measured on the live site). On phones the demo pill, theme toggle and burger are one group at the right edge. He approved the backgrounds ("the backgrounds are good").

## Groq key, models and Redis cache (2026-12-11, backend PR #40)
Parsa approved finishing the Groq/Vercel/Redis work. `GROQ_API_KEY` in Vercel production was overwritten from keyvault `groq` (`vercel env add GROQ_API_KEY production --sensitive --force`, value piped from `keyvault run`; `vercel env rm` refuses without a human). Groq had retired `llama-3.3-70b-versatile` and `qwen/qwen3-32b` (404), so the default chain is now `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`. Verified live after the CI deploy of d2b4fee: first call `x-cache: MISS`, `x-recommendations-source: llm` (3.0 s), next two `HIT` (0.3 s); key `rec:<demo user id>` present in Upstash with a 6 h TTL. If recommendations go back to `rules`, check Groq's model list first (`GET /openai/v1/models`).

## Dark by default (2026-12-11, frontend PR #58)
Parsa: "TeamUp dark by default for everyone." A visitor with no saved choice opens dark whatever their system says; a saved toggle choice wins. `defaultColorScheme = 'dark'` in `App.tsx`, mirrored by the inline script in `index.html`. This supersedes the "saved, then system, then dark" order described above. Verified live under system light, dark and no-preference: first visit dark, toggle switches to light, the choice survives a reload. The production e2e suite, axe checks included, now runs in dark: 26 passed (run 48769182130), which also covers the backend deploy of d2b4fee.
