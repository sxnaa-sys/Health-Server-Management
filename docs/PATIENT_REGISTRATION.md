# Patient registration

The public registration form at `/register` calls the backend when Phase 3.2 is explicitly configured. It keeps the existing adult and guardian step layout. An adult self-registers for an account and their own patient profile. An adult guardian registers with their own contact and credentials, and submits a separately reviewed request for a minor. Both paths require a Philippine mobile number and separate Privacy Notice and Terms acknowledgments. Email is optional and remains unverified. Names accept appropriate Unicode letters, apostrophes, hyphens and spaces. Birth dates use the Manila calendar.

The server validates all form fields, geographic relationships, legal versions, date and age rules, and the shared 15–128-character passphrase policy. A synthetic catalog is available only for explicitly enabled development simulation. Live enrollment requires an independently approved geographic catalog and institutional approval of the legal content and eligibility rules.

The service hashes the password before putting an enrollment in `pending_registrations`. This temporary collection reserves normalized identifiers and binds data to the opaque HttpOnly pre-auth session. Enrollment lifetime is provisionally 24 hours. Retry uses the submission UUID and owning browser context. TTL cleanup is asynchronous. The service checks logical expiry immediately and never applies TTL to users or patient profiles.

OTP consumption creates server-side proof. A MongoDB transaction serializes activation and creates the account, profile, review request where applicable, and audit events. An activation retry can use the same consumed challenge receipt while it remains available. A completed enrollment keeps a limited receipt and clears the pending payload and password hash. Completion establishes no authenticated session. An incorrectly entered number can be corrected by explicitly restarting registration. Restart clears the owned pending draft, rotates the pre-auth cookie and requires reentry.

See [Development OTP testing](DEVELOPMENT_OTP_TESTING.md) for setup and [Verification](OTP_VERIFICATION.md) for expiry, resend and provider handling.
