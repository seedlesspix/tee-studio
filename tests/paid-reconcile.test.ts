import { describe, it, expect } from 'vitest'
import { linesForDesign, paidQuantitiesBySize, sumQuantities, sameQuantities, reconcileRoster, sameRoster, formatSizes } from '../app/lib/paidReconcile'

const D = '565867b6-6e63-46eb-ab51-2cbbfd9f5366'
const line = (size: string, quantity: number, extra: Record<string, string> = {}, did = D) => ({
  quantity, variant_title: size,
  properties: [...Object.entries(extra).map(([name, value]) => ({ name, value })), { name: '_design_order_id', value: did }],
})

describe('paid-size reconciliation (#17534)', () => {
  it('only this design\'s lines count; an off-the-shelf line has no design id', () => {
    const lines = [line('S', 1), line('XL', 1), { quantity: 3, variant_title: 'M', properties: [] }, line('L', 2, {}, 'other')]
    expect(linesForDesign(lines, D)).toHaveLength(2)
  })
  it('#17534: designed S:1 + XL:1, paid XL:1 → quantities XL:1, total 1, flagged', () => {
    const paid = paidQuantitiesBySize(linesForDesign([line('XL', 1)], D))
    expect(paid).toEqual({ XL: 1 })
    expect(sumQuantities(paid)).toBe(1)
    expect(sameQuantities({ S: 1, XL: 1 }, paid)).toBe(false)
    expect(sameQuantities({ S: 0, XL: 1 }, paid)).toBe(true)
  })
  it('two lines of one size add up; a line without a size aborts (null); no lines → null', () => {
    expect(paidQuantitiesBySize([line('M', 2), line('M', 1)])).toEqual({ M: 3 })
    expect(paidQuantitiesBySize([line('M', 2), { quantity: 1, variant_title: null, properties: [] }])).toBeNull()
    expect(paidQuantitiesBySize([])).toBeNull()
  })
  it('formatSizes follows the product size order', () => {
    expect(formatSizes({ XL: 1, S: 1 }, ['S', 'M', 'L', 'XL'])).toBe('S 1, XL 1')
    expect(formatSizes({})).toBe('none')
  })
})

describe('roster reconciliation (Names & Numbers)', () => {
  const roster = [
    { name: 'Plumb', number: '7', title: '', size: 'M', qty: 1 },
    { name: 'jones', number: '12', title: 'Capt', size: 'L', qty: 1 },
    { name: '', number: '', title: '', size: 'S', qty: 1 }, // empty row, ignored
  ]
  it('keeps only entries with a paid line; the removed player is dropped', () => {
    const lines = [line('M', 1, { Name: 'PLUMB', Number: '7' })]
    const out = reconcileRoster(roster, lines)!
    expect(out.map((e) => e.name)).toEqual(['Plumb'])
    expect(sameRoster(roster, out)).toBe(false)
  })
  it('an unchanged roster reconciles to itself', () => {
    const lines = [line('M', 1, { Name: 'PLUMB', Number: '7' }), line('L', 1, { Name: 'JONES', Number: '12', Title: 'CAPT' })]
    expect(sameRoster(roster, reconcileRoster(roster, lines))).toBe(true)
  })
  it('identical rows merged by Shopify into one line of qty 2 are spread back across the entries', () => {
    const two = [{ name: 'A', number: '1', title: '', size: 'M', qty: 1 }, { name: 'A', number: '1', title: '', size: 'M', qty: 1 }]
    expect(reconcileRoster(two, [line('M', 2, { Name: 'A', Number: '1' })])).toHaveLength(2)
    expect(reconcileRoster(two, [line('M', 1, { Name: 'A', Number: '1' })])).toHaveLength(1)
  })
  it('no roster / no lines → null (nothing to reconcile)', () => {
    expect(reconcileRoster(null, [line('M', 1)])).toBeNull()
    expect(reconcileRoster(roster, [])).toBeNull()
  })
})
