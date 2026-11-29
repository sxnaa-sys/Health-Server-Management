# Sensitive-action verification

The server verifies the current password at the point of action. Staff password changes, global sign-out and authenticator replacement additionally require a fresh TOTP. The accepted TOTP counter is written atomically with the version or enrollment update. Patient contact changes use a bounded pending context after reauthentication and require proof of the proposed contact. Protected writes require CSRF and use server-derived identity.
