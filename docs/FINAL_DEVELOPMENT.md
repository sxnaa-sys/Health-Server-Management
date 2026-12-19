# Manito Health final development and verification

## Progress ledger

- 2026-12-19 · 9.1. Preserved the existing worktree, reviewed the pre-9 inventory and Phase 8 evidence, opened the authorized local checkpoints. Created a fresh loopback manitoTest replica set. Only synthetic test namespaces may receive writes.
- 9.2–9.5. Verified the 95 index definitions, catalog, assignment and consultation gates with read-only metadata. Baseline and post-fix MongoDB runs passed all 23 groups. Completed invitation cap and revocation, dashboard, profile, record and authentication corrections. Restored 128 synthetic appointments with the audit entry and indexes, checked duplicate rejection. Local Vite and Express readiness passed with background writes excluded.
- 9.6. The first notification run timed out with additional preference traffic from language changes. Moved the review after the interactive workflow and removed a duplicate preference read. The rerun passed. No preference version conflict was established. Captured the public, live portal and development views. Finishing recovery, staff and reporting inspection.
- 9.7 and 10 remain incomplete. Expanded browser verification was interrupted by a usage limit; final reporting, route evidence and handover checks were not repeated for this interim checkpoint. Automated approval review rejected a registry audit that would send dependency metadata. Local dependency tree passed. The offline audit cannot establish currency. No deployment.

- 2026-12-19 · Interim checkpoint. Confirmed no active Astra, application, browser-test, or MongoDB process and no pending Git operation. The production client build, 388 workspace unit tests, lint, formatting, and production-preview isolation check passed. A read-only Atlas readiness check found all 95 required indexes compatible, with catalog, appointment-access, assigned-doctor, and consultation prerequisites ready. The current development environment configuration parsed successfully with simulated OTP/SMS and live notification SMS disabled. Local environment files, temporary database files, and logs remain ignored; browser screenshots are kept locally and excluded from the checkpoint. Phase 9.7/10 and expanded browser verification remain open; this is not final development completion.

## Follow-up verification · Settings

The earlier toolbar checks missed the two independent Settings cards. Their spacing differed by 4 px, their buttons wrapped based on text length and their lower edges diverged. On the security subpage one section lacked a heading. A single panel now separates password and session controls from two-step verification, with consistent headings, a divider and aligned action columns. Small screens stack the controls. Patient contact simulation uses the same section layout in development. Access restrictions and request handlers are unchanged.

Run `node scripts/test-toolbar-layout.mjs --settings` to check Administrator and Doctor Settings and security subpages, plus Patient security, with synthetic API responses in local Chromium. Captures under `.tmp/final/toolbar-check/*settings*.png` cover English and Filipino at 320, 360, 768, 1152 and 1366 CSS pixels. Checks measure column alignment, clipping and target heights, then open and cancel the password, sign-out and applicable MFA forms at the narrowest width without submitting credentials.

## Follow-up verification · schedule and filter alignment

The earlier checks missed an 18 px difference between the bottom of the Manila date field and the navigation buttons at 1366 px. The shared inline row centered buttons against the combined height of the label and input. At 320 px the actions could split across two lines. The Doctor schedule and Administrator schedule views now put the labeled date first and align the controls at the bottom. Previous, Today and Next stay together below the input in narrow containers. The Doctor daily and weekly appointment views share that layout. A gap separates status messages and results from the toolbar.

Reviewed mixed field and action rows across the JSX sources. Fixed schedule reference searches, Doctor assignment search, booking searches and the Patient appointment preview. Removed nonfunctional first-page pagination when there is no next page in scheduling, directories, records, consultations and appointment activity. Later pages retain back navigation. During testing a recovery assertion ran while the verified form was still loading. It now awaits the password input before typing.

Run `node scripts/test-toolbar-layout.mjs` with the existing Chromium installation. This exercise uses synthetic intercepted API responses on loopback. It measures actual control positions, wrapping, clipping and page overflow, tests keyboard movement and weekly date changes, and exercises forward and backward specialty pagination. It covers the Doctor schedule and daily and weekly appointments, Administrator daily schedules, service assignments and user search, Patient booking and appointment filters, and the Patient appointment preview. The matrix uses English and Filipino at 320, 360, 768 and 1366 CSS pixels. Reproduction captures are under `.tmp/final/toolbar-before/` and current captures under `.tmp/final/toolbar-check/`. This is a focused layout check. The earlier database and full browser results are historical.

## Follow-up verification · composite controls

The original route review missed a visible nested border. At both 1366 and 360 CSS pixels, Chromium computed a 1 px slate border on the language label and another on its native select. The shared form reset supplied the select surface while the label still painted a second surface. The document overflow and label checks could pass in that state.

The select now owns the entire surface, border, hit area and keyboard outline. The globe and chevron ignore pointer events. Compact portal headers retain their existing icon visibility and reclaim the unused space. A second issue affected search and password fields. A broad focus-within rule outlined the wrapper while the clear or visibility button drew its own ring. The wrapper now indicates input focus only. Each action has its own inset keyboard indicator. Native date inputs, calendar triggers and standalone dropdowns already had one control boundary and retained their behavior.

Run `node scripts/test-composite-controls.mjs` with the installed Chromium. This isolated Vite check intercepts API and external requests. It passed at 320, 360, 768 and 1366 CSS pixels on the public page, login, component showcase and Administrator, Doctor and Patient previews. Checks include both edges of the hit area, keyboard language changes, localized names, persistence, Tab and Shift+Tab, search clearing and focus return, password toggling, date selection controls and Escape focus return. Reviewed the rendered controls and focused bilingual headers. Before and after captures are under `.tmp/final/controls-before/` and `.tmp/final/controls/`. These supersede the earlier captures for control styling. The earlier route matrix remains historical. This follow-up used Chromium viewport emulation and synthetic previews.

The 164 client tests, lint, formatting, build, isolation across 25 assets and Git whitespace checks passed. No backend behavior changed.

## Final local checkpoint · 19 December 2026

The interim checkpoint above is superseded for local verification. The retained expanded run reached the end of service access and the chained reporting demonstration produced its final result. Reviewed the remaining screens, checked the saved evidence and repeated workspace, resource, build and isolation checks. [Role manuals and demonstration](USER_GUIDE.md), [installation](../README.md), [architecture](ARCHITECTURE.md), [API](API_SPEC.md), [database](DATABASE_DESIGN.md) and [security](SECURITY.md) now cover the local handover.

**Assessment.** The tested build is suitable for a local synthetic capstone demonstration. External acceptance and operational readiness remain open. Publication and deployment are indefinitely deferred. No active database writes, environment changes, live delivery, credential creation on Atlas, commit, push or deployment were performed by the verification work. The resumed handover started from the existing interim checkpoint `b3ca40c`.

### Findings and regression evidence

- **9.1** · Used the existing workspace and installed terminal Playwright. Test runner checks a dedicated loopback port and a single writable `manitoTest` primary, removing application URI and database variables for test children. Deliberate fault cases include expected HTTP 500 and 503 responses. The outcome checks include side effects and audit state.
- **9.2** · Exercised registration and login, MFA enrollment and challenges, rate limits, proof binding, replay, password reset, prior session rejection and staff authorization. The three-regeneration cap used to hide revocation for a still-valid link. The last link can now be revoked independently. The server removes its digest and records the event in one transaction. Tests cover the cap, revocation and username reuse. Disabled recovery now returns to sign-in, transient failures offer retry and reset requires a verified context.
- **9.3** · Confirmed scoped clinical access, limited administrative projections, Guardian revocation and release withdrawal, audit rollback, transaction conflicts and report suppression. All 13 guarded reporting endpoints denied anonymous and other-role access. Export fault and concurrency checks included a third simultaneous request receiving 429 and later succeeding. Print and renderer isolation blocked resource probes with zero network connections.
- **9.4** · Removed redundant preference traffic and deferred staff loading. The entry bundle moved from 884.06 kB to 753.21 kB (232.34 kB gzip). Vite still warns about the large entry chunk. Test samples with 12 Doctors used 19 reads for 31 dates (12 ms), 24 slots (10 ms) and 73 slots (10 ms). Administrator samples on 71 appointments took 8–22 ms and 8–15 commands. Doctor samples on 80 took 8–33 ms and 10–25 commands. These are local observations. The isolated restore compared 128 rows, one audit event and ordered appointment index definitions, rejected a duplicate reference and examined 20 keys and documents for 20 results.
- **9.5** · Both self and Guardian flows ran from request through approval, assigned Doctor consultation, completion and tracking. Covered duplicate requests, stale slots, reassignment, availability proposals, no-show, competing edits, reminder retry and simulated delivery. Staff searches now cancel stale reads and support previous pages. Review actions follow the server state machine and clear the previous reason. Failed profile reads offer retry without implying no profile exists.
- **9.6** · Retained the shared input surface and nested-control corrections. Refined authentication layout, live role dashboards, service filtering, empty and failure feedback, appointment pagination, staff dialogs and record navigation and translations. Reviewed rendered screenshots by view, using representative sizes and locales, including compact contact sheets. Keyboard flows covered booking, focus changes, dialogs, reporting tabs and export. Automated checks below cover every retained image record. This was not a manual examination of every pixel or permutation.
- **9.7 and 10** · Post-fix MongoDB run passed 23 groups. Expanded Chromium run completed 11 groups plus reporting. Fresh Vitest passed 164 client and 224 server tests. Lint, formatting, build, production isolation across 25 CSS/JS assets and Git whitespace checks passed. Removed obsolete placeholder copy and unused live presentation code. Installed dependency tree check passed. Automated approval review rejected online npm audit because it would send project dependency metadata to the registry. Offline results lack fresh advisory data. No dependency upgrades or new tools were installed.

### Catalog and assigned appointments

The earlier [catalog correction](PRE_PHASE_9_UI_UX_REFINEMENT.md) preserved current status on a partial edit. Previously a create-time inactive default also applied on update. New inactive classifications still require activation. The Doctor filter reads service snapshots from assigned appointments. It can legitimately return no choices even with a populated catalog. Missing indexes caused a reproducible failure in isolation. The filter shows failure and retry separately from an empty success. An inaccessible detail stays generic after reassignment.

A bounded check of configured database metadata found 95 compatible definitions, zero incompatible, with catalog, appointment access, assignment and consultation gates ready. This does not identify the cause of a past intermittent failure on that database or prove availability of any specific service. No live records or indexes needed repair for the check. If the problem recurs, retain the response code and request ID without personal data, compare the options and detail responses, then repeat the metadata check.

## Rendered route inventory

Each entry below rendered and was reviewed in the indicated role. Relative entries use the section prefix. Braces list individual paths. ID details use synthetic references. The file stem normally replaces slashes with hyphens. Short names in parentheses identify additional states or detail captures. The evidence directories are ignored local files, excluded from Git. Screens can show synthetic literal markup, disabled capabilities, intentional access denials or pink masks over credential inputs.

The saved matrix covers 107 application views and states (627 PNGs) plus 37 development views (222 PNGs). Each has 360, 768 and 1366 pixel widths. English and Filipino are present except for the five English-only captures marked †. Each latest observation had one visible h1, no document overflow, no missing image alt attribute, no unnamed control detected by the label heuristic and no matching untranslated key. These checks cannot determine label quality, all language issues or assistive technology compatibility.

| Prefix       | Rendered routes and states                                                                                                                            | Observed scope                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| /            | landing, login, register, verify-account, privacy, terms, missing-page                                                                                | Entry links, enrollment, verification-challenge† and 404                                                                                  |
| /            | forgot-password, reset-password, staff/setup                                                                                                          | Recovery disabled or unavailable, recover-start, recover-no-proof, recover-challenge†, recover-verified†, invitation setup (doctor-setup) |
| /admin       | dashboard, appointments, appointments/{pending,review,calendar,:id}                                                                                   | Operational counts, queues, calendar, appointment-detail                                                                                  |
| /admin       | patients, patients/{duplicates,:id,:id/edit}, guardian-requests, record-corrections                                                                   | Search, duplicate review, patient, patient-edit, gated Guardian state and administrative queue                                            |
| /admin       | doctors, doctors/{:id,invitations}, specialties                                                                                                       | Directory, doctor, invite action, pending and accepted links                                                                              |
| /admin       | services, services/:id, service-categories, schedules, schedules/:id, availability-requests, availability-requests/:id                                | Service, classification, schedule and request review                                                                                      |
| /admin       | notifications, notifications/{reminders,:reference}, reports†                                                                                         | Delivery, notice, reminders, aggregate overview and keyboard reporting                                                                    |
| /admin       | users, audit-logs, profile, settings, settings/security                                                                                               | Account directory, audit and security                                                                                                     |
| /doctor      | dashboard, appointments, appointments/{daily,weekly,unfinished,:id}                                                                                   | Populated schedule, detail and unassigned denial                                                                                          |
| /doctor      | patients, patients/:id, patients/:id/{overview,allergies,conditions,medications,vitals,history}                                                       | Scoped patient and clinical sections                                                                                                      |
| /doctor      | consultations, consultations/new, consultations/:id, consultations/:id/{edit,review,amend,amendments}, record-corrections                             | Draft, review, finalized consultation, amendment, versions and clinical queue                                                             |
| /doctor      | profile, schedule, services, availability-requests, availability-requests/:id, settings, settings/security                                            | Publication review, assignments, proposals and account                                                                                    |
| /patient     | dashboard, appointments, appointments/{new,:id}, child-appointments, child-appointments/{new,:id}                                                     | Empty and populated lists, detail, child-enrollment† and child-detail after selection                                                     |
| /patient     | records, records/{personal,consultations,history,vitals,follow-up,corrections}, records/consultations/:id                                             | Profile selection, released data, release detail and corrections                                                                          |
| /patient     | services, services/{services,doctors}, service and Doctor details                                                                                     | Search, preparation text, unavailable service and Doctor profile                                                                          |
| /patient     | notifications, profile, settings, settings/{reminders,security}, help                                                                                 | Inbox, preferences, account and support                                                                                                   |
| /dev         | index, brand, components, auth                                                                                                                        | Local showcases with API traffic intercepted                                                                                              |
| /dev/admin   | dashboard, appointments, patients, doctors, services, sms, reports, users, audit-logs, settings, profile                                              | Synthetic preview                                                                                                                         |
| /dev/doctor  | dashboard, appointments, appointments/:id, schedule, patients, patients/:id, consultations, consultations/:id, profile, settings                      | Preview including restricted consultation                                                                                                 |
| /dev/patient | dashboard, appointments, appointments/{new,:id}, records, records/:id, child-appointments, notifications, profile, settings, settings/reminders, help | Synthetic preview                                                                                                                         |

## Reproduce the local checks

Use the [root installation guide](../README.md). Preserve an existing private environment. The configured loopback URLs are Vite at `http://127.0.0.1:5174/` and Express at `http://127.0.0.1:5001/`. With authorized normal operations, start using `npm run dev` and check with `node scripts/check-local.mjs`. Normal startup can start a scheduler. For this verification the existing configuration was loaded with an isolated app listener and Vite, without starting the writing worker. Home and direct and proxied health and readiness returned HTTP 200. For metadata only use `node scripts/check-application-readiness.mjs`. Do not run bootstrap, index creation or initialization against the application.

For a new disposable test instance use a fresh empty directory, MongoDB with replica set support and the matching shell. The restore exercise also uses MongoDB Database Tools. Keep the listener local. In one terminal run

```sh
testdb=$(mktemp -d)
mongod --dbpath "$testdb" --bind_ip 127.0.0.1 --port 27948 --replSet manitoTest --nounixsocket
```

Only for that newly started instance, initialize once in another terminal and wait for a writable primary.

```sh
mongosh --host 127.0.0.1 --port 27948 --eval 'rs.initiate({_id:"manitoTest",members:[{_id:0,host:"127.0.0.1:27948"}]})'
```

From the root in an isolated test shell with no application secrets exported, use the installed Chromium and run sequentially. Use a fresh evidence root for a new audit. Leave the test process in the foreground and stop it with Ctrl+C when finished.

```sh
npm run lint
npm run format:check
npm test
npm run build
node scripts/check-frontend-build.mjs
export MANITO_TEST_MONGO_PORT=27948
npm run test:integration
NODE_ENV=test node scripts/test-restore.mjs
NODE_ENV=test node server/test/reporting-resources.integration.js
export MANITO_ROUTE_REVIEW_DIR=.tmp/final/evidence
npm run test:records:browser
node scripts/test-auth-integration.mjs --reporting-demonstration --records-browser
NODE_ENV=test MANITO_ROUTE_REVIEW_DIR=.tmp/final/dev-evidence node scripts/test-preview-routes.mjs
node scripts/check-route-evidence.mjs
git diff --check
git diff --cached --check
```

Local artifacts under `.tmp/final/` include `retest.log`, `finalbrowser.log`, `reporting.log`, `close-unit.log`, `close-build.log`, `close-resource.log`, and the two evidence directories with `checks.jsonl` and `<view>-<language>-<width>.png`. Example: `evidence/doctor-appointments-weekly-fil-768.png`. Logs and artifacts stay local. Reruns replace PNGs and append observations. The verifier checks the last observation per key. Inspect new images before claiming visual review.

## Acceptance and limits

- RHU staff must verify facility contacts, hours, offerings, assignments, schedules, Guardian documentation and approval scope, account recovery, disclosure, records retention, and incident procedures. A development relationship review provides no institutional proof.
- Human acceptance remains for real devices, non-Chromium engines, screen readers, native zoom, keyboard usability, Filipino terminology, printing and spreadsheet interpretation. Confirm the five single-language capture states in Filipino. The [historical matching-code report](KNOWN_ISSUES.md) remains unreproduced. Current synthetic registration and recovery codes passed.
- Obtain approved current advisory metadata, representative capacity and latency targets, a separate connected reporting assessment, recovery objectives and operational backup validation before operational use. The restore sample covers synthetic data only.
- Real records, institutional recovery, live messaging, active database changes and deployment require separate decisions. No such authorization follows from this report.
