# Registration flow

Adults can select self-registration. Parents or guardians can select registration for a minor. The patient role is the only public enrollment path.

1. Personal details include required first and last names and birthdate, with optional middle name and suffix. Names support Unicode and ordinary punctuation.
2. Contact and residence require a Philippine mobile number plus province or independent area, city or municipality, and barangay. Email and detailed address are optional.
3. Account security requires a password and exact confirmation.
4. Review groups patient, guardian when applicable, masked contact, address, and configured-password status. Each editable section returns to review after validation. Separate unchecked privacy and terms acknowledgments are required. Read legal drafts in dialogs without losing the draft.
5. Verification uses a separate in-memory challenge. The demo clears the earlier form when opening verification, and completion confirms that no account was created.

Drafts are component state. In-app return to home and returning to the path choice warn before discarding edits. Reloading or leaving the app clears the draft. The OTP challenge and recovery state are also held only in memory. Legal document versions are declared in code without storing acceptance records.

Birthdays are calendar dates validated against the current Manila date. The provisional threshold is 18. A February 29 birthday crosses the threshold on March 1 in a non-leap year. Eligibility details require RHU and legal approval.
