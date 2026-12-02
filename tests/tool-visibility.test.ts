import { describe, it, expect } from 'vitest'
import { areaHasArc, hasDrawnArc, hiddenToolKeys } from '../app/lib/toolVisibility'

describe('areaHasArc — a zone is an arc zone only when its area configures one', () => {
  it('no curve fields → not an arc (a Print hat back with nothing configured is a plain box)', () => {
    expect(areaHasArc({ curve_degrees: null, curve_path: null })).toBe(false)
    expect(areaHasArc({})).toBe(false)
    expect(areaHasArc(null)).toBe(false)
    expect(areaHasArc(undefined)).toBe(false)
  })
  it('0 degrees is not an arc either', () => {
    expect(areaHasArc({ curve_degrees: 0 })).toBe(false)
  })
  it('a non-zero degrees value is an arc (either sign)', () => {
    expect(areaHasArc({ curve_degrees: 45 })).toBe(true)
    expect(areaHasArc({ curve_degrees: -30 })).toBe(true)
  })
  it('a fully drawn path is an arc, even with degrees null', () => {
    const path = { p0: { x: 1, y: 2 }, peak: { x: 5, y: 0 }, p2: { x: 9, y: 2 } }
    expect(hasDrawnArc({ curve_path: path })).toBe(true)
    expect(areaHasArc({ curve_degrees: null, curve_path: path })).toBe(true)
  })
  it('a half-drawn path (missing a point) is ignored', () => {
    expect(hasDrawnArc({ curve_path: { p0: { x: 1, y: 2 }, p2: { x: 9, y: 2 } } })).toBe(false)
    expect(areaHasArc({ curve_degrees: null, curve_path: { p0: { x: 1, y: 2 }, p2: { x: 9, y: 2 } } })).toBe(false)
  })
})

describe('hiddenToolKeys — tools follow the method, not the zone (except Names on a hat back)', () => {
  it('Print on a hat back with art available: everything but Names is offered', () => {
    expect(hiddenToolKeys({ printMethod: 'screen_print', zone: 'hat_back', artAvailable: true, namesNumbersEnabled: true }))
      .toEqual(['names'])
  })
  it('Print on the front: nothing hidden', () => {
    expect(hiddenToolKeys({ printMethod: 'screen_print', zone: 'front', artAvailable: true, namesNumbersEnabled: true }))
      .toEqual([])
  })
  it('Embroidery with no embroidery art: text only (Upload, Names and Art hidden)', () => {
    expect(hiddenToolKeys({ printMethod: 'embroidery', zone: 'front', artAvailable: false, namesNumbersEnabled: true }))
      .toEqual(['upload', 'names', 'clipart'])
  })
  it('Embroidery once art is tagged for it: Art comes back by itself', () => {
    expect(hiddenToolKeys({ printMethod: 'embroidery', zone: 'hat_back', artAvailable: true, namesNumbersEnabled: true }))
      .toEqual(['upload', 'names'])
  })
  it('art availability not known yet → Art is NOT hidden on a guess', () => {
    expect(hiddenToolKeys({ printMethod: 'screen_print', zone: 'front', artAvailable: undefined, namesNumbersEnabled: true }))
      .toEqual([])
  })
  it('template with Names & Numbers off hides Names once (no duplicates)', () => {
    expect(hiddenToolKeys({ printMethod: 'screen_print', zone: 'hat_back', artAvailable: true, namesNumbersEnabled: false }))
      .toEqual(['names'])
    expect(hiddenToolKeys({ printMethod: 'embroidery', zone: 'hat_back', artAvailable: false, namesNumbersEnabled: false }))
      .toEqual(['upload', 'names', 'clipart'])
  })
})
