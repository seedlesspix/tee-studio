// Brand constants for code that paints outside Tailwind (canvas 2D, inline styles, SVG attributes).
// The SAME values live as Tailwind theme tokens in app/globals.css (`brand`, `brand-dark`, `cream`) —
// change both places together. Source: the T-Shirt Deli website team, 2026-11-30 (theme cutover).

/** The one ACTION red (locked red-vocabulary rule: primary CTAs only, never state). Was #dd3333. */
export const BRAND_RED = '#b7332b'
/** Hover shade of BRAND_RED (~15% darker). */
export const BRAND_RED_DARK = '#9c2b25'
/** Store theme page background. The preview composite (cart thumbnail, order page, My Designs, admin)
 *  is painted on it so a transparent-background mockup blends with the store's cream pages. */
export const BRAND_CREAM = '#f2ebdd'
