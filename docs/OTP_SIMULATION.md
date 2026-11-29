# OTP simulation

The development adapter generates a six-digit challenge in memory. It expires after five minutes, permits a resend after 60 seconds, and locks after five incorrect attempts. Resend invalidates the previous code. Timers use timestamps and the verification page clears its interval on unmount. The code is displayed in a development-only note. One labeled numeric text input supports paste, editing, and one-time-code autocomplete.

Registration uses a masked Philippine mobile destination. Recovery accepts a syntactically valid email or mobile identifier, shows generic recovery copy, and demonstrates the corresponding channel. Recovery verification opens a temporary, in-memory reset preview. The reset preview expires after five minutes and is cleared on successful use or exit. No email or SMS provider is called.

The auth showcase links to synthetic sign-in, recovery and reset failure scenarios. Those flags carry no account or contact data.

Production has no simulator or developer lookup. Phase 3 must replace the adapter with server-enforced expiry, attempt and resend controls, secure challenge storage, replay prevention, and verified contact ownership.

## Known issue

The user reported that the Phase 2.4 simulation displays “The code does not match.” The report remains unresolved. Phase 2.6 leaves OTP validation in place and uses an independent development-only Doctor workspace.

Phase 2.7 also uses an independent development-only workspace. The reported mismatch remains open, and the Patient preview retains the existing OTP validation behavior.

Phase 2.8 extended the registration regression to reject an incorrect code before accepting the generated synthetic code. The formerly reported rejection of a matching code was not reproduced in this test. The original report remains open. OTP validation and attempt limits remain in place.

## Phase 3.1

Phase 3.1 created a separate backend simulation foundation. Frontend verification still uses its Phase 2.4 demo adapter. The historical matching-code report remains open for Phase 3.2.
