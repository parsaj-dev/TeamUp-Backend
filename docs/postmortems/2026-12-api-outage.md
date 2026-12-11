# Postmortem: API outage, 2026

Status: resolved. Blameless: the aim is to describe what the system allowed, not who was involved.

## Summary

The TeamUp API stopped answering. Every request through nginx returned 502, and
the live demo showed "Failed to fetch". Nothing alerted. The daily seed GitHub
Action had also stopped. The owner noticed on 2026-12-10 by opening the site.

## Impact

- The demo site could not load any data. The user-facing effect was a raw "Failed to fetch" error.
- Duration is not known. The Node process stopped at an unknown time between 2026-08-12 (the last frontend deploy, when the demo was last known to work) and 2026-12-10. The upper bound is therefore about four months.
- The demo data was not reset after 2026-07-31 (see below).

## Timeline (only what is known)

- 2026-07-31: last run of the daily seed workflow. After this GitHub disabled the schedule through its 60-day inactivity rule, without a notification that anyone saw.
- 2026-08-12: last frontend deploy.
- Unknown time after that: the API process on the VM exits.
- 2026-12-10: the owner finds the site failing; nginx answers 502; the seed job is re-run by hand and succeeds, which also shows the database and Cognito were fine.

## How it was set up

The API ran on one GCP e2-micro VM under PM2 behind nginx. nginx stayed up and
returned 502 because its upstream (the Node process) was gone.

## Root cause

Unknown. The process exit could not be investigated because the VM could not be
inspected, so there is no evidence for out-of-memory, a crash, a PM2 failure or a VM
restart. I am not guessing. What can be said is why it went unnoticed and lasted
this long:

1. Single point of failure: one small VM with one process.
2. No monitoring or alerting on the API or the site.
3. The only scheduled job (the seed) was silently disabled by GitHub, so even that signal was gone.
4. The frontend showed a raw network error with no useful state.

## What went well

- The database (Neon) and the identity provider (Cognito) were unaffected, so recovery needed no data work.
- The seed workflow could be re-run by hand.

## Follow-ups (what the `portfolio/overhaul` branch adds)

| Problem | Change |
| --- | --- |
| Process that can die unnoticed | API moves to Vercel Functions: no long-lived process to babysit |
| No alerting | `uptime.yml` probes the API's `/health/ready` and the site every 15 minutes and opens a GitHub issue labelled `incident`, closing it on recovery |
| Schedules disabled by inactivity | The same workflow re-enables the scheduled workflows through the Actions API on every run |
| Hard to tell what is wrong | `/health` and `/health/ready`, request ids on every response, JSON logs, runbook |
| Schema drift and risky deploys | Migrations, a baseline script, CI that migrates before deploying and smoke-checks after |
| Regressions | Unit and e2e test suites, lint, CodeQL, Trivy, Dependabot in CI |
| Raw errors in the UI | Tracked in the frontend repository (not part of this change) |

Open item: the keepalive step is not yet proven over a real 60-day idle period.
