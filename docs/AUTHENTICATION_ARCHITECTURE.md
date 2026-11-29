# Authentication architecture

Phase 3.1 adds backend foundations under `server/src/auth`. Express still serves health and readiness independently. Mongoose owns the single Atlas connection. The Express session store reuses its MongoClient. Policy, validation, models, storage, request protection, password hashing, rate counters, verification providers and audit writes have separate responsibilities. Existing React previews remain independent and development-only.

Authentication middleware builds a server-side principal from current account data. Phase 3.2 implements public enrollment. Phase 3.3 implements Patient login, current-account restoration, session continuation and logout. Resource-level access, recovery, invitation and staff MFA remain future work.

`createVerificationRuntime` takes validated provider configuration and an explicit local delivery callback or injected HTTP transport. The app does not register a route that invokes the provider. A separate index inspector lists metadata read-only. The additive index installer is exercised on isolated MongoDB.

Startup needs no action for the current local preview. For future integration, generate separate secrets with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` and place them in the ignored server environment file. Run the command separately for the session and OTP secrets. Keep `OTP_PROVIDER=disabled` until the relevant workflow and test context are approved. Deployment uses an exact HTTPS origin and secure cookies. Proxy trust must match the actual terminator.
