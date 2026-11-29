# Patient login and logout

Phase 3.3 enables registered, activated Patient accounts with approved mobile verification to sign in. Use the normalized mobile number or an independently verified email. Registration currently leaves optional email unverified. The server checks Argon2id, determines the role, applies identifier, IP and account limits, and regenerates the server-side session and CSRF context after success. Correct staff credentials return MFA_REQUIRED. Staff login and MFA enrollment remain pending.

## Test locally

1. In the ignored `server/.env`, set `LOGIN_ENABLED=true`, `REGISTRATION_ENABLED=true`, `OTP_PROVIDER=simulation`, `NODE_ENV=development`, `MONGODB_DB_NAME=manito_health_registration_dev` and `CLIENT_URL=http://localhost:5173`. Use a dedicated development replica-set MongoDB URI and separate, strong `SESSION_SECRET` and `OTP_HMAC_SECRET` values. Keep the browser origin consistent with CLIENT_URL.
2. Run `npm run dev`. Check `http://localhost:5000/api/health` and `http://localhost:5000/api/ready`. Open `http://localhost:5173/register`, use synthetic inputs and complete the development OTP. No text message is sent.
3. Sign in at `http://localhost:5173/login` using the registered mobile and password. Visit `/patient/dashboard`, reload the page and check the server-provided identity. Open another tab, then sign out in the first and try Back. Both contexts should require sign-in.
4. For idle timeout verification, leave the session inactive for 25 minutes. Continue before 30 minutes to renew its idle deadline, or let it expire and sign in again. The absolute deadline is independent. Requests that restore account state do not refresh idle activity.

The production login switch defaults to false. Production requires working HTTPS, the approved database, real verification provenance and deployment review. If logout cannot be confirmed, the interface clears the protected content and offers a retry. A subsequent reload can restore a session that the server could not revoke.

## Troubleshooting

- For an invalid-credentials response, use the mobile entered during registration, including a valid Philippine prefix, and the original password. Optional email works only after independent verification.
- If registration is still pending, complete OTP verification first. If an active account was suspended or its verification provenance is ineligible for the current database, ask the project administrator to review its status through the approved process.
- If sign-in works but reload loses the session, verify the browser uses the exact CLIENT_URL and can accept the HttpOnly session cookie. Plain HTTP local development uses the development cookie defaults. HTTPS production requires Secure cookies and correct proxy configuration.
- The real sign-in page is `/login`; the real dashboard is `/patient/dashboard`. Development fixture pages under `/dev` and the explicit login preview are independent of actual authentication.
