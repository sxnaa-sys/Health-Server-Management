# Manito Health brand guidelines

Manito Health is the untranslated application name. The supporting institutional description is “Rural Health Unit” in English and “Yunit ng Kalusugan sa Kanayunan” in Filipino. Use the full project title in academic and product documents. The identity is calm, reliable, professional and community-centered. Use direct language and layouts that support older patients, first-time users, healthcare personnel and people using small or affordable devices.

## Provisional tagline

- English — Healthcare closer to home.
- Filipino — Serbisyong pangkalusugan, mas malapit sa tahanan.

The taglines remain provisional. The project owner approved Concept A as the official application logo. RHU institutional approval and trademark clearance are pending.

## Concept comparison

| Concept                      | Geometry and brand relevance                                                                                                      | Legibility, scale and accessible presentation                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A · Shared care              | A rounded heart unifies two head-shaped cutouts and a centered healthcare cross. The paired figures emphasize shared care.        | The silhouette and cross read clearly on light and dark backgrounds. Approved as the official application logo. Use the simplified cutout below 24 px. |
| B · Neighbors (archived)     | Angular shoulders suggest people standing beside a cross. Its flatter upper edges give the symbol a more architectural character. | The silhouette scales cleanly but the smaller head cutouts become less distinct at favicon size. Best at 32 px or larger.                              |
| C · Common ground (archived) | Two curved forms suggest people gathering in a shared space with the cross below.                                                 | The stacked cutouts need more interior room. Use at 48 px or larger in comparisons.                                                                    |

**Concept A · Shared care is the official Manito Health application logo.** The large heart silhouette and cross read first. The paired cutouts add meaning at larger sizes. All three concepts use original vector geometry with accessible foreground and background combinations. The approved artwork is in [the SVG concepts directory](../client/src/assets/brand/concepts/) and Concepts B and C are in [the design archive](../client/src/assets/brand/concepts/archive/).

## Variants and usage

| Variant           | Recommended use                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Primary symbol    | 24 px or larger. Use interactive teal on white or a light neutral.                                                         |
| Horizontal lockup | Default header treatment. Use at least a 32 px symbol and keep the subtitle readable when shown.                           |
| Stacked lockup    | Centered layouts, future authentication screens and controlled print use. Use at least a 40 px symbol.                     |
| Compact symbol    | Use around 16–24 px for small controls and future collapsed navigation. Retains the heart and a larger cross.              |
| Monochrome dark   | Slate mark on white or light stock.                                                                                        |
| Monochrome white  | White mark on dark teal.                                                                                                   |
| Favicon           | Compact white mark on a dark teal tile. SVG in public assets; PNG exports at 32, 48, 180, 192 and 512 px in source assets. |

Keep clear space of approximately a quarter of the symbol width around isolated artwork. In a lockup, preserve the spacing between the symbol and lettering. Preserve aspect ratio, keep the lettering level, and use the appropriate background version. Avoid unapproved recoloring, shadows on the mark, stretched outlines, busy backgrounds, clinical or government emblems, and adjacent claims of government endorsement.

The [SVG variations](../client/src/assets/brand/logos/) include English text lockups for artwork exports. Install Plus Jakarta Sans when editing or exporting the standalone text SVGs. The application renders its own localized live-text lockups using the bundled font. The [PNG exports](../client/src/assets/brand/exports/) use the favicon mark.

## Color and type

Use interactive teal, white and slate as the core palette. Use Plus Jakarta Sans in weights 400, 500, 600 and 700 with a system sans fallback. Use solid light slate for the application canvas and welcome panel, white for cards, and dark teal for the logo backdrop. Use subtle borders and card shadows. Follow the [design tokens](DESIGN_TOKENS.md) and [verified contrast pairs](ACCESSIBILITY.md) when pairing colors.

Phase 2.2 uses the approved Shared care assets in the reusable interface. The development showcase links back to the brand preview for review of variants and archived artwork.
