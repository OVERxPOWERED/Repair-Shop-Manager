# Runbook: signed Android build and the Play closed test

> Stage 0 of `docs/ROADMAP-v4.md`. Your Play account is **personal and created after 13 Nov 2023**. So before production you need a **closed test with at least 12 testers opted in for 14 consecutive days** ([Play Console help](https://support.google.com/googleplay/android-developer/answer/14151465)).
> Start this early: the 14 days run while you pilot.

## 0. Decide the package name first (permanent)

The app ID is currently `in.fixpro.repairshop` (`frontend/android/app/build.gradle`, `frontend/capacitor.config.ts`). **Once uploaded to Play it can never change.** The product name is still open, so pick an ID that survives a rename, for example `com.magnm.repairshop`. Users never see the ID; they see the app name, which can change any time.

When you have decided, an agent changes it in `build.gradle` (`applicationId`) and `capacitor.config.ts` (`appId`), and you add an Android OAuth client for the new ID (step 3).

## 1. 🧑‍🔧 Create the upload key (once, keep forever)

```bash
cd "/path/to/Projects"            # one level ABOVE the repo, so the key is never inside git
keytool -genkeypair -v -keystore fixpro-upload.jks -alias upload \
  -keyalg RSA -keysize 2048 -validity 10000
```
- Save the keystore file and both passwords in your password manager and a second offline place. **If you lose them, you cannot update the app** (Play App Signing can reset an upload key through support, but it is slow).
- `cp frontend/android/keystore.properties.example frontend/android/keystore.properties` and fill in the passwords. The file is git-ignored.

## 2. Build the release bundle

```bash
cd frontend
echo "NEXT_PUBLIC_API_BASE_URL=https://<cloud-run-url>/api/v1" > .env.production.local   # git-ignored
pnpm build && npx cap sync android
cd android && ./gradlew bundleRelease
# output: android/app/build/outputs/bundle/release/app-release.aab
```
- Bump `versionCode` (it must always increase) and `versionName` in `android/app/build.gradle` before every upload.
- The Gradle wrapper was upgraded to 8.14.3 on 2026-12-08. The old 8.2.1 could not run the Android Gradle Plugin 8.13 that Capacitor 8 uses.

## 3. 🧑‍🔧 Google Sign-In for the Android app

1. Google Cloud console → APIs & Services → Credentials → Create OAuth client ID → **Android**. Enter the package name and the **SHA-1 of the app signing key**. Play re-signs your app, so take the SHA-1 from Play Console → Test and release → App integrity → App signing key certificate. Add the upload key's SHA-1 too, for local release builds: `keytool -list -v -keystore fixpro-upload.jks -alias upload`.
2. Add the new client ID to the backend `GOOGLE_CLIENT_IDS` (comma-separated) and redeploy.

## 4. 🧑‍🔧 Play Console: closed test

1. Create the app → fill in Store listing basics, **Privacy policy URL** (must be public; the app shows `/privacy/`) and **App access**. App access: reviewer phone `9999999999` plus the secret code you put in `OTP_TEST_NUMBERS`. Never use `123456`; production refuses it.
2. On the production server run once: `python manage.py seed_demo_data --reviewer --allow-production` (Cloud Run job or a one-off).
3. Data safety form: the app collects name, phone, photos and device identifiers for the shop's own customers; encrypted in transit; account deletion is available in the app. `TODO(verify)` with the form's current questions.
4. Testing → **Closed testing** → create a track → upload the `.aab` → add testers by email list or Google Group.
5. **Testers (at least 12, opted in for 14 days in a row):** you, family, friends, and the staff of every shop you demo to. Each tester opens the opt-in link and installs from Play. Some developers report that the count restarts if testers drop below 12, so recruit 15–20.
6. After 14 days: Dashboard → **Apply for production**. It asks about your testing; answer honestly.

## 5. Install for pilot shops

Pilot shops install through the **closed-test link**. That is the same build, and it counts them toward the 12. Sideloading an APK also works for a single phone (`./gradlew assembleRelease`), but Play installs update automatically, so prefer the link.

## Later: organisation account for MAGNM
A personal account shows your name as the developer. An organisation account shows MAGNM. It needs a D-U-N-S number (free, can take weeks) and a new account fee. Moving an app between accounts is possible through Play's transfer process `TODO(verify)`. Decide after the first paying shops.
