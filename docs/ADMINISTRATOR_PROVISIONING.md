# Administrator provisioning

The first Administrator is created manually against the active Atlas database `manito_health`. The application user is `manito_health_app`; it has `readWrite` on that database. The bootstrap command verifies database role, topology, and all 95 required indexes before accepting input. It does not create default credentials.

From the repository root, use a private interactive terminal:

```sh
npm run defense:admin
```

Type `PROVISION`, enter a username, then enter and confirm a password at the hidden prompts. Passwords require at least eight characters with a letter and a number. The new account begins pending MFA setup and must enroll TOTP. Do not put the password, recovery codes, or authenticator secret in a file or command argument.

The command scopes `STAFF_BOOTSTRAP_ALLOWED=true` to that invocation only. It does not change `server/.env`. After enrollment, confirm bootstrap remains disabled in the environment. The command refuses to provision another initial Administrator when one already exists.

Public deployment, external staff recovery, and live message delivery remain deferred. OTP and notifications remain simulated.
