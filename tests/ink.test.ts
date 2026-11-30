import { describe, it, expect } from 'vitest'
import { perceivedLuma, isDarkHex, defaultInk, normalizeFill, svgFillColors, shouldRecolorArtForDarkGarment } from '../app/lib/ink'

const PRINT = [{ label: 'White', hex: '#ffffff' }, { label: 'Black', hex: '#000000' }, { label: 'Red', hex: '#d02935' }, { label: 'Navy', hex: '#010367' }]

describe('isDarkHex — the one dark/light judgment', () => {
  it('black, navy, forest are dark; white, natural, butter, gold are not; junk is never dark', () => {
    expect(isDarkHex('#000000')).toBe(true)
    expect(isDarkHex('#1a0a53')).toBe(true) // Cotton T Navy
    expect(isDarkHex('#2c4334')).toBe(true) // Foam Trucker Dark Green
    expect(isDarkHex('#ebebeb')).toBe(false)
    expect(isDarkHex('#e7d5bc')).toBe(false) // Natural
    expect(isDarkHex('#ecd2a6')).toBe(false) // Butter
    expect(isDarkHex('#ffb43f')).toBe(false) // Gold
    expect(isDarkHex('#888')).toBe(false) // the legacy unknown-garment grey
    expect(isDarkHex('')).toBe(false)
    expect(isDarkHex(null)).toBe(false)
    expect(perceivedLuma('nope')).toBeNull()
  })
})

describe('defaultInk', () => {
  it('White on dark, Black on light — by label', () => {
    expect(defaultInk(PRINT, true)).toBe('#ffffff')
    expect(defaultInk(PRINT, false)).toBe('#000000')
  })
  it('falls back to the lightest / darkest swatch when the palette has no White/Black label', () => {
    const odd = [{ label: 'Cream', hex: '#f5f0e0' }, { label: 'Charcoal', hex: '#222222' }, { label: 'Red', hex: '#d02935' }]
    expect(defaultInk(odd, true)).toBe('#f5f0e0')
    expect(defaultInk(odd, false)).toBe('#222222')
    expect(defaultInk([], true)).toBeNull()
  })
})

describe('svgFillColors — what a library file paints with', () => {
  it('reads attribute and inline-style fills, normalizes, ignores none', () => {
    const svg = `<svg viewBox="0 0 10 10"><path fill="#000" d="M0 0"/><path fill="none" stroke="#fff" d="M1 1"/><rect style="fill:#000000; stroke:none" width="1" height="1"/></svg>`
    expect(svgFillColors(svg)).toEqual(['#000000'])
  })
  it('a two-color file reports two colors (T4025 shape) — never recolored', () => {
    const svg = `<svg><path fill="#1D1D1B" d="M0 0"/><path fill="#E30613" d="M1 1"/></svg>`
    expect(svgFillColors(svg)?.sort()).toEqual(['#1d1d1b', '#e30613'])
    expect(shouldRecolorArtForDarkGarment(svgFillColors(svg), true)).toBe(false)
  })
  it('no fill anywhere = SVG default black', () => {
    expect(svgFillColors(`<svg><path d="M0 0h1v1z"/></svg>`)).toEqual(['#000000'])
  })
  it('refuses files it cannot read: <style>/class, gradients, currentColor, unknown names', () => {
    expect(svgFillColors(`<svg><style>.a{fill:#000}</style><path class="a" d="M0 0"/></svg>`)).toBeNull()
    expect(svgFillColors(`<svg><path fill="url(#g)" d="M0 0"/></svg>`)).toBeNull()
    expect(svgFillColors(`<svg><path fill="currentColor" d="M0 0"/></svg>`)).toBeNull()
    expect(svgFillColors(`<svg><path fill="rebeccapurple" d="M0 0"/></svg>`)).toBeNull()
    expect(shouldRecolorArtForDarkGarment(null, true)).toBe(false)
  })
  it('named and rgb() fills normalize', () => {
    expect(normalizeFill('black')).toBe('#000000')
    expect(normalizeFill('rgb(255, 255, 255)')).toBe('#ffffff')
    expect(normalizeFill(' #ABC ')).toBe('#aabbcc')
    expect(normalizeFill('none')).toBe('none')
  })
  it('recolors only single dark-color art, only on a dark garment', () => {
    expect(shouldRecolorArtForDarkGarment(['#000000'], true)).toBe(true)
    expect(shouldRecolorArtForDarkGarment(['#1a1a1a'], true)).toBe(true)
    expect(shouldRecolorArtForDarkGarment(['#000000'], false)).toBe(false)
    expect(shouldRecolorArtForDarkGarment(['#ffffff'], true)).toBe(false) // light art already visible
    expect(shouldRecolorArtForDarkGarment([], true)).toBe(false)
  })
})
