# Password recovery

The Phase 3.5 pilot accepts a normalized Philippine mobile number or email and returns the same HTTP 202 response for eligible and ineligible requests. Only active Patients with previously verified eligible contacts receive proofs in the loopback pilot. The mobile challenge uses the existing verification runtime with six digits, five minutes, five attempts, 60-second resend protection, and account and IP throttles. Email uses a browser-bound, single-use simulated link when email simulation is enabled.

Successful proof opens a restricted context for ten minutes by default. It has no dashboard permissions. Password reset uses Argon2id and atomically updates the account security version with its audit record. Previous passwords, active sessions and outstanding authentication proofs become invalid. Sign in again with the replacement password.

## Test the pilot

1. Configure a disposable loopback replica set using [the existing local setup](STAFF_AUTHENTICATION.md). Enable `LOGIN_ENABLED=true`, `REGISTRATION_ENABLED=true`, `OTP_PROVIDER=simulation`, and `PASSWORD_RECOVERY_ENABLED=true` in the ignored server environment. Keep the database name `manito_health_registration_dev` and use the same local browser origin as CLIENT_URL.
2. For email simulation, set `AUTH_EMAIL_MODE=simulation` and generate a distinct 32-byte base64url `AUTH_EMAIL_KEY` using the same key generation command in the staff guide. `EMAIL_VERIFICATION_SECONDS` defaults to 900 and `RECOVERY_PROOF_SECONDS` to 600.
3. Run `npm run dev`. In the browser at `http://localhost:5173/register`, activate a fictional Patient through the registration OTP. Sign out if needed.
4. Open `http://localhost:5173/forgot-password`, submit the verified fictional mobile, and select **View development delivery** to see the code from the same browser context. Verify the code, enter and confirm the new passphrase, and sign in again.
5. To test email, first verify a fictional email under Patient **Settings**. Open the displayed simulated link in the same browser session, explicitly verify it, and sign in again. Request recovery for the email, open its simulation link through **View development delivery**, explicitly verify, and set a new password.

Staff password recovery and live provider rollout remain pending. The current recovery switch accepts only loopback simulation. The shared Twilio Verify runtime exists, while live recovery requires approved configuration and validation of enumeration-resistant delivery and provider behavior.
