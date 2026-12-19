# Guardian-assisted registration

Guardian workflows use server-derived principals, verified registration, explicit relationship state, and scoped authorization. Pending relationships grant no dependent profile, appointment, or clinical access. Relationship review and revocation are checked at the service boundary.

Verify the synthetic workflow with the isolated loopback test suite:

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
```

The runner uses disposable test database namespaces and simulated OTP; it does not write to Atlas `manito_health` or deliver SMS/email externally. Do not use the retired `manito_health_registration_dev` database or a separate staff-local environment.
