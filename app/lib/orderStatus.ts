// Admin display status for a design_orders row. A Shopify cancellation does NOT change the stored status
// (the row stays 'completed' = paid, so every rule keyed on 'completed' — admin-only access, no cart link,
// not re-orderable — keeps applying); it stamps cancelled_at + cancel_reason. The admin DERIVES the label.
//
// Fulfillment (2026-12-07) follows the same pattern: the orders/fulfilled and orders/partially_fulfilled
// webhooks stamp fulfilled_at + fulfillment_status ('fulfilled' | 'partial') + fulfillment_tracking and
// leave status alone. A FULLY fulfilled paid row displays as 'fulfilled' (its own pill: "Picked up" for a
// pickup order, "Shipped" for a shipped one); a PARTIALLY fulfilled row stays in the open "Paid" set
// (there is still something to make) with a "Partially fulfilled" note. Cancelled always wins.
export type DisplayStatusKey = 'draft' | 'ordering' | 'cart_created' | 'completed' | 'fulfilled' | 'cancelled'

export type FulfillmentFields = {
  status?: string | null
  cancelled_at?: string | null
  fulfilled_at?: string | null
  fulfillment_status?: string | null
}

export function displayStatusKey(o: FulfillmentFields): DisplayStatusKey {
  if (o.cancelled_at) return 'cancelled'
  const s = o.status ?? 'draft'
  if (s === 'completed' && o.fulfillment_status === 'fulfilled') return 'fulfilled'
  return (['draft', 'ordering', 'cart_created', 'completed'] as readonly string[]).includes(s) ? (s as DisplayStatusKey) : 'draft'
}

export type TrackingInfo = { company: string | null; number: string | null; url: string | null }

// Label for the fulfilled pill. `isPickup` comes from the admin's existing shipping-line rule (a pickup order
// has a shipping line but no ship-to address); a fulfilled pickup order was handed over, a shipped one left.
export function fulfilledLabel(isPickup: boolean, tracking?: TrackingInfo[] | null): string {
  if (isPickup) return 'Picked up'
  const company = (tracking ?? []).map((t) => t.company?.trim()).find(Boolean)
  return company ? `Shipped · ${company}` : 'Shipped'
}

// Normalise Shopify's order-webhook `fulfillments` array into the stored tracking list: one entry per
// successful fulfillment, numbers/urls paired by index (Shopify sends parallel arrays), de-duplicated.
export function trackingFromFulfillments(fulfillments: unknown): TrackingInfo[] {
  if (!Array.isArray(fulfillments)) return []
  const out: TrackingInfo[] = []
  const seen = new Set<string>()
  for (const f of fulfillments as any[]) {
    if (!f || (f.status && f.status !== 'success')) continue
    const company: string | null = typeof f.tracking_company === 'string' && f.tracking_company ? f.tracking_company : null
    const numbers: string[] = Array.isArray(f.tracking_numbers) && f.tracking_numbers.length ? f.tracking_numbers : (f.tracking_number ? [f.tracking_number] : [])
    const urls: string[] = Array.isArray(f.tracking_urls) && f.tracking_urls.length ? f.tracking_urls : (f.tracking_url ? [f.tracking_url] : [])
    const n = Math.max(numbers.length, urls.length, company ? 1 : 0)
    for (let i = 0; i < n; i++) {
      const entry: TrackingInfo = { company, number: numbers[i] ?? null, url: urls[i] ?? null }
      const key = `${entry.company}|${entry.number}|${entry.url}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(entry)
    }
  }
  return out
}

// The stored fulfillment_status for a delivery: Shopify's own order-level value when it is one we know,
// else derived from the topic (orders/fulfilled → fulfilled, orders/partially_fulfilled → partial).
export function fulfillmentStatusFor(topic: string, bodyStatus: unknown): 'fulfilled' | 'partial' {
  if (bodyStatus === 'fulfilled' || bodyStatus === 'partial') return bodyStatus
  return topic === 'orders/partially_fulfilled' ? 'partial' : 'fulfilled'
}

// Shopify's cancel_reason values → plain words for staff.
export const CANCEL_REASON_LABELS: Record<string, string> = {
  customer: 'customer changed their mind',
  fraud: 'fraudulent order',
  inventory: 'items unavailable',
  declined: 'payment declined',
  staff: 'staff error',
  other: 'other',
}
export const cancelReasonLabel = (r: string | null | undefined) => (r ? CANCEL_REASON_LABELS[r] ?? r : 'no reason given')
