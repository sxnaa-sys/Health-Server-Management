# Appointment notification preferences

Use Account Settings, then Notification Preferences. Displayed destination information is masked. The verified contact editor remains the existing account security workflow.

The synthetic pilot has one self-service permission for appointment SMS and reminders. An absent, invalid or withdrawn permission is ineligible. Grant requires a verified simulation destination, an affirmative confirmation and the disclosure identifier `APPOINTMENT_SMS_V1`. OTP verification, booking and Guardian profile switching do not grant notification permission. The English and Filipino disclosures in the interface describe simulation only.

The existing `notification_permissions` collection stores one account-wide projection using the recipient and SMS channel, with no Patient or event type in its scope. The existing logical scope index protects uniqueness. A signed contact binding ties permission to the normalized verified contact and its verification timestamp. A contact change requires affirmative permission again. Queued work retains its original binding. A canonical scope or consent marker retained on new work preserves self-service requirements when the interface is disabled. Older standalone synthetic permission fixtures continue to work in their established mode.

Grant and withdrawal write the account fence, current permission record and a minimal append-only audit in one transaction. Subsequent claim, execution and retry revalidate current consent and destination. A withdrawal that commits first blocks new execution. An already committed simulated receipt remains historical. Neither action changes inbox visibility, appointments or authentication.

English, Filipino or the application default can be selected for future messages. When no notification-specific override exists, the Patient portal synchronizes the supported display language for prospective delivery. English is the server fallback until a display language is available. Browser localization and committed message language remain separate. Persisted template language, retry text and receipts are preserved. Language changes are audited.
