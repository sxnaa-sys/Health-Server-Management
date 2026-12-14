# Phase 8.5 manual acceptance preparation

Status is pending project-owner scheduling and approval. Use synthetic data on the dedicated loopback test environment with reporting explicitly enabled for the test runner. Use an enrolled synthetic Administrator and the existing MFA flow.

| Check                                                                                                      | Expected result                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open Admin Reports & Analytics using the navigation, direct link and refresh                               | The same protected overview opens. The reporting-disabled environment shows an unavailable state.                                                                   |
| Navigate all tabs using keyboard only and repeat at narrow, tablet and desktop viewports                   | The focus indicator remains visible, tab and dialog controls are operable, focus returns when a dialog closes, and the page stays within the viewport.              |
| Switch between English and Filipino and between Manila and Los Angeles browser timezones                   | Interface strings change with language while Manila report dates, values and policy states remain equivalent.                                                       |
| Open Patient profile creation for a qualifying previous month, a suppressed month and an empty month       | The released count matches the data table. A suppressed value remains blank and an empty month has a distinct label.                                                |
| Open demographic, appointment, service and Doctor reports                                                  | Readable policy states, unchanged cohorts and safe evidence descriptions. No contributor-level rows or rankings.                                                    |
| Prepare CSV, PDF and Print from a released report and then a withheld report                               | Equivalent policy states and periods, UTF-8 labels, readable A4 layout and blank protected numeric cells. Check a multi-page Filipino PDF and repeat with keyboard. |
| Let MFA age beyond five minutes, retry after authenticating again, and sign out while an export is pending | Expired proof requires fresh sign-in. The pending session cannot restore analytics or start a delayed download after sign-out.                                      |
| Test contrast, zoom, screen reader announcements and reduced motion                                        | Controls stay identifiable and usable, classifications have text, and report tables remain accessible.                                                              |

Automated evidence and unexecuted scenarios are tracked separately. A successful print preparation verifies the generated document only. [Verification](PHASE_8_5_VERIFICATION.md)

## Checkpoint additions

Schedule future human review for assistive technology, keyboard comfort, 320-pixel layouts and enlarged text. Check English and Filipino labels, spreadsheet import in the intended client, PDF readability and physical printing. Connected provenance, Stage B and capacity verification require separate approval. [Checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Targeted automation evidence

Keyboard-only navigation, export, preview and sign-out were exercised in Chromium. A zoom-equivalent viewport and text-enlargement check passed. Native browser zoom, assistive technology, spreadsheet interoperability, physical printing and human usability remain pending authorized acceptance. Real-data authorization and operational readiness require their separate reviews.
