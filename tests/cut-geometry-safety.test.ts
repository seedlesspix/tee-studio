import { describe, it, expect } from 'vitest'
import { safePathData, CutGeometryError as EngineGeometryError } from '../app/lib/server/cutFileEngine'
import { assembleCutSvgUnioned, assembleLayeredCutSvg, CutGeometryError } from '../app/lib/server/cutBoolean'

const phys = { width_in: 12, height_in: 17 }

describe('safePathData — opentype 2.0 NaN rounding (order #17540, 2026-12-10)', () => {
  it('a coordinate within 1e-6 of a whole number serialises as that number, never NaN', () => {
    // opentype's own toPathData turns 1650.0000001 into "NaN" (string-arithmetic rounding on "1e-7").
    const d = safePathData([{ type: 'M', x: 1650.0000001, y: 10 }, { type: 'Q', x1: 0.0000001, y1: 5.5, x: 20, y: 20 }, { type: 'Z' }], 2)
    expect(d).not.toMatch(/NaN/)
    expect(d).toContain('M1650 10')
    expect(d).toContain('Q0 5.50 20 20')
  })
  it('refuses non-finite input instead of emitting a corrupt path', () => {
    expect(() => safePathData([{ type: 'M', x: NaN, y: 1 }], 2)).toThrow(EngineGeometryError)
    expect(() => safePathData([{ type: 'L', x: Infinity, y: 1 }], 2)).toThrow(EngineGeometryError)
  })
  it('ordinary coordinates are unchanged', () => {
    expect(safePathData([{ type: 'M', x: 12.345, y: -0.004 }, { type: 'L', x: 100, y: 200.5 }], 2)).toBe('M12.35 0L100 200.50')
  })
})

describe('cut assembly — one bad layer cannot crash the bundle', () => {
  const GOOD = 'M100 100 L300 100 L300 300 L100 300 Z'
  it('path data carrying NaN is a typed, loud failure (nothing valid to fall back to)', () => {
    expect(() => assembleCutSvgUnioned([{ d: 'M100 100 Q200 NaN 300 300 Z', fill: '#fff' }], phys)).toThrow(CutGeometryError)
    expect(() => assembleLayeredCutSvg([{ name: 'Vinyl', fill: '#fff', d: 'M1 1 L2 Infinity Z' }], phys)).toThrow(CutGeometryError)
  })
  it('when paper cannot parse a layer, the raw outlines ship un-merged and a note is reported', () => {
    const notes: string[] = []
    // A truncated arc: finite numbers only, yet paper throws the exact production error
    // ("Cannot read properties of null (reading 'getDirectedAngle')").
    const bad = 'M100 100 L200 100 a 300 300 Z'
    let svg = ''
    expect(() => { svg = assembleCutSvgUnioned([{ d: bad, fill: '#fff' }, { d: GOOD, fill: '#000' }], phys, { onNote: n => notes.push(n) }) }).not.toThrow()
    expect(svg).toContain('<svg')
    expect((svg.match(/<path/g) || []).length).toBe(2) // the healthy layer is merged as usual, the bad one ships raw
    expect(svg).toContain('d="M100 100 L200 100 a 300 300 Z"') // the raw outline shipped as-is
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatch(/could not be merged automatically/)
    expect(notes[0]).toMatch(/Pathfinder/)
  })
  it('the mirrored fallback flips the raw layer with a transform and says so', () => {
    const notes: string[] = []
    const svg = assembleCutSvgUnioned([{ d: 'M1 1 L2 2 a 3 3 Z', fill: '#fff' }], phys, { mirror: true, onNote: n => notes.push(n) })
    expect(svg).toContain('transform="matrix(-1 0 0 1 3600 0)"')
    expect(notes[0]).toMatch(/mirrored copy/)
  })
  it('healthy geometry is untouched by the guard (no notes)', () => {
    const notes: string[] = []
    const svg = assembleCutSvgUnioned([{ d: GOOD, fill: '#000' }], phys, { onNote: n => notes.push(n) })
    expect(notes).toEqual([])
    expect(svg).toContain('fill="#000"')
  })
})
