# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

An installable web app. The coach's iPad runs it from the Home Screen.

## Users

- **Primary:** one Lake Forest College men's volleyball coach. During practice they record reps courtside on an iPad, watching the court rather than the screen. Afterwards they review players on an iPad, phone or laptop.
- **Also:** other staff the admin has added. Coaches can view everything, record, build lineups and mark who can play. Only admins edit the roster, passing targets, imports and staff access.
- **Not users:** players. They have no accounts.

## Product Purpose

Record practice stats with one tap per rep, then show who is better or worse at each skill and who needs extra reps.

Success means a coach can run a drill without help or lost reps, and can name who needs work tomorrow and why. They can also see what a group of six looks like on the numbers, and who replaces someone who is hurt.

## Positioning

Results are judged by this coaching staff's own grades and targets, and every ranking opens to the counts behind it.

## Operating Context

- Courtside: standing, glancing down, tapping quickly, sometimes without internet.
- Review: scanning the whole team first, then one player, then two side by side.
- History comes from the team's Excel workbook. Recording replaces adding to it by hand.
- Export to CSV and full backup are part of the routine.

## Capabilities and Constraints

- Live recording covers serve receive only. Attacking, serving and short court are Excel totals without dates, so they appear only for all practices.
- **Pass grades:** 3, the middle can be set. 2, no middle but both pins are available. 1, poor. 0, overpass or error. An untouched ace is a 0 for the closest passer.
- **Terms:** float, topspin, reps, attack efficiency, serve efficiency, short court (wins–losses).
- A player needs 20 reps to be ranked, 5 within one practice report, and no minimum for short court. Smaller samples are labelled, never ranked.
- Float and topspin use the coach's targets. Other skills compare with the team.
- **Lineups:** 5-1 and 6-2, saved by name and shared by all staff. Scores cover serving, serve receive and front-row hitting. They come from practice numbers and do not predict a match. Setting, digging and blocking are not recorded.
- **Small samples in lineups:** a player's number moves toward the team average until they have enough reps, so nobody is suggested on a few lucky swings.
- **Who can play:** Out, Limited or no mark. Never store a reason or any medical detail.
- **Lineup assumptions to confirm with the coach:** the two outsides and the libero receive every serve; the libero replaces the back-row middle and does not serve; float and topspin count equally.
- **Deleting:** an admin can delete any finished practice from the list, including one day from Excel. The workbook holds running totals, so deleted days are remembered and later imports leave them out.
- **My slideshow:** a staff member can keep one PDF on the website that only they can open, not even an admin. It is linked from the Admin or Account page and needs internet.
- **Scouting:** reads an opponent's VolleyMetrics Full Tactical PDF on the device and shows a game plan, heat maps and full stats. The results and bench notes are shared with all staff; the PDF itself is never uploaded. Any coach can add or update a college, and only an admin can remove one. Without signing in, reports stay on that device. They are not in backup files. Zones are numbered as our players stand. Coaches can rename set calls to the team's own words, once for every college. A coach can paste a college's roster page to see who left, who is new, and everyone's height and year; players who left drop out of the game plan. Block touches are left off the maps, because the report only guesses where they would have landed.
- Works offline. Reps save on the device first, then sync.
- Scoring rules, saved data, sign-in and access rules must survive any design change.
- Large blurred shadows on long panels made sorting slow in the iPad's browser engine. Avoid them.
- **Undecided:** whether an ace that rolls off the tape is a team 0, whether the 5-rep practice minimum is right, live recording of other skills, match data import, and the lineup assumptions above.

## Brand Commitments

- Name: LFC Volleyball.
- Lake Forest red and black stay. The owner has confirmed this.
- Plain, short wording in volleyball terms. No hype about players.

## Evidence on Hand

- Real roster, headshots and stats live only in the private team database. This repository is public, so they never belong in code, tests, screenshots or documents.
- Made-up season for design and testing: `web/tests/fixtures/season.ts`.
- There are no testimonials, usage results or measured time savings yet. Do not invent any.

## Product Principles

1. Recording comes first. Nothing may slow, distract from or endanger a tap.
2. Show who needs work at a glance, then let the coach check why.
3. Never present a small sample or a missing stat as a verdict.
4. Say where a number comes from when that changes what it means.
5. The phone, iPad and laptop show the same facts.

## Accessibility & Inclusion

- Better and worse are never shown by color alone.
- Everything fits from 320 px wide, and the main reports with text at 200%.
- Recording buttons are at least 48 px. Reduced motion and keyboard use are supported.
