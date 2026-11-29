# Design tokens

The source of truth is [tokens.css](../client/src/styles/tokens.css), imported into the Tailwind CSS v4 entry point. Use semantic utilities backed by those variables. The application uses light mode.

## Colors

| Group                      | Tokens and values                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Brand                      | Primary `#0D9488`, interactive and light-surface focus `#0F766E`, dark teal `#134E4A`, light teal `#F0FDFA`                             |
| Neutral                    | Background `#F8FAFC`, surface `#FFFFFF`, main text `#0F172A`, secondary `#64748B`, muted `#475569`, border `#E2E8F0`                    |
| Interaction                | Interactive teal for controls, light teal for hover, selected `#CCFBF1` for press, control border `#64748B`, disabled surface `#E2E8F0` |
| Semantic accents           | Success `#16A34A`, warning `#D97706`, error `#DC2626`, information `#2563EB`                                                            |
| Semantic text and surfaces | Success `#14532D` / `#DCFCE7`, warning `#78350F` / `#FEF3C7`, danger `#7F1D1D` / `#FEE2E2`, info `#1E3A8A` / `#DBEAFE`                  |

Use the dedicated semantic text and surface pairs for status labels. Reserve the base teal and semantic accents for branding and supporting accents. Use dark teal or interactive teal behind white copy.

## Typography

| Role       | Size and line height                       | Usage                                                     |
| ---------- | ------------------------------------------ | --------------------------------------------------------- |
| Display    | Responsive 32–48 px / 1.14                 | Main welcome heading, weight 700                          |
| Page       | Responsive 26–32 px / 1.23                 | Page headings, weight 700                                 |
| Section    | 24 px / 1.30                               | Section headings, weight 700                              |
| Card       | 18 px / 1.40                               | Card headings and emphasized body                         |
| Body       | 16 px / 1.65                               | Regular reading copy, weight 400                          |
| Small body | 14 px / 1.55                               | Labels, buttons and statuses, typically weight 500 or 600 |
| Caption    | 12 px / 1.45                               | Secondary metadata and short help where legible           |
| Numeric    | Card or display size with tabular numerals | Comparable statistics and operational timestamps          |

Use real text for words in the interface and let Filipino wrap. The WOFF2 font is self-hosted and its [SIL Open Font License](../client/src/assets/brand/fonts/PLUS-JAKARTA-SANS-OFL.txt) is retained alongside the brand assets.

## Spacing and layout

4 px base. Standard increments are 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80 and 96 px. Use 8–12 px between a field and its help, 16–24 px between form fields, 16–32 px for card padding, and 24–48 px between major sections. Future dashboard grids can start with 16–24 px gutters. Allow 8–12 px between navigation icon and label and keep primary tap targets at least 44 px where practical.

The shared shell uses 16 px gutters on small mobile, 24 px at 480 px, 32 px at 768 px and 48 px at 1024 px, with a 1152 px maximum outer width. Support 320 px as the minimum tested layout and 375 px as a regular mobile target. Layouts inherit Tailwind's 768, 1024 and 1280 px breakpoints, with 480 and 1440 px available for large mobile and wide screens. Use stacked content by default.

## Shape, elevation, icons and motion

- Radius tokens from extra small through extra large are 4, 6, 8, 12 and 16 px. Use full radius for a circle or a compact status pill.
- Elevation tokens cover flat, card, raised, dropdown and dialog levels. Use the overlay token as the scrim above underlying content.
- Lucide uses 2-unit strokes and sizes of 16, 20, 24 and 32 px. Align icons with labels, hide decorative icons from assistive technology, and label any icon-only control.
- Fast, standard, moderate and entrance durations are 120, 180, 240 and 320 ms with the brand easing curve. Use fast hover feedback and reserve standard and moderate timings for dropdown and dialog interactions. Focus is immediate. Prefer opacity and small transforms. Reduced-motion preference zeroes the durations and disables the entrance effects.

## Phase 2.2 composition

The reusable components use the existing token set. Focus, borders, table scrolling, overlay geometry and disabled states are defined in `client/src/styles/components.css`. Scheduling controls map DayPicker's accent, size and selection surfaces to the same tokens. No palette values were added.
