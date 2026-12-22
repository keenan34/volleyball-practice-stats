# Volleyball practice stats

A courtside app for recording serve-receive grades on an iPad. It works offline, and practice data stays on the device. A shared backend is planned; see [PLAN.md](PLAN.md).

**Status:** M1 and the Excel passing import are complete. Record serve-receive drills, fix older reps, compare passers by serve type, import past passing stats, export to CSV, and back up or restore the device. A pilot with the coach comes next.

## Run it

Needs Node 22 or later. From `web/`:

| Command | Purpose |
|---|---|
| `npm ci` | Install |
| `npm run dev` | Develop at http://localhost:5173 |
| `npm test` | Unit tests |
| `npm run build` | Type check and production build |
| `npm run test:e2e` | Browser tests against the build. Uses installed Chrome |
| `npm run check:private` | Fail if a data file is tracked or built |

## Deployment

Every push to `main` runs all checks, then deploys the tested build to Firebase Hosting. Pull requests run the checks only. GitHub signs in to Google with a short-lived token, so no key is stored. The workflow reads three repository variables: `FIREBASE_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT`.

Do not change the live address once a coach is using it. Browser storage belongs to the address, so saved practices would not follow.

## Private data

This repository is public. Use made-up players only. Never commit spreadsheets, CSV exports, backups, videos or real names. `.gitignore` and the CI check catch common file types, but not names typed into code.

## Courtside demo

1. On the iPad, open the live address in Safari and choose **Share → Add to Home Screen**. Open the app from its icon.
2. Wait for **Ready to use offline**.
3. Choose **Take stats**, pick **Float**, and start.
4. Tap grades. Switch to **Topspin** and tap more. Tap **Undo** once.
5. Turn on Airplane Mode, close the app and reopen it. Choose **Resume**. The counts and serve type should be the same.
6. Choose **Fix a rep**, tap a rep in the log, change its grade and save.
7. Choose **Review**, **Finish practice**, then **Export reps**.
8. From the home screen, open **Reports** and select a passer.
9. From the home screen, open **Backup** and choose **Back up everything**.

## Team data and access

Staff sign in with Google. Only addresses an admin has added can read or change anything, which `firestore.rules` enforces on the server. The app still works without signing in, keeping practices on that device only.

- `npm test` includes sync tests with two devices and a simulated server.
- `npm run test:rules` and `npm run test:team` need the Firebase emulators and Java 25. GitHub runs both before every release.
- Pushing to `main` does **not** publish access rules. After changing them, wait for the tests, then run `web/scripts/publish-rules.mjs`.
