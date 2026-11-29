# Public landing page

The Phase 2.3 public page runs at `/`. It describes the Manito Health capstone for the Rural Health Unit of Manito, Albay, Philippines. Vite and production Express serve the same React route. The public screen does not request health or readiness and has no credentials, booking, or contact form.

## Structure and behavior

| Area                     | Implementation                                                                                                                                                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page composition         | `client/src/pages/PublicLandingPage.jsx` composes the split hero, four-step appointment panel, about, SMS reminders, FAQ, contact, emergency notice, and closing call to action.                                                                                      |
| Shared chrome            | `client/src/layouts/PublicLayout.jsx` provides the skip link, header, main and footer landmarks. Public action links lead to the Phase 2.4 interfaces.                                                                                                                |
| Navigation               | `PublicNavigation.jsx` provides PublicHeader, MobileNavigation, PublicFooter, and PublicAction. Desktop and mobile share the same section destinations. The drawer closes on Escape, section navigation, or resizing to desktop.                                      |
| Presentation and content | `IntroSections.jsx` and `InformationSections.jsx` render the sections. `content.js` holds stable section IDs, photo configuration, appointment steps, FAQ IDs, and nullable facility details. Copy lives in the `public` group of the English and Filipino resources. |
| Art and interaction      | The hero reserves space for an authorized facility photograph and shows a labeled placeholder until one can load. The SMS illustration is decorative. The FAQ uses native details and summary controls.                                                               |
| Library reuse            | BrandLogo, LanguageSelector, Button, IconButton, Surface, Alert, Dialog, and Drawer. The horizontal logo, compact mark, and white footer lockup reuse Concept A.                                                                                                      |

The section anchors are `#home`, `#how-it-works`, `#about`, and `#contact`. The header is in normal document flow. The current navigation destination follows the URL fragment. Below the desktop breakpoint, the brand and language selector stay visible and a drawer provides navigation, sign-in and booking actions. The hero and sections stack on narrow screens.

English is the default. The existing language control switches in place, persists the preference locally, and updates the HTML language, title, and meta description. The dark teal theme color and favicon are retained. Assets and fonts are local.

## Account and legal routes

Sign In links to `/login`, Create an Account to `/register`, and Book an Appointment to `/login?intent=appointment`. Privacy and Terms link to separate bilingual drafts. The landing page creates no accounts or appointments and sends no messages. See [authentication interfaces](AUTH_INTERFACES.md).

## Development routes

`/dev` retains the welcome page and live API and Atlas checks, including manual refresh. `/dev/brand` and `/dev/components` retain their previews. Their shared navigation links to the public page. Vite production builds exclude the three routes, their lazy modules, and development-only translations. Direct production browser access shows the not-found view.

## Information needed from the RHU before deployment

- Official service catalog, descriptions, eligibility, and availability.
- Exact facility address, verified directions, public phone number and email, and operating hours.
- Confirmation of appointment review, scheduling, changes, cancellation, and communication policies.
- Reviewed privacy notice and terms of use, SMS consent and delivery practices, and authorization to publish.
- Confirmation of institutional branding and public-facing copy.

Until verified, the contact section shows only Manito, Albay, Philippines and the public services section and its navigation item are omitted. The reusable ServiceCard and future service-management scope are preserved. The page has no maps, trackers or analytics. Firefox verification covers English and Filipino, keyboard interactions, reduced motion, and the eight documented viewport sizes. Cross-browser and assistive technology review remains open.

## Phase 2.3.1 composition and facility photograph

The written reference direction informed the white horizontal header, wide teal-and-slate hero, two-tone heading and white workflow panel. The panel slightly overlaps the hero on desktop, uses two columns on intermediate widths, and stacks on narrow screens. It explains approval and the planned status of booking and SMS. Learn More links to the workflow. The Avelune reference image itself was unavailable for visual comparison.

### Replacing the placeholder

1. Obtain an approved landscape photograph of the actual Manito RHU facility. A composition around 1600 × 1000 px, optimized as WebP, is a good starting point. JPEG and PNG also work.
2. Create `client/public/images/` if necessary and save the photo as `client/public/images/manito-rhu.webp`.
3. In `client/src/features/public/content.js`, set `facilityPhoto.src` to `'/images/manito-rhu.webp'`. For JPEG or PNG, use the actual filename and extension. Adjust `facilityPhoto.objectPosition` as needed to keep the subject in view.
4. Review both localized `public.hero.photoAlt` values so they describe the supplied image accurately. Rebuild and check the crop at mobile and desktop widths.

The responsive frame reserves its dimensions before the image loads. `object-fit: cover` preserves image proportions while cropping the edges to fit the frame. A missing source or failed request falls back to the same placeholder. Restore the public services section only when the RHU provides a verified catalog.
