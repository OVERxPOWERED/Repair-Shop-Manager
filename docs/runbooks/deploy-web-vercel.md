# Web app on Vercel

The web build of the app (the same static export Capacitor wraps) is hosted on Vercel. The API stays on Render.

- Vercel project: `fixpro-web` (owner's personal Hobby account)
- URL: https://fixpro-web-one.vercel.app
- First deployed 2026-12-08 from `stage-0` (matches the backend Render runs from `main`)

## Deploy (prebuilt static files, nothing built on Vercel)
Deploy from the branch whose frontend matches the deployed backend.
```
cd frontend
rm -rf .next/types out
NEXT_PUBLIC_ENABLE_DEV_PAGES=false pnpm build      # API URL and Google client ID come from .env.local
rm -rf /tmp/fixpro-web && cp -r out /tmp/fixpro-web
cd /tmp/fixpro-web
vercel link --yes --project fixpro-web
vercel deploy --prod --yes
```
Check afterwards: `/`, `/welcome/`, `/login/`, `/jobs/detail/?id=x` return 200.

## One-time settings (owner)
1. **Render → magnm-repair-api → Environment:** (done 2026-12-09) set `CORS_ALLOWED_ORIGINS` to
   `https://fixpro-web-one.vercel.app,https://localhost,capacitor://localhost,http://localhost,http://localhost:3000,http://127.0.0.1:3000`
   Keep the localhost entries: setting the variable replaces the default list, and `https://localhost` is the Android app.
2. **Google Cloud console → APIs & Services → Credentials → the Web client → Authorized JavaScript origins:** add `https://fixpro-web-one.vercel.app` (needed for "Sign in with Google" on the website).

## Keeping Render awake
Vercel cannot do this on the free Hobby plan: its cron jobs run at most once a day ([docs](https://vercel.com/docs/cron-jobs/usage-and-pricing)), and Render's free service sleeps after 15 idle minutes. Use UptimeRobot (free, every 5 minutes) on
`https://magnm-repair-api.onrender.com/static/admin/css/base.css`, which does not touch the database.

## Limits to know
- Vercel Hobby is for non-commercial personal use only ([fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines)). Fine while building; before paying shops use it, move to Vercel Pro or Cloudflare Pages (free, commercial use allowed, already allowed by the backend's CORS regex for `*.pages.dev`).
- A keep-alive does not fix Render's other free-tier limits: uploaded photos live on a disk that is wiped on every restart or deploy, and the service has 512 MB of memory.
