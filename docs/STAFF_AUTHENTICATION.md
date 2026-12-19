# Staff authentication

Staff accounts use the shared authentication services, scoped authorization, and MFA controls. The active application uses Atlas database `manito_health` through `manito_health_app`. There is no separate staff-local environment or local application database configuration.

Use isolated synthetic integration coverage with the dedicated loopback `manitoTest` replica set:

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
```

Automated tests create disposable namespaces and do not use the application URI. Staff secrets remain separate from session and OTP keys. Keep MFA enabled, OTP simulated, and bootstrap disabled except during the explicitly invoked first-Administrator command. Public deployment and live delivery remain deferred.
