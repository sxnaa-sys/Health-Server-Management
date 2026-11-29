# Internationalization review

English remains the default and fallback. The chosen language updates `<html lang>` and is the only app-wide stored UI preference. English and Filipino have 287 matching base translation leaves and 660 matching development translation leaves. The parity test compares key structure, nonempty values and interpolation names. Synthetic names, identifiers and clinician-entered text stay unchanged.

Shared date utilities distinguish date-only selection from UTC timestamps rendered in Manila time. Tests cover Manila midnight, calendar-day selection and Monday week boundaries. Existing Doctor drafts and Patient booking values retain their language-independent state during an interface language change. Production builds exclude development-only translation content.

The Firefox route review checks language and headings. Clinical and institutional terminology still requires RHU review with intended users.
