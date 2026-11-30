// Size ordering — PURE (pre-launch review D-45, 2026-11-30). Sizes must appear in the product's Shopify variant
// order (S, M, L, XL…; 3-6mo, 6-12mo…), never alphabetical. `design_orders.quantities` is jsonb, and Postgres
// stores jsonb object keys sorted by length then bytes, so a restored design's quantities came back as
// "L, M, S, XL, XS, 2XL" and the Names & Numbers size dropdown (built from Object.keys) showed exactly that.

// The keys in `order` first (those that exist), then any leftovers in their own order (a size the product no
// longer offers still shows, so a saved count is never hidden).
export function orderedSizeKeys(keys: readonly string[], order: readonly string[]): string[] {
  const have = new Set(keys)
  const first = order.filter(s => have.has(s))
  const seen = new Set(first)
  return [...first, ...keys.filter(k => !seen.has(k))]
}

export function reorderQuantities<T>(q: Record<string, T>, order: readonly string[]): Record<string, T> {
  const out: Record<string, T> = {}
  for (const k of orderedSizeKeys(Object.keys(q), order)) out[k] = q[k]
  return out
}
