// Background for the bench's LAYOUT/REFERENCE renders (Layout/*.svg in the production bundle) — PURE.
//
// The layout sheet used to draw only a dashed border on a transparent artboard, so white artwork / text (the
// default ink on every dark garment) was invisible in any viewer with a white page (Denise, 2026-12-05). The
// sheet is a reference, never a machine file, so it can carry a visible background: the order's actual
// garment color when it is known and dark enough for white ink to read on it, else a light grey. The grey
// still shows white (and black) ink, so a missing or pale garment color never loses artwork again.
//
// Cut SVGs, customer previews and anything that reaches a machine or the cart are NOT touched by this.
import { perceivedLuma } from './ink'

export const LAYOUT_FALLBACK_GREY = '#d0d0d0'
// A garment lighter than this (perceived luma 0–255) would not show white ink — fall back to the grey.
export const LAYOUT_GARMENT_MAX_LUMA = 180
// Border + annotation color per background: light marks on a dark sheet, dark marks on a light one.
export const LAYOUT_MARK_ON_DARK = '#ffffff'
export const LAYOUT_MARK_ON_LIGHT = '#666666'

export type LayoutBackground = {
  /** The fill to paint under the artwork. */
  fill: string
  /** Where it came from — the bench note names the garment when it is the real color. */
  source: 'garment' | 'grey'
  /** Stroke for the dashed print-box border so it stays visible on either background. */
  mark: string
}

// Normalize #rgb / #rrggbb (with or without '#') to lowercase #rrggbb, or null.
export function normalizeHex(hex: string | null | undefined): string | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec((hex || '').trim())
  if (!m) return null
  const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1]
  return '#' + h.toLowerCase()
}

export function layoutBackground(garmentHex: string | null | undefined): LayoutBackground {
  const hex = normalizeHex(garmentHex)
  const L = hex ? perceivedLuma(hex) : null
  if (hex && L != null && L <= LAYOUT_GARMENT_MAX_LUMA) {
    return { fill: hex, source: 'garment', mark: L < 128 ? LAYOUT_MARK_ON_DARK : LAYOUT_MARK_ON_LIGHT }
  }
  return { fill: LAYOUT_FALLBACK_GREY, source: 'grey', mark: LAYOUT_MARK_ON_LIGHT }
}
