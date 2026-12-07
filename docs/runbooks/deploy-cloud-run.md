# Runbook: deploy the API to Google Cloud Run (Mumbai), ₹0/month

> Stage 0 of `docs/ROADMAP-v4.md`. Replaces Render free plus keep-awake.
> Result: an always-reachable API in `asia-south1` that starts in seconds, not 50–90.
> Prices and free-tier limits change. Lines marked `TODO(verify)` must be checked on the day.
> Every 🧑‍🔧 step needs your Google, Cloudflare, Neon or GitHub login. An agent cannot do these.

## What runs where

| Piece | Service | Cost |
|---|---|---|
| API (Django in Docker) | Cloud Run `fixpro-api`, region `asia-south1` | Free tier, then the AI Pro credit |
| Migrations | Cloud Run job `fixpro-release` (same image, runs `./release.sh`) | Free tier |
| Database | Neon free (existing project) | ₹0 |
| Photos and PDFs | Cloudflare R2 bucket | Free tier `TODO(verify)` whether a payment method is required |
| Web app | Cloudflare Pages | ₹0 |
| Daily cron and backups | GitHub Actions (`cron.yml`, `backup.yml`) | ₹0 |
| Backup copies | Google Drive (your 5 TB Google One) through rclone | ₹0 |
| Uptime alert | UptimeRobot free, hitting `/api/v1/ping/` | ₹0 |

---

## 1. 🧑‍🔧 Google Cloud account, credit and budget alert (once)

1. Install the CLI. Google's own archive bundles its own Python, so it doesn't depend on the system Python (3.14 on the owner's Arch machine):
   ```bash
   cd ~ && curl -O https://dl.google.com/dl/cloudsdk/channels/rapid/downloads/google-cloud-cli-linux-x86_64.tar.gz
   tar -xf google-cloud-cli-linux-x86_64.tar.gz && ./google-cloud-sdk/install.sh   # answer Y to updating PATH
   exec $SHELL -l && gcloud --version
   ```
   (`yay -S google-cloud-cli` from the AUR also works, but uses the system Python.) Then run `gcloud auth login`.
2. **Reuse the project you already made for Google Sign-In** (project number `381773713180`; find its project ID with `gcloud projects list`). Then run `gcloud config set project <that-project-id>`. One project keeps sign-in, Cloud Run and billing together. Only if you prefer a separate one: `gcloud projects create magnm-fixpro --name="FixPro"`. In the commands below, replace `magnm-fixpro` with your project ID.
3. Create a **billing account** in the console (Billing → Create account). Google asks for a card. Then link it: `gcloud billing projects link magnm-fixpro --billing-account=XXXXXX-XXXXXX-XXXXXX`.
4. **Claim the AI Pro credit:** open https://me.developers.google.com/benefits → Google Cloud credit → choose this billing account → tick "Always use this billing account".
5. **Budget alert (do not skip):** Billing → Budgets & alerts → Create.
   - Scope: this project. Amount: **$8 per month**.
   - Alerts at 50%, 90% and 100% of actual spend, emailed to you.
   - Google Cloud has no hard spending cap; this alert is your seatbelt.
6. Enable the APIs: `gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com`.

## 2. 🧑‍🔧 Database: check the Neon region

Open the Neon console → your project → Settings → **Region**.
- **Asia Pacific (Singapore)** or anything in India: keep it.
- **US or EU:** every query would cross the world, at about 200 ms each, and a page makes 5–10 queries. No shop data exists yet, so **create a new Neon project in Singapore** (or the closest Asian region Neon offers `TODO(verify)`). Use its connection string. The release job creates the tables.

Copy the **pooled** connection string into `DATABASE_URL`. For backups, keep the **direct** (non-pooled) string as the `NEON_DIRECT_DATABASE_URL` GitHub secret.

## 3. 🧑‍🔧 Photo storage: Cloudflare R2

1. Cloudflare dashboard → R2 → Create bucket `fixpro-media`, location hint Asia-Pacific.
2. R2 → Manage API tokens → create a token with **Object Read & Write** on this bucket only.
3. Put the account endpoint (`https://<account-id>.r2.cloudflarestorage.com`), the key ID and the secret into the env file (step 4).

Production now **refuses to start without a bucket** (audit H3). `ALLOW_LOCAL_MEDIA=true` exists only for a throwaway demo, because photos vanish on restart.

## 4. 🧑‍🔧 Environment file

```bash
cp backend/cloudrun.env.example.yaml backend/cloudrun.env.yaml   # git-ignored
# fill every <...> value; generate secrets with the commands shown in the file
```
On the first deploy you don't know the `run.app` URL yet. Put `ALLOWED_HOSTS: ".run.app"` (Django's subdomain wildcard is a **leading dot**; `*.run.app` is not valid) and `CSRF_TRUSTED_ORIGINS: "https://*.run.app"` for that first deploy. Then replace both with the exact host from step 5 and redeploy.

Production refuses to start if:
- `FIELD_ENCRYPTION_KEYS` is a key that appears in this repo (M2)
- an `OTP_TEST_NUMBERS` code is guessable, such as `123456` (H2)
- no `MEDIA_BUCKET` is set (H3)

## 5. Deploy the API

From the repo root:
```bash
gcloud run deploy fixpro-api \
  --source backend \
  --region asia-south1 \
  --allow-unauthenticated \
  --env-vars-file backend/cloudrun.env.yaml \
  --memory 1Gi --cpu 1 --cpu-boost \
  --min-instances 0 --max-instances 2 \
  --concurrency 20 --timeout 60
```
- `--source` builds the `backend/Dockerfile` with Cloud Build and stores the image in Artifact Registry. Static files are collected during the build.
- `--max-instances 2` is a cost cap. `--min-instances 0` keeps it free when idle.
- Cloud Run sets `PORT`. `start.sh` binds to it and, with `RUN_MIGRATIONS_ON_START=false`, skips migrations.
- `TODO(verify)`: Cloud Build and Artifact Registry free allowances. The image is several hundred MB. Old images cost storage, so add a cleanup policy that keeps the last 3 (Artifact Registry → repository → Cleanup policies).

## 6. Run migrations (every deploy that changes models)

```bash
IMAGE=$(gcloud run services describe fixpro-api --region asia-south1 \
  --format='value(spec.template.spec.containers[0].image)')

# first time: create the job
gcloud run jobs deploy fixpro-release --image "$IMAGE" --region asia-south1 \
  --env-vars-file backend/cloudrun.env.yaml --command ./release.sh --max-retries 0

# every later deploy: point the job at the new image, then run it
gcloud run jobs update fixpro-release --image "$IMAGE" --region asia-south1
gcloud run jobs execute fixpro-release --region asia-south1 --wait
```
Order for a release with migrations: deploy, then execute the release job. Migrations must be backward-compatible (add before remove), which the project already follows.

## 7. Check it

```bash
URL=$(gcloud run services describe fixpro-api --region asia-south1 --format='value(status.url)')
curl -s "$URL/api/v1/ping/"     # {"data":{"status":"ok",...}}  no database touched
curl -s "$URL/api/v1/health/"   # database "connected"
```
Then set `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS` and `PUBLIC_TRACKING_BASE_URL` to the exact URL and redeploy (step 5).

## 8. Point everything else at the new API

| Where | Setting |
|---|---|
| Cloudflare Pages → project → Settings → Environment variables | `NEXT_PUBLIC_API_BASE_URL = $URL/api/v1`, then redeploy Pages |
| Android build (`frontend/.env.local`, git-ignored) | `NEXT_PUBLIC_API_BASE_URL=$URL/api/v1`, then `pnpm build && npx cap sync` |
| GitHub → Settings → Secrets → Actions | `API_BASE_URL = $URL/api/v1` (cron), `CRON_SECRET` (same as the env file) |
| Google Cloud console → OAuth client (Google Sign-In) | Add the Pages domain to the authorised JavaScript origins if it changed |
| Backend env | `CORS_ALLOWED_ORIGINS` includes the Pages domain plus `https://localhost,capacitor://localhost` |

## 9. 🧑‍🔧 Verify the client IP setting (`NUM_PROXIES`)

Throttles use the client IP. Cloud Run sits behind Google's front end.
1. Open `$URL/api/v1/ping/` from your phone on mobile data.
2. In Cloud Run → Logs, check the `X-Forwarded-For` value of that request.
3. If the header holds just your phone's IP, `NUM_PROXIES=1` is right `TODO(verify)`.

Record the result in `docs/decisions.md`.

## 10. 🧑‍🔧 Backups to Google Drive (daily, encrypted)

1. Install the tools locally: `sudo pacman -S rclone age`.
2. Create the encryption key pair: `age-keygen -o fixpro-backup.key`.
   - Store `fixpro-backup.key` **offline and in your password manager**. Without it, backups cannot be restored.
   - Copy the public key it prints (`age1...`) into the GitHub secret `BACKUP_AGE_PUBLIC_KEY`.
3. Run `rclone config`: new remote, name **`gdrive`**, type Google Drive, scope `drive.file`, log in.
4. Run `base64 -w0 ~/.config/rclone/rclone.conf`. Save the output as the GitHub secret `RCLONE_CONFIG_B64`.
5. GitHub secret `NEON_DIRECT_DATABASE_URL` = Neon's **direct** connection string.
6. GitHub → Actions → "Database backup" → Run workflow. Check that `fixpro-backups/daily/` appears in your Drive.
7. **Test a restore once** with `docs/runbooks/restore.md`, into a scratch Neon branch or a local Postgres. Log it in `docs/pilot-log.md`.

## 11. 🧑‍🔧 Uptime alert

UptimeRobot (free): HTTP monitor on `$URL/api/v1/ping/` every 5 minutes, with an email alert. `/ping/` never touches the database, so it doesn't keep Neon awake.

## 12. Cut over and clean up

1. Use the app end to end on the new API: log in, create a job, add a photo, invoice, PDF, tracking link.
2. Delete `.github/workflows/keep-awake.yml`. Cloud Run starts in seconds, so it isn't needed.
3. Suspend the Render service (Render dashboard → Settings → Suspend). Delete it after a week.

## Rollback

```bash
gcloud run revisions list --service fixpro-api --region asia-south1
gcloud run services update-traffic fixpro-api --region asia-south1 --to-revisions <previous-revision>=100
```
Rolling back code does not roll back migrations, so keep migrations additive.

## Monthly check (5 minutes)
- Billing → Reports: spend still $0 after credits?
- Cloud Run → Metrics: requests and cold starts look normal?
- GitHub Actions: backup and cron runs are green? (GitHub disables schedules in repos with 60 days of no activity `TODO(verify)`.)
- Drive: the newest backup is from yesterday.
