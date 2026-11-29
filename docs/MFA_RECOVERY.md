# Staff authenticator recovery

Staff with their current authenticator can replace it in the pilot. Authenticate with the current password and fresh TOTP, scan the replacement QR, and prove the new authenticator. The current authenticator remains valid while enrollment is pending. Confirmation rotates the encrypted credential and recovery codes in one audited transaction, then invalidates prior sessions.

The existing password plus one-time recovery-code login records security activity. A restricted lost-authenticator replacement requires an independently verified contact or an approved identity-assurance process. That workflow remains unavailable. A Doctor should contact an authorized RHU Administrator. Administrator recovery requires a separately approved system-owner procedure and independent identity verification. Neither path offers automatic MFA removal.
