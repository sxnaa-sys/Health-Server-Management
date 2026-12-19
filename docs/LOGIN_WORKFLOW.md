# Login workflow

Patient login and staff authentication use server-side sessions, role checks, verified-account policy, and scoped authorization. The only application database is Atlas `manito_health`, accessed by `manito_health_app`. Automated login tests never use that URI; they create isolated databases on the dedicated loopback test replica set.

Run login and session coverage with:

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
```

Use the replica set's loopback port. OTP remains simulated and actual SMS delivery is disabled. Do not configure `manito_health_registration_dev` or source a retired staff-local environment file.
