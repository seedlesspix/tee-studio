// Blank-garment SKUs for a design's checkout product (2026-12-07, Denise: "orders don't show which blank
// to pull"). The ephemeral "Custom …" product is created per design with one variant per size; those
// variants used to carry NO sku, so the Shopify order / pick list named only the size. Each size variant
// now copies the SKU of the matching BLANK variant (same Shopify product, same color, same size) — the
// exact code the shop already pulls stock by — with nothing appended, so pick lists and SKU reports group
// a design order with the blank it consumes. Pure matching lives here (tested); the Admin API fetch is in
// design-products.ts. A blank variant with no SKU yields null → the design variant is left without a SKU
// (never a made-up one) and the gap is logged for the Shopify side to fill.

export type BlankVariant = {
  sku: string | null
  title?: string | null
  selectedOptions: Array<{ name: string; value: string }>
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

function optionValue(v: BlankVariant, want: 'color' | 'size'): string | null {
  // Match the option by name (case-insensitive: "Color" / "Colour" / "Size"); fall back to the variant
  // title's "Color / Size" shape, which is how Shopify titles a two-option variant.
  const names = want === 'color' ? ['color', 'colour'] : ['size']
  const opt = v.selectedOptions.find((o) => names.includes(norm(o.name)))
  if (opt) return opt.value
  const parts = (v.title ?? '').split(' / ')
  if (parts.length === 2) return want === 'color' ? parts[0] : parts[1]
  return null
}

/**
 * size → blank SKU (null when the blank variant for that color+size has none or does not exist).
 * `sizes` are the design's available sizes; `color` is design_orders.selected_color.
 */
export function blankSkusBySize(
  variants: BlankVariant[],
  color: string | null | undefined,
  sizes: string[],
): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const size of sizes) {
    const hit = variants.find((v) => norm(optionValue(v, 'size')) === norm(size) && (color == null || norm(optionValue(v, 'color')) === norm(color)))
    const sku = hit?.sku?.trim() || null
    out[size] = sku
  }
  return out
}

/** Sizes whose blank SKU is missing — for the add-to-cart log line. */
export function missingSkuSizes(map: Record<string, string | null>): string[] {
  return Object.entries(map).filter(([, sku]) => !sku).map(([size]) => size)
}
