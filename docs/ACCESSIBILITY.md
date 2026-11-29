# Accessibility foundation

Target WCAG 2.2 Level AA practices. Phase 2.1 verifies selected combinations and interactions. A broader conformance review remains scheduled for Phase 2.8.

## Calculated contrast

| Foreground and background                      |                             Ratio |
| ---------------------------------------------- | --------------------------------: |
| Main text on white                             |                           17.85:1 |
| Muted text on the main background              |                            7.24:1 |
| Secondary text on white                        |                            4.76:1 |
| White on interactive teal                      |                            5.47:1 |
| White on dark teal                             |                            9.48:1 |
| Light teal copy on dark teal                   |                            9.09:1 |
| Selected tint on dark teal                     |                            8.41:1 |
| Interactive teal link on white                 |                            5.47:1 |
| Focus on the page background                   |                            5.23:1 |
| Control border on white                        |                            4.76:1 |
| Success, warning, danger and info status pairs | 8.30:1, 8.15:1, 8.20:1 and 8.49:1 |

## Interaction and verification

- Use semantic headings and a skip link. Use a visible focus outline and native selection controls. Communicate status using icons and text, with live announcements on the welcome screen.
- Give meaningful symbol-only instances accessible names. Hide decorative copies and let visible wordmark text name the header link.
- Keep important controls about 44 px high, allow long translations to wrap, preserve browser zoom, and keep focus and selection independent of animation.
- Disable the logo entrance and preview motion sample when reduced motion is requested. Keep the initial content and status names available during loading.
- Browser verification covered Firefox at negotiated mobile, tablet and desktop viewports. Screen-reader and broader device and browser testing remain for the accessibility review.

## Phase 2.2 components

Inputs associate labels, guidance and supplied errors. Native radios, selects and switches retain keyboard behavior. Buttons preserve their accessible name while loading. Data tables use captions, sortable header state and a keyboard-focusable horizontal scroll region. Radix dialogs trap focus and restore it after dismissal. Destructive confirmation focuses Cancel first. Calendar navigation keeps disabled, today and selected dates distinguishable. Status and feedback components include text and may include icons. Spinner motion and transition durations honor the reduced-motion preference.

Behavior tests cover native associations, keyboard radio selection, tooltip focus, calendar selection, dialog dismissal and focus restoration, and live announcements. Cross-browser assistive technology testing remains for the later accessibility review.

Firefox verified both languages at 320, 375, 390, 768, 1024, 1280, 1440 and 1920 px widths. It also verified the table's local scroll area, mobile calendar and row-menu positioning, and keyboard dialog dismissal and return focus. A 200% root text-size test passed at 768 px. With reduced motion enabled, component transitions and spinner animation were disabled.

## Phase 2.3 landing experience

The public page has a skip link, distinct landmarks, one primary heading, named section anchors, focus indicators, and native FAQ controls. The mobile drawer supports Escape, transfers focus on section navigation, and closes at desktop width. Informational dialogs restore focus to the invoking action or the visible brand link. FAQ movement and button transitions respect reduced motion. Firefox verified both languages across the eight requested widths and 200% root text size at tablet width. Screen-reader and cross-browser conformance testing remain open.

Calculated landing-page contrast was 17.12:1 for the hero heading, 7.27:1 for muted copy on the hero surface, 5.25:1 for interactive teal on light teal, and 9.48:1 for white text in the footer.

## Phase 2.4

Auth pages use native labels, date entry, visible focus, password visibility, associated validation text, and an in-form registration progress indicator. Legal drafts can be read in accessible dialogs without losing the draft. OTP uses a single labeled control for paste and keyboard edit. Disabled production forms have an explanatory notice. Firefox verified the login at eight widths in both languages and exercised validation focus, password visibility, and the 320 px registration, address and OTP layouts. Assistive technology conformance remains an independent review.

## Phase 2.5

The portal provides a skip link, labeled menu and icon controls, active link indication, keyboard-operable search and mobile drawer, and scrollable tables. The bar chart has a textual data table and uses distinct fills. The donut legend carries labels, counts and percentages. Chart animation is disabled. Full assistive-technology conformance remains open.

## Phase 2.6 Doctor preview

The doctor preview uses the shared portal navigation, keyboard-accessible drawer and search, semantic timeline, schedule agenda, table headers, labeled note fields and dialogs. Statuses use text, and the scrollable appointment table has a keyboard-focusable named region. Screen-reader conformance requires independent review.

Firefox checked the Doctor dashboard, daily schedule, patient directory and consultation form in both languages at eight viewport sizes from 320 × 568 to 1920 × 1080 without page-level horizontal overflow. The mobile navigation drawer closed on Escape and restored focus. The browser recognized reduced-motion preference and applied a zero-duration motion token. Checked token pairs for primary and muted text, primary actions and status badges met a 4.5:1 text contrast ratio. Screen-reader and other-browser testing remain open.

## Phase 2.7 Patient preview

The Patient preview uses a skip link, semantic landmarks, visible active navigation, native profile selectors, labeled booking fields, modal focus management and reduced-motion tokens. Mobile tabs reserve safe-area space and have full-text labels.

Firefox verified the Patient dashboard, booking, records and profile in English and Filipino at ten viewport sizes from 320 × 568 to 1920 × 1080. The dashboard reflowed at 200% Firefox zoom. The mobile tabs had at least 44 px of height, and the workspace recognized reduced-motion preference. Screen-reader, other-browser and older-adult usability reviews remain open.

## Phase 2.8 frontend audit

Phase 2.8 fixes footer link contrast, menu accessible names, route focus, and narrow chart and table containment. See the [accessibility audit](ACCESSIBILITY_AUDIT.md) for measured coverage and open items.
