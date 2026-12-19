# Password recovery

Recovery uses verified contact policy, restricted single-use proof, session revocation, Argon2id password storage, and audit events. Live delivery remains disabled; development coverage uses simulation. Do not enable an additional database or a local application fallback for recovery tests.

Run the isolated authentication suite against the dedicated loopback `manitoTest` replica set:

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
```

The suite uses synthetic identities and isolated database namespaces. It does not write recovery data to Atlas `manito_health` or send email/SMS through an external provider. Institutional recovery policy and live delivery require separate approval.
