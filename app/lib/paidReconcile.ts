// Reconcile a design's stored sizes with what the customer ACTUALLY PAID FOR (Denise, 2026-12-08,
// order #17534: designed S:1 + XL:1, removed the S line in the Shopify cart, paid for 1 XL — the
// row kept both sizes and the bench would have printed two shirts for a one-shirt price).
//
// Pure: the paid webhook hands in the order's line items; this returns what to write. The checkout
// product has ONE option (Size), so a line's variant_title IS the size. N&N orders have one line per
// roster entry carrying visible Name / Number / Title properties; entries with no matching paid line
// are dropped (the cut-file engine builds one file per roster entry, so a removed player would misprint).
import { type RosterEntry, entryHasContent, rosterValue } from './namesNumbers'

export type PaidLine = {
  quantity: number
  variant_title?: string | null
  properties?: Array<{ name: string; value: string | null }> | null
}

const prop = (line: PaidLine, name: string): string =>
  String(line.properties?.find((p) => p.name === name)?.value ?? '').trim()

// Lines that belong to this design, by the hidden _design_order_id property.
export function linesForDesign(lines: PaidLine[] | null | undefined, designOrderId: string): PaidLine[] {
  return (lines ?? []).filter((l) => prop(l, '_design_order_id') === designOrderId)
}

// Paid quantities by size. Returns null when any line has no usable size (never guess: the stored
// designed quantities are better than a half-reconciled map) or when the design has no line at all.
export function paidQuantitiesBySize(lines: PaidLine[]): Record<string, number> | null {
  if (lines.length === 0) return null
  const out: Record<string, number> = {}
  for (const l of lines) {
    const size = String(l.variant_title ?? '').trim()
    const qty = Math.floor(Number(l.quantity))
    if (!size || !Number.isFinite(qty) || qty < 0) return null
    if (qty === 0) continue
    out[size] = (out[size] ?? 0) + qty
  }
  return out
}

export const sumQuantities = (q: Record<string, number> | null | undefined): number =>
  Object.values(q ?? {}).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)

// Equality of two size maps, ignoring zero entries and key order.
export function sameQuantities(a: Record<string, number> | null | undefined, b: Record<string, number> | null | undefined): boolean {
  const norm = (q: Record<string, number> | null | undefined) =>
    Object.entries(q ?? {}).filter(([, v]) => v > 0).sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => `${k}:${v}`).join(',')
  return norm(a) === norm(b)
}

// The identity of a roster entry as it appears on its cart line (same transforms add-to-cart applies).
const rosterKey = (name: string, number: string, title: string, size: string) =>
  [name.toUpperCase().trim(), number.trim(), title.toUpperCase().trim(), size.trim()].join('\u0000')

// Keep only roster entries that have a paid line (matched by Name / Number / Title / size), with each
// entry's qty capped to what was paid. Shopify merges identical lines, so two identical roster rows may
// arrive as one line of quantity 2 — the paid count is spread across the matching entries in order.
// Returns null when the design has no roster or no lines (nothing to reconcile).
export function reconcileRoster(roster: RosterEntry[] | null | undefined, lines: PaidLine[]): RosterEntry[] | null {
  const entries = (roster ?? []).filter(entryHasContent)
  if (entries.length === 0 || lines.length === 0) return null
  const paid = new Map<string, number>()
  for (const l of lines) {
    const key = rosterKey(prop(l, 'Name'), prop(l, 'Number'), prop(l, 'Title'), String(l.variant_title ?? ''))
    paid.set(key, (paid.get(key) ?? 0) + Math.max(0, Math.floor(Number(l.quantity)) || 0))
  }
  const out: RosterEntry[] = []
  for (const e of entries) {
    const key = rosterKey(rosterValue(e, 'name'), String(e.number ?? ''), rosterValue(e, 'title'), e.size ?? '')
    const left = paid.get(key) ?? 0
    if (left <= 0) continue
    const take = Math.min(Math.max(1, Math.floor(e.qty) || 1), left)
    paid.set(key, left - take)
    out.push({ ...e, qty: take })
  }
  return out
}

export function sameRoster(a: RosterEntry[] | null | undefined, b: RosterEntry[] | null | undefined): boolean {
  const norm = (r: RosterEntry[] | null | undefined) =>
    (r ?? []).filter(entryHasContent).map((e) => `${rosterKey(e.name, String(e.number ?? ''), e.title, e.size ?? '')}=${e.qty}`).join('|')
  return norm(a) === norm(b)
}

// Human line for the admin badge: "S 1, XL 1".
export const formatSizes = (q: Record<string, number> | null | undefined, order?: string[] | null): string => {
  const entries = Object.entries(q ?? {}).filter(([, v]) => v > 0)
  if (order?.length) entries.sort(([a], [b]) => { const ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) })
  return entries.map(([k, v]) => `${k} ${v}`).join(', ') || 'none'
}
