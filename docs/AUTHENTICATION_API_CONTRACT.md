# Authentication API contracts

Phase 3.1 registered no authentication endpoints. The following table records the initial planned contracts. Current behavior appears below. All bodies are strict allowlists. Public write endpoints require an exact origin, a session-bound pre-auth CSRF token, and account/IP limiting. Authenticated writes require the authenticated-session CSRF token. Rates use the scope shown. Successful state changes append their named audit events. Public failures use generic errors such as INVALID_REQUEST, VERIFICATION_FAILED, RATE_LIMIT_EXCEEDED and SERVICE_UNAVAILABLE. Protected requests also use AUTHENTICATION_REQUIRED, SESSION_EXPIRED, MFA_REQUIRED, ACCESS_DENIED and INVALID_CSRF_TOKEN.

| Phase / route                             | Role and request                                                                                                                                                                 | Safe response / audit                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 3.2 POST `/api/auth/register`             | Public. Validated patient/guardian names, date-only birth dates, address, mobile, optional email, password and consent. Rate scope registration. Server assigns role and status. | Generic pending challenge context and expiration. Audit OTP creation and later activation.                         |
| 3.2 POST `/api/auth/verification/resend`  | Public bound registration context. No client-selected account or purpose. Rate scope otpResend.                                                                                  | Pending challenge metadata and retry timing. Audit actual challenge creation.                                      |
| 3.2 POST `/api/auth/verification/check`   | Bound registration context and challenge UUID with six-digit code. Rate scope otpCheck.                                                                                          | Generic verified or failure code. Audit verification and activation.                                               |
| 3.3 POST `/api/auth/login`                | Public normalized identifier/password. Rate scope login.                                                                                                                         | Minimal account summary or opaque next-step staff context. Audit auth success/failure and actual session creation. |
| 3.3 POST `/api/auth/logout`               | Authenticated all roles, empty body. Rate scope login.                                                                                                                           | 204 and cleared cookie. Audit session revocation.                                                                  |
| 3.3 GET `/api/auth/me`                    | Authenticated all roles. Empty query, no CSRF for this read. General API rate limit.                                                                                             | Minimal account projection. Denials can be audited. No idle refresh.                                               |
| 3.4 POST `/api/auth/mfa/enroll`           | Verified staff setup context. Empty body. Rate scope mfa.                                                                                                                        | Ephemeral enrollment data through approved protected channel. Audit completed enrollment.                          |
| 3.4 POST `/api/auth/mfa/verify`           | Staff setup/login context and authenticator code. Rate scope mfa.                                                                                                                | Minimal authenticated projection after regeneration. Audit attempt result.                                         |
| 3.4 POST `/api/admin/doctors/invitations` | MFA-authenticated ADMIN. Explicit validated invitation contact and display fields. Rate scope invitation.                                                                        | Opaque reference and status. Audit issuance.                                                                       |
| 3.4 POST `/api/auth/invitations/accept`   | Public, server-bound single-use invitation proof and validated password. Rate scope invitation.                                                                                  | Generic next-step verification or MFA state. Audit acceptance and activation on completion.                        |
| 3.5 POST `/api/auth/password/forgot`      | Public normalized verified-contact candidate. Rate scope recovery.                                                                                                               | Generic acknowledgment, including absent accounts. Audit safe recovery event.                                      |
| 3.5 POST `/api/auth/password/reset`       | Bound single-use verified recovery proof and new password. Rate scope recovery.                                                                                                  | Generic result and server-side version revocation. Audit reset.                                                    |
| 3.5 POST `/api/auth/password/change`      | Authenticated, current password, new password and required step-up proof. Rate scope recovery.                                                                                   | Generic success and security-version change. Audit password change.                                                |

Exact field names, status codes, public challenge context and localized error mappings need confirmation when the applicable integration is approved.

## Implemented in Phase 3.2

All routes are under `/api/auth` and return the existing `ok` envelope. Writes require the matching HttpOnly pre-auth cookie and `X-CSRF-Token`. Requests use an approved origin where supplied. Phase 3.2 has no authenticated login or account-read endpoint.

| Method and route                | Request                                                           | Safe result                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| GET `/registration`             | Empty query                                                       | CSRF token, allowed address catalog, and EMPTY, PENDING or ACTIVE state with masked metadata for the owning session. |
| POST `/register`                | Strict versioned adult/guardian body and submission UUID          | Current pending metadata, with challenge and deadlines when created. Duplicate inputs receive generic guidance.      |
| POST `/verification/check`      | Challenge UUID and six-digit string                               | ACTIVE only after a committed activation, or a localized machine-readable error.                                     |
| POST `/verification/resend`     | Empty JSON object                                                 | Rotated challenge metadata or the remaining cooldown or retry guidance.                                              |
| POST `/registration/restart`    | Empty JSON object                                                 | Discards only the owned pending draft when eligible and rotates the pre-auth context.                                |
| POST `/registration/simulation` | Current challenge UUID in explicitly configured local development | Current synthetic code for that pre-auth context only. The route is absent in production.                            |

## Implemented in Phase 3.3

| Method and path                   | Result                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/api/auth/csrf`              | Issues a CSRF token bound to the pre-auth or authenticated session.                                                                               |
| POST `/api/auth/login`            | Strict identifier and password. Returns minimal Patient identity and session timing, or generic authentication, rate, MFA or availability errors. |
| GET `/api/auth/me`                | Returns the authenticated Patient summary and idle/absolute deadlines without touching activity.                                                  |
| POST `/api/auth/session/continue` | Empty object. Extends idle time on an existing valid Patient session.                                                                             |
| POST `/api/auth/logout`           | Empty object. Destroys the stored session, clears the cookie and returns HTTP 204.                                                                |

The switch is LOGIN_ENABLED. Session writes require a matching CSRF header and approved origin where supplied. The cookie is rotated at sign-in. Auth endpoints return no-store.

## Phase 3.4 pilot

The Phase 3.4 loopback pilot adds `GET /api/auth/mfa/status` and `POST /api/auth/mfa/{enrollment/start,enrollment/confirm,verify,recovery,recovery/regenerate}`. Administrator-only routes include `GET /api/auth/staff/{accounts,audit,invitations}`, `POST /api/auth/staff/accounts/{suspend,reactivate}`, and `POST /api/auth/staff/invitations`, `/regenerate`, and `/revoke`. Creating or regenerating an invitation requires Administrator MFA verified within the preceding five minutes; localhost password-only reauthentication is not accepted for those operations. The create and regenerate responses return the one-time link only to the authorized Administrator, while the list returns metadata only. `POST /api/auth/staff/invitations/accept` requires the invitation token, chosen password and a session-bound CSRF token. See [Doctor invitations](DOCTOR_INVITATIONS.md) and [Staff authentication](STAFF_AUTHENTICATION.md).

## Phase 3.5

Recovery uses `GET /api/auth/recovery/status` and `POST /api/auth/recovery/{request,check,email-check,reset}`. Development delivery is exposed to the owning context only. Authenticated account security uses `GET /api/auth/security/{activity,sessions}`, `POST /api/auth/security/{password,sign-out-all,sessions/revoke,contact/request,contact/confirm}`, and staff `POST /api/auth/mfa/replace/{start,confirm}`. All writes require existing CSRF and origin controls.

Registration, invitation acceptance, password changes, and resets require passwords of at least eight characters with a letter and a number. Patient and Doctor passwords also require an uppercase letter. The authenticated account role determines the rule for a signed-in password change. [Authentication security requirements](AUTH_SECURITY_REQUIREMENTS.md)

## Phase 3.6 guardian API

Under `/api/auth`:

- `GET /patient/profiles` lists selectable profiles. `GET /patient/profiles/:id` rechecks scope and returns minimal administrative identity. `POST /patient/profiles/:id/select` validates and audits selection.
- `GET /patient/guardian-relationships` lists the signed-in account's requests and current status. `POST /patient/guardian-relationships` submits a new synthetic dependent request using a client-generated submission UUID.
- `GET /admin/guardian-relationships` lists scoped synthetic requests, with status, search and cursor filters. `GET /admin/guardian-relationships/:id` returns the authorized review projection.
- `POST /admin/guardian-relationships/:id/approve`, `/reject` and `/revoke` apply audited conditional state changes. Sensitive contact and clinical fields are excluded.
- `GET /doctor/profile` returns the authenticated Doctor's own professional projection or null when no profile exists.

## Adult-account-first enrollment

New `POST /register` requests use adult self-registration. Existing session-bound Guardian drafts can still complete verified activation before their recorded expiry. After activation, use authenticated Child Appointments intake and staff review for minor registration. [Scope compatibility and workflows](CHILD_APPOINTMENTS_REFINEMENT.md)
