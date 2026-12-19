# Development OTP testing

Registration OTP is simulation-only. Automated registration and authentication coverage runs against isolated loopback MongoDB test databases; it does not use Atlas `manito_health` or create demonstration records in the application database.

Start the dedicated `manitoTest` replica set, then run:

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
```

Use the configured loopback port. The tests cover OTP issuance, throttling, retries, expiry, concurrent consumption, replay rejection, and account activation. Simulated codes remain in the guarded test/browser workflow; actual SMS delivery is disabled. Do not configure a legacy registration database or place test settings in `server/.env`.
