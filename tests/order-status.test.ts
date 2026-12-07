import { describe, it, expect } from 'vitest'
import { displayStatusKey, cancelReasonLabel } from '../app/lib/orderStatus'

describe('displayStatusKey — cancellation is derived, status stays paid', () => {
  it('a cancelled paid order shows as cancelled', () => {
    expect(displayStatusKey({ status: 'completed', cancelled_at: '2026-10-20T10:00:00Z' })).toBe('cancelled')
  })
  it('otherwise the stored status, defaulting to draft', () => {
    expect(displayStatusKey({ status: 'completed', cancelled_at: null })).toBe('completed')
    expect(displayStatusKey({ status: 'cart_created' })).toBe('cart_created')
    expect(displayStatusKey({ status: null })).toBe('draft')
    expect(displayStatusKey({ status: 'weird' })).toBe('draft')
  })
  it('reasons read as plain words', () => {
    expect(cancelReasonLabel('customer')).toBe('customer changed their mind')
    expect(cancelReasonLabel('something_new')).toBe('something_new')
    expect(cancelReasonLabel(null)).toBe('no reason given')
  })
})

import { fulfilledLabel, trackingFromFulfillments, fulfillmentStatusFor } from '../app/lib/orderStatus'

describe('fulfillment is derived, status stays paid', () => {
  it('a fully fulfilled paid order shows as fulfilled; partial stays open (paid)', () => {
    expect(displayStatusKey({ status: 'completed', fulfillment_status: 'fulfilled', fulfilled_at: '2026-12-07T10:00:00Z' })).toBe('fulfilled')
    expect(displayStatusKey({ status: 'completed', fulfillment_status: 'partial', fulfilled_at: '2026-12-07T10:00:00Z' })).toBe('completed')
  })
  it('cancelled wins over fulfilled; fulfillment on a non-paid row is ignored', () => {
    expect(displayStatusKey({ status: 'completed', fulfillment_status: 'fulfilled', cancelled_at: '2026-12-07T11:00:00Z' })).toBe('cancelled')
    expect(displayStatusKey({ status: 'cart_created', fulfillment_status: 'fulfilled' })).toBe('cart_created')
  })
  it('labels: pickup → Picked up, shipped → Shipped with the carrier when known', () => {
    expect(fulfilledLabel(true, [{ company: 'UPS', number: '1Z', url: null }])).toBe('Picked up')
    expect(fulfilledLabel(false, [{ company: 'UPS', number: '1Z', url: null }])).toBe('Shipped · UPS')
    expect(fulfilledLabel(false, [])).toBe('Shipped')
    expect(fulfilledLabel(false, null)).toBe('Shipped')
  })
  it('tracking: successful fulfillments only, parallel arrays paired, de-duplicated, pickup = no tracking', () => {
    expect(trackingFromFulfillments([
      { status: 'success', tracking_company: 'UPS', tracking_numbers: ['1Z1', '1Z2'], tracking_urls: ['https://u/1', 'https://u/2'] },
      { status: 'cancelled', tracking_company: 'FedEx', tracking_numbers: ['X'] },
      { status: 'success', tracking_company: 'UPS', tracking_numbers: ['1Z1'], tracking_urls: ['https://u/1'] },
    ])).toEqual([
      { company: 'UPS', number: '1Z1', url: 'https://u/1' },
      { company: 'UPS', number: '1Z2', url: 'https://u/2' },
    ])
    expect(trackingFromFulfillments([{ status: 'success', tracking_company: null, tracking_numbers: [], tracking_urls: [] }])).toEqual([])
    expect(trackingFromFulfillments(undefined)).toEqual([])
  })
  it('stored status: Shopify value when known, else from the topic', () => {
    expect(fulfillmentStatusFor('orders/fulfilled', 'fulfilled')).toBe('fulfilled')
    expect(fulfillmentStatusFor('orders/partially_fulfilled', 'partial')).toBe('partial')
    expect(fulfillmentStatusFor('orders/partially_fulfilled', null)).toBe('partial')
    expect(fulfillmentStatusFor('orders/fulfilled', 'weird')).toBe('fulfilled')
  })
})
