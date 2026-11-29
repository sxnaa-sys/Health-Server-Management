# Email delivery

The loopback pilot uses an explicit simulation adapter. Its bounded in-memory outbox expires messages and releases simulated links only to the browser session that initiated them. Verification and recovery use distinct token purposes. The adapter sends no email. Production email needs an approved sender, provider, credentials, abuse controls, and verified delivery before enabling a live implementation.
