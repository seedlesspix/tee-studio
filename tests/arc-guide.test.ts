import { describe, it, expect } from 'vitest'
import { degreesArcGuide, GUIDE_MAX_DEG } from '../app/lib/curvePath'
import { shouldShowArcGuide } from '../app/lib/toolVisibility'

const box = { left: 100, top: 200, width: 400, height: 200 }
const quadAt = (g: { p0: { x: number; y: number }; control: { x: number; y: number }; p2: { x: number; y: number } }, t: number) => {
  const u = 1 - t
  return { x: u * u * g.p0.x + 2 * u * t * g.control.x + t * t * g.p2.x, y: u * u * g.p0.y + 2 * u * t * g.control.y + t * t * g.p2.y }
}

describe('degreesArcGuide — the computed path of a degrees-only arc zone (the guide AND the bake path)', () => {
  it('no arc for 0 / non-finite degrees or an empty box', () => {
    expect(degreesArcGuide(box, 0)).toBeNull()
    expect(degreesArcGuide(box, NaN)).toBeNull()
    expect(degreesArcGuide({ ...box, width: 0 }, 45)).toBeNull()
  })
  it('a frown (positive) peaks ABOVE its ends, centered on the box, roughly 80% of the box wide', () => {
    const g = degreesArcGuide(box, 45)!
    const peak = quadAt(g, 0.5)
    expect(peak.y).toBeLessThan(g.p0.y)
    expect(g.p0.y).toBeCloseTo(g.p2.y, 6)
    expect((g.p0.x + g.p2.x) / 2).toBeCloseTo(300, 6) // box center x
    expect(peak.x).toBeCloseTo(300, 6)
    const chord = g.p2.x - g.p0.x
    expect(chord).toBeGreaterThan(0.9 * 320)
    expect(chord).toBeLessThanOrEqual(320 + 1e-9) // never wider than the assumed text length
    // the arc's bounding box is centered on the box center (the text is baked along this very path)
    expect((peak.y + g.p0.y) / 2).toBeCloseTo(300, 6)
  })
  it('a smile (negative) is the mirror image', () => {
    const f = degreesArcGuide(box, 45)!, s = degreesArcGuide(box, -45)!
    expect(quadAt(s, 0.5).y).toBeGreaterThan(s.p0.y)
    expect(quadAt(s, 0.5).y - 300).toBeCloseTo(300 - quadAt(f, 0.5).y, 6)
  })
  it('a deeper curve sags more; a tiny curve is nearly straight', () => {
    const sag = (d: number) => { const g = degreesArcGuide(box, d)!; return g.p0.y - quadAt(g, 0.5).y }
    expect(sag(90)).toBeGreaterThan(sag(45))
    expect(sag(0.5)).toBeLessThan(0.5)
  })
  it('clamps absurd degrees to the guide maximum (a quadratic cannot trace a circle)', () => {
    const a = degreesArcGuide(box, GUIDE_MAX_DEG)!, b = degreesArcGuide(box, 360)!
    expect(b.p0).toEqual(a.p0); expect(b.p2).toEqual(a.p2); expect(b.control).toEqual(a.control)
  })
})

describe('shouldShowArcGuide — only while working with text on an arc zone', () => {
  it('shows with the caret in the box, or a text selected', () => {
    expect(shouldShowArcGuide({ isArcZone: true, textBoxFocused: true, textSelected: false })).toBe(true)
    expect(shouldShowArcGuide({ isArcZone: true, textBoxFocused: false, textSelected: true })).toBe(true)
  })
  it('hides when nothing is selected and the box is not focused', () => {
    expect(shouldShowArcGuide({ isArcZone: true, textBoxFocused: false, textSelected: false })).toBe(false)
  })
  it('never shows off an arc zone (a Print hat back with no arc)', () => {
    expect(shouldShowArcGuide({ isArcZone: false, textBoxFocused: true, textSelected: true })).toBe(false)
  })
})
