# Phase 2.8 frontend test report

| Check                                    | Baseline                                                    | Final                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Automated tests                          | 127 across 11 files                                         | 130 across 12 files. 113 frontend and 17 backend.                                                                      |
| ESLint and Prettier                      | Passed                                                      | Passed                                                                                                                 |
| Production build                         | Passed with two Zod annotation warnings                     | Passed with the same warnings                                                                                          |
| Frontend, liveness and MongoDB readiness | HTTP 200                                                    | HTTP 200 for health and readiness, direct and proxied                                                                  |
| Route inventory                          | Four narrow overflow entries including the Admin root alias | 51 paths in English and Filipino with no page-level overflow at the tested default zoom sizes                          |
| Production isolation                     | Preview build architecture already in place                 | Ten development and proposed portal URLs rendered not-found. Built JavaScript and CSS passed the preview marker check. |

Updated tests verify the accessible name, keyboard dismissal and route focus of the shared portal, English and Filipino translation parity, and incorrect then correct OTP handling. Existing suites cover booking and consultation drafts, authorized profile switching, clinical restrictions, Manila dates, route guards and public and auth rendering. Commands are `npm run test`, `npm run lint`, `npm run format:check`, `npm run build`, `node scripts/check-frontend-build.mjs` and `node scripts/check-local.mjs`.

Verification used fictional inputs and ephemeral frontend state. Local storage contains language, sidebar density and Doctor calendar view preferences. No sensitive browser persistence, patient data writes, email or SMS was used. Git ignore rules still cover real environment files.

The Firefox system console collector returned no localhost-source browser errors in the sampled flows and the route resource checks recorded no failed HTTP assets. The console collector does not cover all browser console API warnings. See the [route audit](FRONTEND_AUDIT.md) and [accessibility audit](ACCESSIBILITY_AUDIT.md).

## Visual evidence

The audit uses [baseline mobile Administrator dashboard](screenshots/phase-2-8-baseline-admin-mobile.png) and [final mobile Administrator dashboard](screenshots/phase-2-8-final-admin-mobile.png), plus [public mobile](screenshots/phase-2-8-final-public-mobile.png), [Doctor schedule](screenshots/phase-2-8-final-doctor-schedule-desktop.png), and [Patient booking review](screenshots/phase-2-8-final-booking-review.png). All Phase 2.8 image names begin with `phase-2-8-` in [docs/screenshots](screenshots/).
