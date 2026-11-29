# Email verification

The Patient pilot verifies an existing or new synthetic email through an explicit contact request with the current password. A browser-bound link has a random 256-bit token, a purpose-specific HMAC digest, and an expiry. The fragment is removed from browser history on opening. The confirmation commits the verified contact and simulation provenance atomically. The account must sign in again. Production login excludes simulated verification provenance.
