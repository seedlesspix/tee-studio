import { describe, it, expect } from 'vitest'
import { cascadeSpawn, fitFactor } from '../app/lib/spawn'

const box = { cx: 340, cy: 400, w: 400, h: 500 } // a tee-sized print box in canvas px

describe('cascadeSpawn — new art never lands exactly on existing art', () => {
  it('empty box → dead center', () => {
    expect(cascadeSpawn([], box, 200, 200)).toEqual({ x: 340, y: 400 })
  })
  it('center taken → one step down-right; two taken → two steps', () => {
    const step = 400 * 0.06
    expect(cascadeSpawn([{ x: 340, y: 400 }], box, 200, 200)).toEqual({ x: 340 + step, y: 400 + step })
    const second = cascadeSpawn([{ x: 340, y: 400 }, { x: 340 + step, y: 400 + step }], box, 200, 200)
    expect(second).toEqual({ x: 340 + 2 * step, y: 400 + 2 * step })
  })
  it('an object elsewhere in the box does not block the center', () => {
    expect(cascadeSpawn([{ x: 200, y: 250 }], box, 200, 200)).toEqual({ x: 340, y: 400 })
  })
  it('never pushes the new object outside the box', () => {
    // a near-full-size object has almost no room to move: stays (clamped) even though the center is taken
    const p = cascadeSpawn([{ x: 340, y: 400 }], box, 390, 490)
    expect(p.x - 340).toBeLessThanOrEqual(5)
    expect(p.y - 400).toBeLessThanOrEqual(5)
    // a half-size object cascades but its far edge stays inside the box
    const many = Array.from({ length: 12 }, (_, k) => ({ x: 340 + k * 24, y: 400 + k * 24 }))
    const q = cascadeSpawn(many, box, 200, 250)
    expect(q.x + 100).toBeLessThanOrEqual(box.cx + box.w / 2 + 1e-9)
    expect(q.y + 125).toBeLessThanOrEqual(box.cy + box.h / 2 + 1e-9)
  })
})

describe('fitFactor', () => {
  it('shrinks to the tighter axis, never enlarges, tolerates junk', () => {
    expect(fitFactor(1500, 1000, 200, 250)).toBeCloseTo(200 / 1500)
    expect(fitFactor(100, 100, 200, 250)).toBe(1)
    expect(fitFactor(0, 100, 200, 250)).toBe(1)
  })
})
