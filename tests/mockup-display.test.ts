import { describe, it, expect } from 'vitest'
import { displayMockupUrl } from '../app/lib/mockupDisplay'

const base = 'https://yatiairlyensmcwbpldx.supabase.co/storage/v1'

describe('displayMockupUrl', () => {
  it('rewrites a managed mockup to the 1400-px WebP render endpoint and keeps the cache-buster', () => {
    const u = displayMockupUrl(`${base}/object/public/garment-swatches/mockups/t1/light-blue_hat_back.png?v=1786896105578`)
    expect(u).toBe(`${base}/render/image/public/garment-swatches/mockups/t1/light-blue_hat_back.png?v=1786896105578&width=1400&height=1400&resize=contain&format=webp`)
  })
  it('always asks for BOTH dimensions with resize=contain — width alone means cover (crop), the 2026-11-30 regression', () => {
    const u = new URL(displayMockupUrl(`${base}/object/public/garment-swatches/mockups/t1/silver_front.png`))
    expect(u.searchParams.get('resize')).toBe('contain')
    expect(u.searchParams.get('height')).toBe(u.searchParams.get('width'))
  })
  it('works without a query string and honours a custom width', () => {
    expect(displayMockupUrl(`${base}/object/public/garment-swatches/mockups/t1/black_front.png`, 800))
      .toBe(`${base}/render/image/public/garment-swatches/mockups/t1/black_front.png?width=800&height=800&resize=contain&format=webp`)
  })
  it('leaves Shopify, data: and SVG URLs alone', () => {
    const shop = 'https://cdn.shopify.com/s/files/1/0/products/XS_Black_Front.png?v=1'
    expect(displayMockupUrl(shop)).toBe(shop)
    expect(displayMockupUrl('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA')
    expect(displayMockupUrl(`${base}/object/public/clipart/T1801.svg`)).toBe(`${base}/object/public/clipart/T1801.svg`)
    expect(displayMockupUrl('')).toBe('')
    expect(displayMockupUrl(null)).toBe('')
  })
})
