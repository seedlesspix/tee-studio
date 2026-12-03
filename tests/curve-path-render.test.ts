import { describe, it, expect } from 'vitest'
import { createCanvas, loadImage } from 'canvas'
import * as opentype from 'opentype.js'
import { readFileSync } from 'fs'
import path from 'path'
import { renderCurvedArc, type CanvasFactory, type CurveParams, type CurvedArcResult } from '../app/lib/curvedArc'
import { curvedTextToCutPath } from '../app/lib/server/cutFileEngine'
import { bezierControlFromPeak } from '../app/lib/curvePath'

// Type-on-path (Z-hp-2): the raster (curvedArc.ts) and the cut engine (curvedTextToCutPath) both lay
// glyphs along an admin-drawn quadratic via the SAME pathTextLayout — so preview and cut can't drift.
// These lock the new PATH branch in both; the degrees branch is guarded by curved-arc/cut-engine tests.

const nodeFactory: CanvasFactory = (w, h) =>
  createCanvas(Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h))) as unknown as ReturnType<CanvasFactory>

// A frown ∩ path: peak ABOVE the endpoints (lower y = higher on screen), canvas-px space.
const FROWN = () => {
  const p0 = { x: 100, y: 220 }, p2 = { x: 420, y: 220 }, peak = { x: 260, y: 120 }
  return { p0, control: bezierControlFromPeak(p0, peak, p2), p2 }
}
const P = (over: Partial<CurveParams> = {}): CurveParams =>
  ({ curveAmount: 45, fontSize: 48, fontFamily: 'Arial', fill: '#000000', bold: false, italic: false, ...over })

describe('type-on-path — raster', () => {
  it('renders along a drawn path (valid, deterministic PNG)', () => {
    const a = renderCurvedArc('TEAM', P({ path: FROWN() }), nodeFactory)
    const b = renderCurvedArc('TEAM', P({ path: FROWN() }), nodeFactory)
    expect(a.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
    expect(a.width).toBeGreaterThan(0); expect(a.height).toBeGreaterThan(0)
    expect(a.dataUrl).toBe(b.dataUrl)
  })
  it('a path result differs from the degrees fallback', () => {
    const pth = renderCurvedArc('TEAM', P({ path: FROWN() }), nodeFactory)
    const deg = renderCurvedArc('TEAM', P(), nodeFactory) // curveAmount 45, no path
    expect(pth.dataUrl).not.toBe(deg.dataUrl)
  })
  it('a wide frown renders wider than tall (follows the horizontal arc)', () => {
    const r = renderCurvedArc('CHAMPS', P({ path: FROWN() }), nodeFactory)
    expect(r.width).toBeGreaterThan(r.height)
  })
})

// Real font so the cut engine can outline glyphs to vector paths (opentype). Slice to a clean ArrayBuffer
// (pooled Node Buffers share a backing store — the same guard fontBuffer.ts uses).
const _fb = readFileSync(path.resolve(__dirname, '../public/fonts/Arial Bold.ttf'))
const FONT = opentype.parse(_fb.buffer.slice(_fb.byteOffset, _fb.byteOffset + _fb.byteLength))
const canvasBox = { left: 40, top: 60, width: 600, height: 700 }
const phys = { width_in: 11, height_in: 12.83 }
const place = { left: 340, top: 300, scaleX: 1, scaleY: 1, angle: 0 }
const curve = (over: Partial<Parameters<typeof curvedTextToCutPath>[2]> = {}) =>
  ({ curveAmount: 45, fontSizePx: 48, bold: true, italic: false, charSpacing: 0, ...over })

describe('type-on-path — cut engine', () => {
  it('outlines glyphs along the drawn path (non-empty, curved d)', () => {
    const d = curvedTextToCutPath(FONT, 'CHAMPS', curve({ path: FROWN() }), place, canvasBox, phys)
    expect(d.length).toBeGreaterThan(0)
    expect((d.match(/[CQ]/gi) || []).length).toBeGreaterThan(0) // curvy glyphs (C/P/S) outlined as real curves
  })
  it('the path-mode cut differs from the degrees-mode cut', () => {
    const pth = curvedTextToCutPath(FONT, 'TEAM', curve({ path: FROWN() }), place, canvasBox, phys)
    const deg = curvedTextToCutPath(FONT, 'TEAM', curve(), place, canvasBox, phys)
    expect(pth).not.toBe(deg)
  })
  it('is deterministic', () => {
    const a = curvedTextToCutPath(FONT, 'SMITH', curve({ path: FROWN() }), place, canvasBox, phys)
    const b = curvedTextToCutPath(FONT, 'SMITH', curve({ path: FROWN() }), place, canvasBox, phys)
    expect(a).toBe(b)
  })
})

// ── The letters stand ON the path (2026-12-02, Denise: "make the text sit on the guide line") ───────────────
// A flat "arc" (peak on the chord) is a straight baseline at y = 200, so where the letter bottoms land is exact.
const FLAT = () => {
  const p0 = { x: 100, y: 200 }, p2 = { x: 420, y: 200 }
  return { p0, control: bezierControlFromPeak(p0, { x: 260, y: 200 }, p2), p2 }
}
const BOLD = (over: Partial<CurveParams> = {}) => P({ bold: true, ...over })
// Decode the baked PNG → inked extents in CANVAS units (crop offset applied, density divided out).
async function inkBox(r: CurvedArcResult) {
  const img = await loadImage(r.dataUrl)
  const c = createCanvas(img.width, img.height); const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0)
  const d = ctx.getImageData(0, 0, img.width, img.height).data
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1
  const colBottom = new Map<number, number>()
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (d[(y * img.width + x) * 4 + 3] > 10) {
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y
    colBottom.set(x, y)
  }
  const D = r.density
  return {
    left: r.offsetX + minX / D, right: r.offsetX + (maxX + 1) / D, top: r.offsetY + minY / D, bottom: r.offsetY + (maxY + 1) / D,
    bottomAt: (canvasX: number) => { const y = colBottom.get(Math.round((canvasX - r.offsetX) * D)); return y == null ? null : r.offsetY + (y + 1) / D },
  }
}

describe('type-on-path — the letters stand ON the path', () => {
  it('flat path: flat-bottomed capitals end at the path (their baseline), centered along it, standing above it', async () => {
    const b = await inkBox(renderCurvedArc('HHHH', BOLD({ path: FLAT() }), nodeFactory))
    expect(Math.abs(b.bottom - 200)).toBeLessThan(1.01)   // the baseline IS the path (anti-aliased edge ≤ 1 px)
    expect(b.top).toBeLessThan(200 - 25)                   // cap height stands above the line (48 px Arial ≈ 34 px)
    expect(Math.abs((b.left + b.right) / 2 - 260)).toBeLessThan(1.01) // centered on the chord midpoint
  })
  it('a density-2 bake reports the same canvas-unit baseline', async () => {
    const r = renderCurvedArc('HHHH', BOLD({ path: FLAT() }), nodeFactory, 2)
    const b = await inkBox(r)
    expect(r.density).toBe(2)
    expect(Math.abs(b.bottom - 200)).toBeLessThan(0.76)
  })
  it('frown: a lone stem at the peak has its bottom on the peak point', async () => {
    const b = await inkBox(renderCurvedArc('I', BOLD({ path: FROWN() }), nodeFactory))
    const bottom = b.bottomAt(260)
    expect(bottom).not.toBeNull()
    expect(Math.abs(bottom! - 120)).toBeLessThan(1.01) // peak (260,120); the tangent is horizontal there
  })
  it('the cut engine ends the same glyphs on the same line (preview/cut parity at the baseline)', async () => {
    const r = renderCurvedArc('HHHH', BOLD({ path: FLAT() }), nodeFactory)
    // identity physical mapping: 1 canvas px = 1 output px at 300 dpi; the image CENTER is what the cut anchors to
    const box = { left: 0, top: 0, width: 680, height: 850 }, ph = { width_in: 680 / 300, height_in: 850 / 300 }
    const center = { left: r.offsetX + r.width / 2, top: r.offsetY + r.height / 2, scaleX: 1, scaleY: 1, angle: 0 }
    const d = curvedTextToCutPath(FONT, 'HHHH', curve({ path: FLAT(), fontSizePx: 48 }), center, box, ph)
    const ys = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number).filter((_, i) => i % 2 === 1)
    expect(Math.abs(Math.max(...ys) - 200)).toBeLessThan(1.5)
  })
})
