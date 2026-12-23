# Volleyball practice stats | Build plan

**First release:** A coach can record a full serve-receive drill on an iPad, fix mistakes, recover after a refresh, and leave the gym with a report and an Excel-compatible export.

**First coaching question:** Which passers need more reps against topspin serves, and how much evidence do we have for each player?

The nine-screen Figma file is linked in `private/`, because its dashboard frame shows real team totals.

The Figma file shows one sample reception at a time. The application must handle repeated taps, persistent sessions and real calculations. The blue arrows and duplicate review frames explain navigation. Leave those out of the app.

## 1. Start here in Claude Code or Codex

Save this file as `PLAN.md` in the repository root. Use the first prompt to plan the work before editing code.

**Planning prompt**

```text
Read PLAN.md and the repository instructions. Inspect the existing code,
package manager, tests and local changes. In an empty repo, use the proposed
defaults. Plan milestone M1a only. List files to add or change, the event
model, recovery behavior, test cases and exact commands. Flag any assumptions
that affect data integrity. Do not edit files yet.
```

**Implementation prompt**

```text
Implement M1a from PLAN.md following the agreed plan. Preserve unrelated work.
Build a working drill from setup through export and deploy it. Use synthetic test data.
Run the type checker, unit tests, browser tests and production build where
available. Report the actual results, what remains untested, how to run it
locally and a short courtside demo script. Check off only verified items.
Deployment is part of M1a: a push to main goes live after checks pass.
Never commit or publish athlete data, spreadsheets, exports or backups.
Stop after M1a.
```

## 2. Product decisions for the pilot

| Decision | Proposed default | What to check with the coach |
|---|---|---|
| Entry device | One coach on one landscape iPad | Which device, how many passers on court, and how often do they rotate? |
| Recording | One tap on a player’s 0–3 grade button | An untouched ace is a 0 for the passer closest to the ball. Is one that hits the tape and rolls over a team 0, with no passer? (Likely, not confirmed. The app cannot record a team rep yet.) |
| Serve type | Sticky Float/Topspin switch, shown in large text beside the grid. | Does “Tops” always mean topspin? Do drills mix serve types? |
| Practice data | Keep each new rep. Keep historical Excel totals separate. | Are the current workbook totals cumulative? What dates and drills do they cover? |
| Match data | Use an approved sample export when available | Which files can staff export? Are reception codes and video times included? |
| Hosting | Static HTTPS host with continuous deployment. Practice statistics stay on the device until M3. | May real names be used on this iPad, or only jersey numbers? |
| Film | Existing recordings can come from different angles | Which practices have video? Is the camera stationary within a recording? |

Use these defaults to start with synthetic players. Confirm scoring rules before the first real-player use, not after the pilot. Ask the coach to grade ten sample receptions with you and resolve disagreements.

## 3. M1 — Record a real drill (M1a, M1b, M1c)

**Target:** The coach can keep watching the court. Once the lineup and serve type are set, a reception takes one tap.

M1a delivers screens 01–03 and a basic 04. M1b completes 04. M1c delivers 05 and 06.

| Figma screen | What the coach does | What the app must do |
|---|---|---|
| 01 Team dashboard | Select **Take stats** or resume an unfinished practice | Show active drafts first. Show completed history separately. |
| 02 New practice | Set date, drill name, active passers and serve type | Start with three demo passers. Allow roster edits and preserve row order. |
| 03 Live passing | Tap 0, 1, 2 or 3 in the correct player’s row | Save one rep, show the last entry, update counts and keep the selected serve type. |
| 04 Session review | Edit the log, undo, resume, finish a drill or add another | Recalculate after corrections. Confirm before ending the practice. |
| 05 Serve receive | Filter by session, date range and serve type | Show counts, weighted grades and differences with sample sizes. |
| 06 Player profile | Select a passer | Show the player’s grade distribution by serve type, volume and comparison with the group. |
| 07–09 Film, comparison and match data | Explore later | Hide until supported or show clear empty states. Keep the core practice flow independent. |

### M1a — Record on the iPad

- [x] **M1a.1** Ignore private files, then create the public repository. Scaffold React, TypeScript and Vite in `web/`. Write run, test and deploy commands in the README.
- [x] **M1a.2** Implement the scoring functions and tests in section 6 before any screens.
- [x] **M1a.3** Local roster with an obvious way to add a player, a new-practice form (date, drill name, passers, serve type) and a dashboard that lists drafts first (screens 01 and 02).
- [x] **M1a.4** Live grid (screen 03). Targets at least 48 × 48 CSS pixels, aiming for 64 high. Ten passers must fit on the target iPad. Prevent double-tap zoom and keep the screen awake where supported.
- [x] **M1a.5** Store each tap at once in IndexedDB. Show “Saved on this device” only after the write succeeds. Keep a failed write in memory, show an unsaved count and offer Retry.
- [x] **M1a.6** Undo the most recent active rep, down to zero.
- [x] **M1a.7** Restore the draft, lineup order, serve type and counts after reload. Finish a practice after confirmation and show a basic count report (screen 04).
- [x] **M1a.8** Export the rep CSV with a unique filename containing the practice date and ID.
- [x] **M1a.9** Cache the app shell for offline reopening. Never apply an app update during an active drill.
- [x] **M1a.10** Continuous deployment: a push to `main` goes live only after type check, tests, build and the private-file check pass.
- [x] **M1a.11** On the real iPad, from the Home Screen app: record a ten-player synthetic drill, reload offline and export. Counts must match.

### M1b — Correct and recover

- [x] **M1b.1** Chronological log with corrections to player, serve type or grade, Restore for a voided rep, and visible edit history.
- [x] **M1b.2** Change the serve type of the last N reps as one logged action, for a forgotten switch.
- [x] **M1b.3** Second drill in a practice without mixing totals. Reopen a finished practice. Discard a draft after confirmation.
- [x] **M1b.4** One recording tab per drill through a Web Lock. A second tab waits. Done early in M1a, because two tabs could otherwise leave reps unsaved.
- [x] **M1b.5** Full JSON backup and restore, including voids, history and lineups.
- [x] **M1b.6** Section 6 steps 1–7 pass in a browser test.

### M1c — Review

- [x] **M1c.1** Serve-receive report (screen 05) with session, date and serve-type filters.
- [x] **M1c.2** Player profile (screen 06). Compare with the pooled total for the same filter, including the player, and label it that way.
- [x] **M1c.3** Sort by topspin mean, show sample sizes and the coach’s color bands, and mark small samples “limited evidence”. Proposed limit: fewer than 20 reps. The coach enters the bands and limit on the device, so they stay out of this repository. A score exactly on a line counts as in between. Confirm the values with the coach.
- [x] **M1c.4** Summary CSV. Every count matches the screen and the rep CSV.

### Courtside layout

Use Lake Forest red (`#E31937`) and black. The Figma file’s navy and teal are retired. Float records on a white screen and Topspin on a black one with a red header, so a forgotten switch is obvious at a glance. Players appear as jersey numbers. Avoid changing row order during a drill. Keep player labels visible and separate adjacent grade buttons. Put corrections one tap away. Reserve detailed charts for review.

**A successful rep** appears immediately in the last-entry strip as “Passer 08 / Topspin / 2”. A visible pending indicator covers the brief period before local persistence completes. Two deliberate taps on the same button are two reps. A retried write is one rep.

## 4. Suggested architecture

Keep M1 runnable without a server. Reuse the project’s current stack if one exists. These are defaults for an empty repository.

| Layer | M1 | When staff need shared access |
|---|---|---|
| Interface | React, TypeScript, Vite, responsive web app | Keep the same interface and storage contract |
| Local data | IndexedDB through Dexie, with a service worker for the app shell | Add a durable queue for changes awaiting sync |
| Scoring | Pure TypeScript functions with fixture tests | Reuse the same fixtures to verify server results |
| Hosting | Firebase Hosting, deployed by GitHub Actions | Same address. Route `/api/**` to the server |
| Server | No dependency for the drill pilot | Firestore and Firebase sign-in, chosen by the owner on 2026-12-22 in place of FastAPI and PostgreSQL. It keeps one copy of the scoring rules, needs no server and stays on the free tier |
| Tests | Vitest, Playwright and a physical iPad check | Add pytest, database and permission tests |
| Analytics and video | Counts, distributions and CSV | Python analysis and FFmpeg after export and video access are confirmed |

Suggested feature folders under `web/src/` are `roster/`, `practice/`, `scoring/`, `storage/`, `reports/` and `exports/`. Keep scoring independent of React. Put storage behind a small repository interface so the screens can keep working as sync is added.

**Local storage has limits.** Clearing browser data, losing a device or using another browser can make a local session unavailable. Install the app to the Home Screen before recording, because it may not share storage with Safari and Safari may clear sites that go unused. Request persistent storage. Keep the export action easy to find. During the pilot, export after every practice and retain the coach’s existing backup process.

**The address is permanent.** Browser storage belongs to the web address, so changing it strands saved practices. Settle it before the pilot. Preview deployments have separate storage.

**Backend path.** Screens depend only on the repository interface. Every write carries an operation ID and expected revision, which M3 can queue and sync. The service worker never caches `/api/**`. M1 sends no practice data over the network.

**Public repository.** Only synthetic players and generated data are committed. Spreadsheets, CSV files, exports, backups and `private/` are ignored, and CI fails if one is tracked.

## 5. Data model and recording rules

| Record | Minimum fields | Behavior |
|---|---|---|
| Team | id, name, timeZone | One local team in M1. |
| Player | id, teamId, displayName, jersey, active | Use a stable ID even if the name or jersey changes. |
| Practice | id, teamId, localDate, status (`draft`, `finished`), startedAt, finishedAt | A practice contains one or more drills. Only finished practices enter historical reports by default. |
| Drill | id, practiceId, type, name, lineup (playerId, label, jersey, active), selectedServeType, status (`active`, `finished`) | Snapshot labels so a later rename does not change old reports. New passers join at the bottom. A passer with reps can be made inactive but not removed. |
| Reception | id, drillId, playerId, serveType, grade, sequence, capturedAt, revision, voidedAt | One row per actual reception. Grade zero is valid. |
| Change | id, receptionId, action, before, after, changedAt | `id` is the operation ID. Record creation, correction, undo and restore. Keep the original sequence. |
| Historical aggregate | sourceBatchId, playerId, role, serveType, n0, n1, n2, n3, period | Store count-only imports at their original level of detail. M2. |
| Historical rep | sourceBatchId, playerId, serveType, grade, localDate (optional), order, sourceCell | Individual grades from the old sheet. Never invent a timestamp. M2. |

**Example reception** using synthetic IDs and a UTC timestamp.

```json
{
  "id": "rep-demo-004",
  "drillId": "drill-demo-001",
  "playerId": "passer-08",
  "serveType": "topspin",
  "grade": 2,
  "sequence": 4,
  "capturedAt": "2026-12-15T22:32:16.450Z",
  "revision": 1,
  "voidedAt": null
}
```

- Generate a unique ID once per physical tap. Save the rep and its change record in one transaction. Every operation also has its own ID, reused on retry. An operation ID already stored does nothing, so a late create cannot overwrite a correction.
- Validate membership in the drill, integer grades from 0 through 3 and the allowed serve types. Never turn an unknown grade into 0.
- Assign a unique increasing sequence per drill at tap time. Gaps are allowed after a failed write. Store timestamps in UTC and display practice dates in the team’s local time, initially `America/Chicago`.
- Undo voids the active rep with the highest sequence, even if an older rep was edited more recently. It marks the rep void and retains the audit record. Recalculate reports from active reps. Exclude voided reps from the standard CSV.
- A timestamp records the coach’s tap. It can lag the actual ball contact. Store video offsets separately.
- For one-device use, prevent two tabs from independently recording into the same drill. Reject an edit whose expected revision is stale. Keep a schema version and test each migration.

### Export contract for the pilot

Generate UTF-8 CSV with a byte order mark, so Excel reads accents correctly, and with headers. Keep the timestamp and the date separate. Escape commas, quotes and line breaks correctly and treat spreadsheet-like formulas in user-entered labels as plain text.

- **Reps** use one row per active reception, ordered by drill and sequence. Include `practice_id,local_date,drill_id,drill_name,player_id,player_label,serve_type,grade,sequence,captured_at_utc,rep_id`.
- **Summary** uses one row per drill, player and serve type. Include `practice_id,local_date,drill_id,drill_name,player_id,player_label,serve_type,n0,n1,n2,n3,reps,mean_grade,zero_rate,grade_2_plus_rate`. Export rates as fractions between 0 and 1. Leave undefined metrics blank.

Include lineup players with zero reps in the summary. Rebuild the summary from the rep export in a test; only zero-rep rows may be missing from the rebuild. Every count must match the on-screen report. Keep historical aggregate imports out of the rep file.

## 6. Scoring and acceptance tests

Use the counts of active reps at each grade, grouped by player and serve type. Combine counts before computing team averages. Round only the displayed result.

| Metric | Calculation |
|---|---|
| Receptions | `N = n0 + n1 + n2 + n3` |
| Mean pass grade | `(n1 + 2 × n2 + 3 × n3) / N` |
| Grade 0 rate | `n0 / N` |
| Grade 2 or better | `(n2 + n3) / N` |
| Float-to-topspin difference | `float mean − topspin mean`. A negative value means topspin scored higher. |

Show **No reps** when the denominator is zero. If either serve type is missing, leave the difference unavailable. Display grades to two decimals, percentages to one decimal and sample sizes beside both.

### Synthetic test for the first build

| Step | Action | Expected result |
|---|---|---|
| 1 | Start a practice with A and B. Tap A float 3 twice, then B float 0. | Three float reps. Team mean 2.00. Grade 0 rate 33.3%. |
| 2 | Switch to topspin. Tap A 2 and B 1. | Five total reps. Topspin mean 1.50. Difference 0.50. |
| 3 | Undo B’s last rep. | Four active reps. Topspin mean 2.00. B has no topspin average. |
| 4 | Edit B’s original float 0 to float 1. | Float mean 2.33. Grade 0 rate 0.0%. One void and one correction remain in the log. |
| 5 | Disable Wi-Fi and reload after the app has cached. | Four active reps and the same corrected values return. Topspin stays selected. |
| 6 | Retry the last persisted operation with its original ID. | Counts remain unchanged. |
| 7 | Add a second drill and record B float 2. Finish practice. | Drill counts are 4 and 1. Practice total is 5. The rep CSV contains five unique active rows. |

Also test an empty practice, an all-zero session, rapid taps, an invalid grade, a failed write, repeated Undo down to zero, a roster change, midnight local time and a completed session opened twice.

Data-integrity tests: retry a create after its rep was corrected; retry an edit or undo; edit an older rep and then Undo; fail a write and then record another; rename a player; restore a backup; open two tabs; release an app update during a drill.

### Historical workbook checks

The workbook and its reconciliation totals are private and stay out of this repository. They are in `private/workbook-reconciliation.md` on the project owner’s computer. Keep primary-only and all-passer totals separate.

## 7. Pilot with the coaching staff

Before the first live trial, practice with a synthetic lineup. Then run one serve-receive drill alongside the coach’s usual method.

- [ ] Have one person keep the current tally independently. Compare player, serve type and grade counts after the drill.
- [ ] Count missed reps, corrections and taps per reception. Note every time the coach looks away from the court to navigate.
- [ ] Test undo, offline recovery and export. Open the CSV in Excel and confirm it agrees with the report.
- [ ] Ask which player the coach would give extra reps to tomorrow, what evidence helped and what the report missed.
- [ ] Record the coach’s feedback and fix the most disruptive issue before widening scope.

**Proposed pilot gate:** No lost or duplicated saved reps, all tally discrepancies explained, one tap per rep during a fixed serve drill, and a coach able to run the next drill without help. Keep a record of actual time saved before making portfolio claims.

## 8. Roadmap after the passing pilot

### M2 — Workbook import (M2a) and new drill types (M2b)

Let coach feedback set the order. Move M3 ahead of M2b if staff sharing matters more. Import items below are M2a; the rest are M2b.

- [ ] Serving. Record ace, error or other serve in play. Compute in-bounds rate, ace rate and `(aces − errors) / attempts`.
- [ ] Attacking. Record kill, error or continuation plus in-system, medium or out-of-system context. Compute `(kills − errors) / attempts`. Confirm the team’s context definitions.
- [ ] Short court. Record participants, sides and one result per game. Derive wins, losses and partner history from those games.
- [ ] Import Excel through a preview with column mapping, player matching, duplicate detection and a rejected-row report. Match by stable identity across tables because player order changes.
- [x] Import and report `Attacking Stats`, `Serve Stats` and `Short Court` totals. Attack contexts were reconciled with the sheet’s totals. Recording these in the app is still to do. Original requirement: reconcile `Attacking Stats` by context against the private totals. Recompute from K, E and Att. Flag formula errors and blanks for review.
- [x] Import `Stat Pass` and `Stat Pass Old`. Done in the app under **Import Excel**: the file is read on the device, and importing again replaces the earlier import. When every old count fits inside the matching total, the old reps are counted once; the coach can choose to add the tabs together instead. Coach to confirm the overlap. Original requirement: import `Stat Pass Old` as individual grades. It is keyed by jersey number, mostly under dates, with one undated block. Get a jersey-to-player mapping, count from the grades rather than the typed totals, report differences and resolve overlap with `Stat Pass` first. Keep undated grades outside date-based trends.
- [ ] Short-court history mixes pairs and trios. Do not derive partner history from win and loss totals.

**Done when** replaying an import adds no duplicates, confirmed totals reconcile and the coach can export each supported drill. Do not create fake timestamps or individual reps from totals.

### M3 — Shared staff access

The device keeps the working copy, so recording never waits for the network. `web/src/cloud/sync.ts` uploads changes and downloads other devices' work. Each practice, the roster and the Excel history is one Firestore document with a version number, and a save based on an old version is refused, then combined and retried.

- [x] Firestore behind the existing address, and a screen to add practices recorded before signing in.
- [x] Staff-only access rules in `firestore.rules`, tested in `web/tests/rules`. Admins manage people, roster, targets and imports. Coaches record and view. Players have no login.
- [x] Admin page: add, remove and change roles, and see who last changed what. Admins cannot remove themselves.
- [x] Offline queue, lost replies, and two devices editing the same practice. Tested with two signed-in devices.
- [x] Roster and Excel history uploaded by the owner's request. The owner reported that the coach's approval covers online storage.
- [x] Turn on Google sign-in and release.
- [ ] Sign in with a real account on the iPad.
- [x] Roster editing moved to Admin. Reports open on a Players tab with everyone’s main numbers and photos. Photos are stored with the roster in the private database, never in this repository.
- [x] Every screen fits a phone from 360 px wide, checked by `web/tests/e2e/phone.spec.ts`. The iPad layout is unchanged.
- [x] Better and worse at a glance: a court where the net is the team average, ranks and colors for every skill, a two-player comparison, and practice reports that rank passers against their usual average. Home lists Excel days as practices. `web/src/reports/board.ts` holds the ranking rules. A practice ranks anyone with 5 reps, which the coach has not confirmed.
- [x] Frontend redesign in LFC red and black. The app opens on Player analytics (`#/`), practices are at `#/practices` and the roster at `#/roster`, where only admins can edit. `web/src/reports/reportModel.ts` feeds the table, phone list, player panel, comparison and overview export. Attack, serve and short court totals have no dates, so a shorter range shows none of them. `web/tests/e2e/layout.spec.ts` checks every screen and dialog from 320 to 2048 px. Scoring, storage, sync and access rules did not change.
- [x] Shared links show a picture and title. `web/scripts/brand-images.mjs` draws it and the app icons. Players have optional position, height and class year, which admins edit on the Roster page. The trend graphs also show on phones.
- [ ] Record serving, attacking and short court during practice. The Figma file offers these on the new practice screen.
- [ ] Import VolleyMetrics match files (DVW), then show practice against match for each player. Waiting for one real file, kept in `private/`.

  Pass grades, for practice and matches alike (the coach’s definition, December 2026):

  | Grade | Meaning | VolleyMetrics |
  |---|---|---|
  | 3 | The middle can be set | Perfect, positive |
  | 2 | No middle, but both pins can still be set | No clear word. Possibly the `!` code. Check in a real file. |
  | 1 | Poor | Poor |
  | 0 | Overpass or error. An untouched ace is a 0 for the passer closest to the ball. | Overpass, error. Check whether an untouched ace names a passer. |

- [ ] Seasons. Server-side backups need a billing account, so until then use **Backup** in the app.
- [ ] Agree with staff on who may export data and how long to keep it.

**Done when** an authorized second device sees exactly the saved totals after reconnect, and a user outside the team cannot access the session.

### M4 — Practice-to-match analytics

- [ ] Obtain one permitted VolleyMetrics export. Check whether DataVolley `.dvw` or another structured format is available. Do not assume API access. Keep practice tracking usable if exports are unavailable.
- [ ] Map player IDs, serve type, reception grades, dates and event IDs. Preserve the raw source codes and document the mapping approved by the coach.
- [ ] Compare like-for-like receptions by player and serve type. Show attempts and uncertainty. If only match aggregates exist, limit the report to compatible aggregates.
- [ ] Start with descriptive differences. Once enough dated sessions and matches exist, test whether prior practice improves next-match predictions beyond a player’s prior match history. Hold out later matches, avoid future information and test a hierarchical model only against a simpler baseline.

**Done when** a coach can trace a match comparison to the source and explain which practice reps and match receptions were included. Missing data stays visible.

### M5 — Film review and optional computer vision

- [ ] Link a permitted recording to a practice or match. Align a known event with video time. Check an early and late rep for drift, cuts and tap delay.
- [ ] Filter by player, grade and serve type. Jump to a clip with adjustable lead-in and lead-out. Let the coach correct offsets.
- [ ] Test one elevated recording and one ground-level recording behind the server. Timestamp playback works independently of camera angle. For spatial analysis, calibrate each fixed camera view and recalibrate after any camera move.
- [ ] If clips save time, test automated rally boundaries next. Evaluate on unseen games and camera positions before attempting tracking. A floor map cannot determine the 3D path of an airborne ball.

**Done when** the coach can retrieve the intended plays from both camera setups and flag an incorrect clip. Keep real athlete footage private.

## 9. Project log

Keep this section current across Claude Code and Codex sessions.

| Item | Current state |
|---|---|
| Design | Nine-screen Figma flow with a single-rep demonstration |
| Next task | Sign in on the iPad, add coaches, then the pilot |
| Pilot assumptions | One recorder, landscape tablet, 0–3 passing scale |
| Open questions | Color bands and sample-size limit, roster workflow, export access, video timing and retention |
| Implementation evidence | 2026-12-22: M1 and the passing import are built. 75 unit tests and 16 Chrome browser tests pass; WebKit runs all but the offline and update tests. The real workbook was imported locally in Chrome and its team averages matched the sheet. The owner reported that the coach approved using real data on the device, and that M1a works on their iPad. Not yet done: M1b, M1c and the import on a physical iPad |
| Coach feedback | Add the date, observation, change and outcome after each trial |

Keep the reusable parts small. Athlete IDs, practice sessions, event timestamps, corrections and video links may later support basketball or football. Keep volleyball scoring in its own module until another team has a concrete use case.
