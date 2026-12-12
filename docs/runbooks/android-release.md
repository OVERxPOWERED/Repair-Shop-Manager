# Runbook: signed Android build and the Play closed test

> Stage 0 of `docs/ROADMAP-v4.md`. Your Play account is **personal and created after 13 Nov 2023**. So before production you need a **closed test with at least 12 testers opted in for 14 consecutive days** ([Play Console help](https://support.google.com/googleplay/android-developer/answer/14151465)).
> Start this early: the 14 days run while you pilot.

## 0. Package name (decided 2026-12-08)

The app ID is **`com.magnm.repairshop`** (`android/app/build.gradle`, `capacitor.config.ts`, iOS bundle ID). It is permanent once uploaded to Play, and it is name-neutral, so the product can be renamed freely. Users see only the app name.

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

The app signs in natively through `@capgo/capacitor-social-login` (Android Credential Manager). The app sends Google the **web** client ID; Google checks that the installed app's **package name + signing SHA-1** are registered in the **same** Google Cloud project. The backend needs no change: the ID token's audience is the web client ID, which is already in `GOOGLE_CLIENT_IDS`.

Use the existing project that holds the web client (project number `381773713180`, the digits at the start of the client ID). Console → top bar project picker → search that number.

1. **Google Auth Platform → Audience** (older consoles: "OAuth consent screen"). If the status is **Testing**, only listed test users can sign in. Click **Publish app** → In production. With only the basic scopes (`openid`, `email`, `profile`) Google asks for no review `TODO(verify)` on the day. Fill the app name, support email and privacy policy link on the **Branding** page.
2. **Clients → Create client → Android.** Package name `com.magnm.repairshop`. Create **one Android client per signing key**:

   | Client name | SHA-1 from | When |
   |---|---|---|
   | `android-debug` | `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android` (on the owner's laptop: `32:9C:39:15:E9:3F:D1:6C:8A:1A:30:3E:F5:19:E7:70:17:C0:41:DC`). Note: `android/app/build.gradle` pins `signingConfigs.debug` to `~/.android/debug.keystore` when present so Linux `XDG_CONFIG_HOME` cannot silently sign with `~/.config/.android/debug.keystore` instead. | now, to test the debug APK |
   | `android-upload` | `keytool -list -v -keystore fixpro-upload.jks -alias upload` | after step 1 |
   | `android-play` | Play Console → Test and release → App integrity → **App signing key certificate** | after the first upload to Play |

   Without the `android-play` client, sign-in fails for everyone who installs from Play, even though local builds work.
3. Do **not** put the Android client IDs anywhere in the code or in `GOOGLE_CLIENT_IDS`. They are matched by package + SHA-1 only.
4. Check that the **web** client's Authorised JavaScript origins include `http://localhost:3000` and the Cloudflare Pages domain.

**Test:** the APK talks to whatever `NEXT_PUBLIC_API_BASE_URL` was in `frontend/.env.local` at build time (on 2026-12-08: Render, `https://magnm-repair-api.onrender.com/api/v1`, which accepts the app's `https://localhost` origin). Render sleeps: open `https://magnm-repair-api.onrender.com/api/v1/health/` in the phone's browser first and wait for it to load (about 75 s), or sign-in will time out after Google succeeds. Then `cd frontend && pnpm build && npx cap sync android && npx cap run android` (phone with USB debugging), or install `android/app/build/outputs/apk/debug/app-debug.apk`. Tap Continue with Google → the Android account sheet appears → you land in the app. If the app hangs right after you pick an account, note it (the plugin is set to skip the extra authorize step). If it fails with "No credentials available" or "developer console is not set up correctly", the SHA-1/package is not registered or the consent screen is still in Testing: run `adb logcat | grep -iE "GoogleProvider|CapgoSocialLogin"`, which prints the package, SHA-1 and client ID the app used.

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
