# Keeping the Render API awake

Render's free web service sleeps after 15 idle minutes; the next request then waits about a minute.

**How it is kept awake:** an UptimeRobot monitor (free, owner's account) requests
`https://magnm-repair-api.onrender.com/static/admin/css/base.css` every 5 minutes. That file is served
by the app itself, so it wakes the service, but it does not touch the database (Neon can still sleep).

The old GitHub Actions ping (`keep-awake.yml`) was removed on 2026-12-09: GitHub delays and skips
scheduled runs (3 runs over 4–5 Dec 2026), so it never kept the service awake.

Free-tier budget: Render gives 750 instance hours a month per workspace; one always-on service uses
about 744. Do not run a second free Render service in the same workspace for long.

When the API moves to Cloud Run (roadmap 0.12) with min instances 1, delete the monitor or point it at
the new health URL for uptime alerts only.
