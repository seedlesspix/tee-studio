import { describe, it, expect } from 'vitest'
import { lowResNotesForOrder, lowResNotesForSide, uploadDisplayName } from '../app/lib/orderLowRes'
import { boxFromSnapshot } from '../app/lib/server/cutFileGeometry'

// A tee front box: 12 × 15 in, frozen as the template's natural-px area on a 2000×2000 mockup.
const snap = { x_px: 600, y_px: 500, width_px: 800, height_px: 1000, width_in: 12, height_in: 15 }
const box = boxFromSnapshot(snap)
const json = (objects: unknown[]) => JSON.stringify({ version: '7', objects })
const raster = (w: number, h: number, placedWidthFraction: number, extra: Record<string, unknown> = {}) => ({
  type: 'Image', width: w, height: h, scaleX: (box.width * placedWidthFraction) / w, scaleY: (box.width * placedWidthFraction) / w,
  _uploadSrc: 'https://res.cloudinary.com/demo/image/upload/v1/abc123.jpg', ...extra,
})

describe('lowResNotesForSide — the order page agrees with the designer and the bench', () => {
  it('a 3000-px photo across the full 12-in box is 250 DPI → fine', () => {
    expect(lowResNotesForSide('front', json([raster(3000, 3000, 1)]), snap)).toEqual([])
  })
  it('a 1000-px image stretched across 12 in is ~83 DPI → placed-size warning with the DPI', () => {
    const n = lowResNotesForSide('front', json([raster(1000, 1000, 1)]), snap)
    expect(n).toHaveLength(1)
    expect(n[0]).toMatchObject({ side: 'front', tier: 'placed', srcW: 1000 })
    expect(n[0].dpi).toBeGreaterThanOrEqual(82)
    expect(n[0].dpi).toBeLessThanOrEqual(84)
  })
  it('a tiny file is "small" no matter how small it is placed; uploaded SVGs are never flagged', () => {
    expect(lowResNotesForSide('front', json([raster(200, 200, 0.1)]), snap)[0]).toMatchObject({ tier: 'small', srcW: 200, srcH: 200 })
    expect(lowResNotesForSide('front', json([raster(200, 200, 1, { _isVectorUpload: true })]), snap)).toEqual([])
  })
  it('one note per file (the worst placement wins); clipart and text are ignored', () => {
    const n = lowResNotesForSide('front', json([raster(1000, 1000, 0.3), raster(1000, 1000, 1), { type: 'IText', text: 'hi' }, { type: 'Image', width: 1500, height: 1500, scaleX: 0.3, scaleY: 0.3, _isSvg: true }]), snap)
    expect(n).toHaveLength(1)
    expect(n[0].tier).toBe('placed')
  })
  it('no snapshot (legacy metafield product) or bad JSON → no notes, never a throw', () => {
    expect(lowResNotesForSide('front', json([raster(100, 100, 1)]), null)).toEqual([])
    expect(lowResNotesForSide('front', '{not json', snap)).toEqual([])
  })
})

describe('lowResNotesForOrder', () => {
  it('walks front, back and extra zones (zone canvas_json may be an object, not a string)', () => {
    const notes = lowResNotesForOrder({
      canvas_json_front: json([raster(1000, 1000, 1)]),
      canvas_json_back: json([raster(3000, 3000, 1)]),
      print_area_front: snap, print_area_back: snap,
      zones: { left_sleeve: { canvas_json: { objects: [raster(200, 200, 0.5)] }, print_area: { ...snap, width_in: 4, height_in: 4 } } },
    })
    expect(notes.map(n => `${n.side}:${n.tier}`)).toEqual(['front:placed', 'left_sleeve:small'])
  })
})

describe('uploadDisplayName', () => {
  it('prefers the customer filename, else the hosted basename, never a data URI', () => {
    expect(uploadDisplayName({ _uploadName: 'Logo final.png', _uploadSrc: 'https://x/y/abc.png' })).toBe('Logo final.png')
    expect(uploadDisplayName({ _uploadSrc: 'https://x/y/abc%20def.png?v=1' })).toBe('abc def.png')
    expect(uploadDisplayName({ _uploadSrc: 'data:image/png;base64,AAA' })).toBe('image')
  })
})
