# Restricted SMS simulation demonstration

Use the dedicated single-node loopback `manitoTest` replica set and a port reserved for tests. Port `27559` was verified for this repository. This harness requires test mode, confirms the topology, creates its own randomized synthetic namespace, seeds fictional actors and appointments using existing services and drops only that verified namespace on exit. The default MongoDB and Phase 5 acceptance ports are rejected. No application environment file or messaging credential is required.

```bash
NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 \
  node server/test/notification-foundation.integration.js --delivery-demo
```

The eight JSON previews use a controlled clock. They provide a simulated outcome, synthetic references, recipient classification, masked destination, predefined plain text, Manila appointment time, UTC processing times, attempt number and limit, and applicable retry time or sanitized reason. All are synthetic records.

| Scenario                       | Expected fixture result                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| A. Successful simulation       | A single attempt and receipt, with a terminal simulated success.                                       |
| B. Temporary failure and retry | The first attempt fails. At 60 seconds the second attempt succeeds and both histories survive.         |
| C. Permanent failure           | Explicit failure and no next eligible time.                                                            |
| D. Exhaustion                  | Three retryable failures with 60- and 300-second delays, then terminal failure with no fourth attempt. |
| E. Guardian revocation         | Suppression before provider execution and no receipt.                                                  |
| F. Contact replacement         | The existing attempt closes suppressed and the destination is never redirected.                        |
| G. Interrupted processing      | An expired attempt is taken over under a new claim without adding an attempt.                          |
| H. Durable receipt recovery    | A committed receipt survives settlement failure and is reconciled without a duplicate execution.       |

Additional assertions cover denied, withdrawn and missing consent, unknown outcome, cancelled and replaced appointments, terminal-state and lease enforcement, bounded batches and audited rollback. The script output is for local inspection only. It opens no public endpoint and cannot deliver to a phone. [Human acceptance](PHASE_7_2_MANUAL_ACCEPTANCE.md)

## Phase 7.3 appointment event demonstration

From the repository root, use an independently verified disposable loopback replica set. The fixture validates the single `manitoTest` primary before the database setup and installs indexes in its own random test namespace.

```sh
NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 \
  node server/test/appointment-management.integration.js --event-demo
```

The demonstration checks scoped trigger capture, all four event types, English and Filipino previews, a pending submission and withdrawals, the original Guardian, missing and withdrawn permission, capture rollback, interrupted materialization, explicit due retry, supersession, request replay and immutable receipt recovery. Output reports simulated status and a masked fixture destination. The guard blocks external Fetch and HTTPS traffic and permits only loopback HTTP for the test application. [Executed results](PHASE_7_3_VERIFICATION.md)

## Phase 7.4 controlled clock

```sh
NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 \
  node server/test/appointment-management.integration.js --reminder-demo
```

The disposable fixture verifies the single-node loopback topology and installs the approved plans only inside a fresh test database. The clock advances within the synthetic process. One worker timer fires automatically as the clock reaches the 24-hour due boundary. Further cycles exercise both offsets, late planning, due and exclusive expiry boundaries, supervision and review, missed-window cleanup, restart, cancellation and rescheduling, authorization, automatic retries, concurrent workers and receipt reconciliation. Output includes sanitized state counts and detected external transport attempts. [Executed evidence](PHASE_7_4_VERIFICATION.md)

## Phase 7.5 Administrator, Patient and Guardian journeys

```sh
NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 \
  node server/test/appointment-management.integration.js --management-demo
```

With the same isolated runner, set `MANITO_RECORD_BROWSER=1` to run Chromium journeys after building the frontend. The fixture creates a disposable randomized namespace on the verified loopback replica, activates the Phase 7.5 UI and configures synthetic notification simulation only. It demonstrates SMS-independent notices, no historical backfill, scoped read state, Guardian revocation, permission and contact handling, protected preview, concurrent recovery, and due reminder visibility. The fixture records blocked outbound transport count. [Executed results](PHASE_7_5_VERIFICATION.md)

## Phase 7.6 consolidated demonstration

```sh
MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --notification-demonstration
```

The guarded runner checks the actual single-node loopback topology before starting the four notification fixture groups for foundation and delivery, appointment events, reminder scheduling, and notification management. Each uses a disposable isolated namespace. Transport guards record outbound counts. Add `--records-browser` after building to run the independently reset Administrator, Patient and Guardian portal journey. [Executed verification](PHASE_7_6_VERIFICATION.md)
