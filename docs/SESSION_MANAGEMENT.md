# Session management

Express-session and connect-mongo use the existing Mongoose MongoClient and store only server-side session state. The cookie contains an opaque signed identifier with HttpOnly, SameSite=Lax, path /, no Domain, no persistent lifetime and Secure in production. Forwarded headers are untrusted by default. Configure an actual TLS terminator and narrow proxy trust before production login.

Session issuance and privilege elevation use regeneration. The saved payload includes the account ID, security version, authenticated time, last activity, absolute expiration and staff MFA time when applicable. CSRF context stays server-side. Authentication loads current account state with a minimal database projection and rejects stale versions, suspension, missing staff MFA and database failures.

Only routes explicitly marked as qualifying interactions touch idle activity. Polling and the current-account route do not qualify. Fifteen-minute staff and thirty-minute patient idle deadlines are independent of provisional eight-hour and twelve-hour absolute deadlines. Mongo TTL is cleanup, while logical deadlines are enforced on every protected request. Successful issuance writes an audit event when used with a server request ID and destroys the issued session if audit storage fails.

Account-wide revocation uses an atomic security-version compare-and-increment. Future password reset and suspension operations must update the account and revoke sessions together. Revoked session rows can remain until TTL cleanup. Phase 3.3 implements sign-out, the Patient warning five minutes before the effective deadline, and explicit continuation. A conditional update touches only an existing valid session, preserving the absolute deadline and preventing recreation of a destroyed session.

## Phase 3.5

Phase 3.5 adds structured session payloads and per-session opaque references. Older serialized sessions are readable and can be revoked as a group. Individual revocation writes a marker kept until normal TTL cleanup to prevent an in-flight write from reviving the session.
