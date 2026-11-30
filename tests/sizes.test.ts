import { describe, it, expect } from 'vitest'
import { orderedSizeKeys, reorderQuantities } from '../app/lib/sizes'

const SHOPIFY = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL']

describe('orderedSizeKeys / reorderQuantities — Shopify order, never jsonb order', () => {
  it('restores Shopify order from the jsonb-sorted keys a saved design comes back with', () => {
    const jsonb = { L: 1, M: 2, S: 3, XL: 0, XS: 0, '2XL': 4 } // length-then-bytes, as Postgres returns it
    expect(Object.keys(reorderQuantities(jsonb, SHOPIFY))).toEqual(['XS', 'S', 'M', 'L', 'XL', '2XL'])
    expect(reorderQuantities(jsonb, SHOPIFY).M).toBe(2)
  })
  it('keeps sizes the product no longer offers, after the ordered ones', () => {
    expect(orderedSizeKeys(['M', 'Youth L', 'S'], SHOPIFY)).toEqual(['S', 'M', 'Youth L'])
  })
  it('baby sizes: 3-6mo before 6-12mo before 12-24mo when the product says so', () => {
    const baby = ['3-6mo', '6-12mo', '12-24mo']
    expect(orderedSizeKeys(['12-24mo', '3-6mo', '6-12mo'], baby)).toEqual(baby)
  })
  it('no product order known → keys unchanged', () => {
    expect(orderedSizeKeys(['L', 'M', 'S'], [])).toEqual(['L', 'M', 'S'])
  })
})
