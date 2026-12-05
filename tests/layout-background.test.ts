import { describe, it, expect } from 'vitest'
import { layoutBackground, normalizeHex, LAYOUT_FALLBACK_GREY, LAYOUT_MARK_ON_DARK, LAYOUT_MARK_ON_LIGHT } from '../app/lib/layoutBackground'
import { assembleLayoutSvg } from '../app/lib/server/generateLayout'

describe('layoutBackground — garment color when it contrasts with white ink, else grey', () => {
  it('uses a dark garment color (black, navy, maroon) with light marks', () => {
    for (const hex of ['#000000', '#1f2a44', '#800000']) {
      const bg = layoutBackground(hex)
      expect(bg).toEqual({ fill: hex, source: 'garment', mark: LAYOUT_MARK_ON_DARK })
    }
  })
  it('uses a mid garment color (heather, royal) with dark marks', () => {
    const bg = layoutBackground('#9a9a9a') // luma 154: shows white, border needs dark marks
    expect(bg.source).toBe('garment')
    expect(bg.mark).toBe(LAYOUT_MARK_ON_LIGHT)
  })
  it('falls back to grey for white / pale garments', () => {
    for (const hex of ['#ffffff', '#f2ebdd', '#e5e7eb']) {
      expect(layoutBackground(hex)).toEqual({ fill: LAYOUT_FALLBACK_GREY, source: 'grey', mark: LAYOUT_MARK_ON_LIGHT })
    }
  })
  it('falls back to grey when the color is unknown or unparseable', () => {
    for (const v of [null, undefined, '', 'Black', '#12', 'rgb(0,0,0)']) {
      expect(layoutBackground(v).source).toBe('grey')
    }
  })
  it('normalizes shorthand and case', () => {
    expect(normalizeHex('ABC')).toBe('#aabbcc')
    expect(normalizeHex(' #1F2A44 ')).toBe('#1f2a44')
    expect(layoutBackground('000').fill).toBe('#000000')
  })
  it('the grey itself shows white ink (is not white)', () => {
    expect(LAYOUT_FALLBACK_GREY).not.toBe('#ffffff')
  })
})

describe('assembleLayoutSvg — background rect under the artwork', () => {
  const phys = { width_in: 10, height_in: 12 } as never
  const frag = '  <path fill="#ffffff" d="M0 0h10v10z"/>'
  it('paints the garment color first, then the border, then the fragments', () => {
    const svg = assembleLayoutSvg([frag], phys, 300, { garmentHex: '#000000', garmentName: 'Black' })
    const bgAt = svg.indexOf('id="garment-background"'), borderAt = svg.indexOf('id="print-area-border"'), fragAt = svg.indexOf(frag)
    expect(bgAt).toBeGreaterThan(-1)
    expect(bgAt).toBeLessThan(borderAt)
    expect(borderAt).toBeLessThan(fragAt)
    expect(svg).toContain('fill="#000000"/>')
    expect(svg).toContain('background = garment color Black #000000')
    expect(svg).toContain('width="3000" height="3600"')
  })
  it('paints grey and says why when the garment is unknown', () => {
    const svg = assembleLayoutSvg([frag], phys, 300, {})
    expect(svg).toContain(`fill="${LAYOUT_FALLBACK_GREY}"/>`)
    expect(svg).toContain('garment color unknown or too light')
  })
  it('escapes the garment name in the note', () => {
    const svg = assembleLayoutSvg([frag], phys, 300, { garmentHex: '#000000', garmentName: 'A<b>&"c"' })
    expect(svg).toContain('A&lt;b&gt;&amp;&quot;c&quot;')
    expect(svg).not.toContain('A<b>')
  })
})
