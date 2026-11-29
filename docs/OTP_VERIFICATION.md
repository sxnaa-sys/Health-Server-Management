# OTP verification foundation

The backend service binds each challenge to purpose, subject and normalized destination with a keyed digest. Each attempt is reserved atomically before provider verification. Consumption is atomic and removes provider credentials associated with the one-time challenge. Expiration and cooldown use server time. Attempt throttling persists across resend. The simulator generates six ASCII digits with crypto.randomInt, preserves leading zeros and stores only an HMAC digest. Development simulation requires an explicit loopback configuration and injected delivery callback. It exposes no general HTTP display route.

Twilio Verify has a prepared server-side REST adapter for start and check. Provider start status is pending. Only approved check status can authorize the application to attempt consumption. Requests use bounded timeouts and redact provider errors. The adapter pins a recipient to one subject and purpose while a provider token may remain valid, since resends can reuse a provider code. Configure `TWILIO_VERIFY_TOKEN_WINDOW_SECONDS` at least as long as the actual provider token validity. Application validity stays five minutes. Verify configuration and Philippine test-number delivery in Phase 3.2 under explicit authorization. Appointment reminders retain their future Programmable Messaging channel.

The Phase 2.4 preview still generates a string challenge in the browser and retains it in the mounted auth layout. Resend replaces the challenge and preserves string-leading zeros. Navigating away clears the challenge by design. No spontaneous regeneration was found in the inspected path. The regression rejects a deliberately wrong code and accepts the current generated code. The original matching-code rejection remains open for Phase 3.2 integration.

[Twilio verification start](https://www.twilio.com/docs/verify/api/verification) · [Twilio verification check](https://www.twilio.com/docs/verify/api/verification-check)

## Phase 3.2 registration integration

The public form now uses the backend for challenge generation, resume, resend and check. Only the explicit preview link under `/dev/auth` continues the earlier in-browser demonstration. The original unexplained rejection of a matching code was never independently reproduced. The replacement path was tested end to end using a reload, an incorrect code and the current code. Regression coverage also checks leading zeros, language preservation and replacement of the visible code after resend.
