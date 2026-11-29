# Phase 3.7 authentication testing guide

Use a disposable loopback MongoDB replica set, synthetic identities, a private browser profile, and the ignored `server/.env.staff-local`. Follow the environment and key setup in [Staff authentication](STAFF_AUTHENTICATION.md) and [Administrator provisioning](ADMINISTRATOR_PROVISIONING.md). Keep each secret distinct. Set `STAFF_BOOTSTRAP_ALLOWED=false` in the file and set `ADMIN_LOCAL_PASSWORD_LOGIN=false` to test MFA for both staff roles. Use `CLIENT_URL=http://localhost:5174` for the commands below. Set `PASSWORD_RECOVERY_ENABLED=true` and `GUARDIAN_REVIEW_ENABLED=true` for their local simulations. Use the [password recovery setup](PASSWORD_RECOVERY.md) for optional email simulation.

From the repository root, start these in separate terminals. Set `PORT=5000` in the pilot file to use Vite's default proxy target.

```sh
bash -c 'set -a; source server/.env.staff-local && npm run dev:server'
PORT=5000 npm run dev -w client -- --port 5174 --strictPort
```

Check `http://localhost:5000/api/health` and `http://localhost:5000/api/ready`. Both should return 200 when the server and database are ready.

1. From a third terminal run the command below. At the interactive prompt type `PROVISION`, choose a synthetic Administrator username, enter your password privately, and confirm it. Keep the bootstrap flag disabled in the file after provisioning.

   ```sh
   bash -c 'set -a; source server/.env.staff-local && STAFF_BOOTSTRAP_ALLOWED=true npm run admin:create'
   ```

2. Open `http://localhost:5174/login`. Sign in as Administrator. Generate the setup QR, scan it in an authenticator app, and enter its current code. For manual entry, choose a time-based account and enter the displayed setup key with six digits and a 30-second period if asked. Store recovery codes privately and acknowledge them. The dashboard is at `/admin/dashboard`.
3. Select **Doctors** then **Add Doctor** within five minutes of MFA. Create a synthetic Doctor and open the invitation in a separate browser profile. Enter and confirm a distinct passphrase of at least 15 characters and enroll a separate authenticator entry. Sign in with the assigned username at `/login`, using a fresh 30-second code, and confirm `/doctor/dashboard` survives reload. See [Doctor invitations](DOCTOR_INVITATIONS.md).
4. In a third browser profile open `/register`, register a fictional adult with a synthetic Philippine mobile number, and use the development delivery shown within that browser context. Test both incorrect and current codes, then sign in and verify `/patient/dashboard`. See [Development OTP testing](DEVELOPMENT_OTP_TESTING.md).
5. Register a fictional guardian and dependent or use **My Family** to add a dependent. In the Administrator profile open **Guardian Requests** and approve specific scopes. Switch profiles as the guardian. Revoke authorization as Administrator, return to the guardian profile, and confirm the dependent becomes unavailable. See [Guardian registration](GUARDIAN_REGISTRATION.md).
6. At `/forgot-password`, use the fictional Patient's verified mobile or a verified email with optional email simulation. Select **View development delivery** in that same context and follow the verification and reset flow. Confirm a session open in another profile is revoked and the new password works. For controlled Administrator recovery, use [Administrator provisioning](ADMINISTRATOR_PROVISIONING.md). Staff recovery codes replace a second factor and require the staff password.
7. Sign out in each role and revisit its dashboard to verify redirection. To check staff idle expiry, leave the signed-in workspace without authenticated activity for 15 minutes and then revisit a protected page. Verify the warning and return to sign-in. Repeat in English and Filipino with keyboard navigation and a narrow viewport.

For automated coverage run `npm run test` and `MANITO_TEST_MONGO_PORT=27485 npm run test:integration`. The integration runner expects an already running, disposable loopback replica set named `manitoTest`. It uses synthetic fixtures and distinct test namespaces.
