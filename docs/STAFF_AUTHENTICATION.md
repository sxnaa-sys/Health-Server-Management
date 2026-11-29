# Staff authentication pilot

Phase 3.4 adds an opt-in pilot for the first Administrator and invited Doctors using the existing MongoDB session, CSRF, Argon2id, and rate-limiting modules. Staff HTTP routes require the pilot switch and a dedicated development database on a loopback MongoDB replica set. The application keeps existing Patient behavior and runs with the pilot disabled by default.

## Run the pilot

1. Use a disposable local replica set and synthetic identities. In the ignored `server/.env`, use `NODE_ENV=development`, `MONGODB_URI=mongodb://127.0.0.1:27485/?replicaSet=manitoTest`, `MONGODB_DB_NAME=manito_health_registration_dev`, and `CLIENT_URL=http://localhost:5174`. Adapt the port and replica-set name to your local instance.
2. Set `REGISTRATION_ENABLED=true`, `OTP_PROVIDER=simulation`, `LOGIN_ENABLED=true`, `STAFF_MFA_ENABLED=true`, and `STAFF_BOOTSTRAP_ALLOWED=false`. Generate five distinct values for `SESSION_SECRET`, `OTP_HMAC_SECRET`, `STAFF_MFA_ENCRYPTION_KEY`, `STAFF_RECOVERY_KEY`, and `STAFF_INVITATION_KEY`. Run the command below separately for each value, and keep the output private.

   ```sh
   node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('base64url'))"
   ```

3. Start the backend once to prepare indexes in this disposable namespace. Use the interactive command in [Administrator provisioning](ADMINISTRATOR_PROVISIONING.md), type `PROVISION`, and supply a username and password. Keep `ADMIN_LOCAL_PASSWORD_LOGIN=false` for an Administrator who will enroll MFA.
4. At `http://localhost:5174/login`, sign in with the bootstrap username and password. Generate a QR code, add it to a TOTP authenticator, and confirm the current code. Save the displayed recovery codes privately, acknowledge saving them, and continue to the Administrator dashboard.
5. Create a Doctor invitation within five minutes of MFA and copy the link. Open it in a fresh browser context and submit a distinct synthetic password. Enroll a separate authenticator entry and save the Doctor's own recovery codes. Sign out then sign back in with a fresh authenticator code. A code accepted in the previous 30-second step cannot be reused.
6. Check `http://localhost:5000/api/health` and `http://localhost:5000/api/ready` for process and MongoDB readiness. An expired staff challenge requires a fresh password sign-in.

Staff sessions have a 15-minute idle timeout with a two-minute warning and an eight-hour default absolute deadline. Password verification creates a five-minute restricted context. Its database nonce binds setup to one current context and is atomically consumed after verification. The server regenerates the opaque session and CSRF token after MFA. Staff pilot identity lookup by email does not record verified contact ownership.

Optional settings set the MFA key version, challenge and enrollment deadlines, per-account MFA attempt cap, and invitation lifetime. Their defaults are listed in `server/.env.example`. Changing the active key version without migration prevents decryption of records written with the old key.
