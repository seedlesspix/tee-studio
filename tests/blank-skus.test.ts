import { describe, it, expect } from 'vitest'
import { blankSkusBySize, missingSkuSizes } from '../app/lib/blankSkus'

const v = (color: string, size: string, sku: string | null) => ({
  sku, title: `${color} / ${size}`,
  selectedOptions: [{ name: 'Color', value: color }, { name: 'Size', value: size }],
})
const blanks = [v('Black', 'S', '3001S-BK'), v('Black', 'M', '3001M-BK'), v('White', 'S', '3001S-W'), v('White', 'M', null)]

describe('blankSkusBySize', () => {
  it('copies the SKU of the same color + size', () => {
    expect(blankSkusBySize(blanks, 'Black', ['S', 'M'])).toEqual({ S: '3001S-BK', M: '3001M-BK' })
  })
  it('is case / whitespace insensitive on both color and size', () => {
    expect(blankSkusBySize(blanks, ' black ', ['s'])).toEqual({ s: '3001S-BK' })
  })
  it('yields null for a blank with no SKU and for an unknown size — never invents one', () => {
    expect(blankSkusBySize(blanks, 'White', ['S', 'M', 'XL'])).toEqual({ S: '3001S-W', M: null, XL: null })
  })
  it('does not borrow another color\'s SKU', () => {
    expect(blankSkusBySize(blanks, 'Red', ['S'])).toEqual({ S: null })
  })
  it('falls back to the "Color / Size" title when options are unnamed', () => {
    const odd = [{ sku: 'X-S', title: 'Navy / S', selectedOptions: [] }]
    expect(blankSkusBySize(odd, 'Navy', ['S'])).toEqual({ S: 'X-S' })
  })
  it('matches on size alone when the design has no color (single-color products)', () => {
    expect(blankSkusBySize([v('Natural', 'One Size', 'Q600-Natural')], null, ['One Size'])).toEqual({ 'One Size': 'Q600-Natural' })
  })
  it('missingSkuSizes lists the gaps', () => {
    expect(missingSkuSizes({ S: 'a', M: null, L: null })).toEqual(['M', 'L'])
  })
})
