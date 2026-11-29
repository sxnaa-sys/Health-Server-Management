# MFA recovery codes

Ten high-entropy recovery codes are displayed after enrollment, with copy, download and acknowledgment controls. The application keeps the plaintext codes only in screen memory. MongoDB stores account-bound HMAC digests. Successful recovery verification consumes the matching digest and the current password challenge atomically.

The security settings screen replaces all codes after current-password verification, an unused authenticator code and explicit confirmation. Lost-authenticator support and institutional recovery procedures remain pending. Keep the pilot restricted to disposable data.
