# Authentication testing guide

The private application environment is `server/.env` and targets Atlas `manito_health`. Never point automated tests at that database. MongoDB integration and browser runners construct their own disposable database names on the dedicated loopback-only `manitoTest` replica set and remove application database settings from test subprocesses.

Run workspace unit tests:

```sh
npm test
```

Run isolated MongoDB integration tests and browser regressions after starting the dedicated local replica set:

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
npm run build
MANITO_TEST_MONGO_PORT=27563 npm run test:records:browser
```

Use your replica set's loopback port in place of `27563`. Do not source an application environment file into test commands. The test suites use synthetic identities, OTP simulation, and SMS simulation; they make no real SMS requests.
