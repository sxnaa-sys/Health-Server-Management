# Known frontend issues

| Priority             | Item                                                                     | Status                                                                                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 3 prerequisite | Previously reported OTP mismatch                                         | A deliberately incorrect code reproduced the error. The current generated synthetic code passed in the registration regression test. The originally reported rejection of a matching code was not reproduced under that test. The report stays open pending reproduction details and the Phase 3 verification design. |
| High for production  | Authentication, record authorization and clinical persistence            | Outside Phase 2.8. The portal previews use synthetic service boundaries. Production role and object-level security belong to future approved work.                                                                                                                                                                    |
| Medium               | Assistive technology and browser coverage                                | Firefox verification and axe scans cover selected behaviors. Screen-reader device tests, Chromium, WebKit, physical devices and RHU usability sessions remain pending.                                                                                                                                                |
| Medium               | Approved facility photo, public contact data, and institutional policies | The photo placeholder stays in use. Confirm official contact, guardian, release, scheduling and communications policies with the RHU.                                                                                                                                                                                 |
| Low                  | Existing build warnings                                                  | Rollup reports two Zod annotation warnings. Build completes successfully.                                                                                                                                                                                                                                             |

See [OTP simulation](OTP_SIMULATION.md) and [Phase 3 readiness](PHASE_3_READINESS.md).

## Phase 3.1

The backend OTP foundation passes isolated atomicity, expiry and binding tests. The earlier client mismatch is unresolved. No live verification delivery was tested. A maintained password blocklist and deployment TLS/proxy policy remain future prerequisites.

## Phase 3.2 registration follow-up

The server-backed flow passed incorrect-code rejection and current-code acceptance after refresh. The earlier unexplained preview mismatch was not independently reproduced. Live delivery, production PSGC source approval, legal approval, compromised-password screening and production activation remain pending. Contact correction uses a deliberate restart. The simulator code itself is process-local, so a backend restart can require resend.

Phase 3.3 limits live portal functionality to Patient identity and session controls. Staff setup and MFA, recovery, guardian approval, clinical resource access and production deployment review remain pending. A logout request that cannot reach the server requires an explicit retry.

## Phase 3.4 pilot

The staff pilot is restricted to a disposable loopback replica set. Production contact verification and delivery, key rotation operations, expanded profile settings, and comprehensive deployment acceptance checks remain pending.

## Phase 3.5

Live recovery delivery, verified staff contact recovery, and institutional lost-authenticator recovery require separate acceptance and approval. The loopback pilot applies to synthetic Patient contacts only.
