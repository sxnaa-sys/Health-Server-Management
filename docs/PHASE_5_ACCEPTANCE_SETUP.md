# Phase 5 guided acceptance setup

The prepared application is at [http://127.0.0.1:5175](http://127.0.0.1:5175). Use it **only for synthetic acceptance**. The run prepared at this checkpoint is **/tmp/manito-phase5-acceptance-GnxVmR**. A different machine or a fresh workspace needs its own run.

The acceptance launcher starts a dedicated MongoDB replica set on **127.0.0.1:27655** named **manitoPhase5Acceptance**. It uses a fresh private directory for each run. The existing staff pilot requires the database alias **manito_health_registration_dev**. This local replica set uses a different host, port and data directory from the configured Atlas application. The launcher checks the process identity before provisioning or serving. It does not load the application .env file. Registration and recovery use the local OTP simulator and send no SMS or email.

## Start, pause and prepare a fresh run

From the repository root, use the supported Node.js and npm versions. MongoDB server **mongod** must be installed and available on your local path. Ports **27655** and **5175** must be free for a new run.

```bash
npm ci
npm run build
node scripts/phase5-acceptance.mjs prepare
```

Copy the **Acceptance run** folder from the output. Start the backend and the built frontend together on one local origin.

```bash
ACCEPTANCE_RUN=/tmp/manito-phase5-acceptance-GnxVmR
node scripts/phase5-acceptance.mjs serve "$ACCEPTANCE_RUN"
```

Replace the example path when you prepared a different run. Express serves the same built frontend used by existing browser verification. A second Vite process is unnecessary. The terminal prints **Isolated Phase 5 acceptance** when the server is ready.

```bash
curl --fail http://127.0.0.1:5175/api/health
curl --fail http://127.0.0.1:5175/api/ready
```

To pause testing, stop the foreground server with **Ctrl+C**. Keep the replica set running to resume with **serve** and the same directory. For a fresh baseline, close the old browser contexts, stop the foreground server and then use the following commands.

```bash
node scripts/phase5-acceptance.mjs stop "$ACCEPTANCE_RUN"
node scripts/phase5-acceptance.mjs prepare
```

This creates fresh credentials, fixture IDs and Manila dates. The launcher retains the previous private directory and never drops a database during reset. After a code correction, rebuild, restart **serve** with the same run and retest the affected scenario. Prepare a fresh run only if the relevant data or dates need resetting.

## Local account access

Open **accounts.local.json** inside the printed run folder in your local editor. It contains temporary synthetic passwords and private authenticator seeds. Keep it and **runtime.local.json** out of chat, screenshots, source control and shared reports.

| Role key    | Identifier        | Normal sign-in                       | Starting fixtures                                                                                                                    |
| ----------- | ----------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| admin       | acceptance.admin  | Username, password and staff MFA     | Catalog, pending requests, Doctor profiles and Guardian review                                                                       |
| doctor      | acceptance.doctor | Username, password and staff MFA     | Synthetic Avery is verified, active and published. Includes an assignment, approved schedule, pending requests and a clinical grant. |
| otherDoctor | acceptance.second | Username, password and staff MFA     | Synthetic Rowan has an active staff account and an incomplete professional profile.                                                  |
| patient     | 09170001821       | Mobile number and temporary password | Synthetic Ellis enrolled with local OTP and has a released summary.                                                                  |
| guardian    | 09170001822       | Mobile number and temporary password | Synthetic Morgan has an approved Synthetic Harbor context and a revoked Synthetic Meadow context.                                    |

The staff authenticators were enrolled through the existing workflow. At sign-in, generate a current code in your local terminal.

```bash
node scripts/phase5-acceptance.mjs code "$ACCEPTANCE_RUN" admin
```

Use **doctor** or **otherDoctor** instead for another staff account. Wait for the next 30-second code if the current code was already used. Use separate browser profiles or private windows for simultaneous roles. If you test local Patient recovery, keep the resulting password change private and use the new value for subsequent logins.

## Fixture reference and troubleshooting

The account file also lists exact record paths and dates. **Synthetic staffed service** and **Synthetic unstaffed service** start published. **Synthetic private service** starts private. Avery’s schedule starts on the printed Manila date, includes recurring breaks and an exception with a restricted note, and has two pending requests. Ellis has a released synthetic consultation summary.

- If a port is busy, verify which acceptance run owns it before stopping anything. The command refuses a different MongoDB process. Leave unrelated processes alone.
- For a readiness message or empty calendar, check the local port, role and Manila date. Start a fresh run if the pending dates have elapsed.
- If accounts mix, use separate browser profiles. Keep the active Guardian context explicit when comparing directory views.
- If **prepare** stops early, the command prints the incomplete private run path. Stop only that verified replica set, then prepare again.

Use the [guided checklist](PHASE_5_MANUAL_ACCEPTANCE.md#guided-scenarios). Suggested order is **A, G, B, C, D, F, H, E, I, J, K, L, M, N**. Do G before B to see Rowan’s original incomplete profile. Use a distinct new request or fresh baseline for K. All human checks remain pending until the owner records the actual result.
