// Ink defaults + SVG fill inspection — PURE helpers for the designer's "what color should new artwork be"
// decisions (pre-launch review D-25/D-26, Denise 2026-11-30: default text/thread AND library art must be
// visible on a dark garment). The designer owns the state; this file owns the arithmetic, so it is testable.

// Perceived luminance (0–255) of a #rgb / #rrggbb hex, or null when unparseable. Same Rec. 601 weights the
// cut-lens "dark garment" hint has always used, so every dark/light judgment in the designer agrees.
export function perceivedLuma(hex: string | null | undefined): number | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec((hex || '').trim())
  if (!m) return null
  const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1]
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b
}

// "Dark" = perceived luminance under 110 (black, navy, maroon, forest, charcoal…). Unparseable → false, so an
// unknown garment hex never flips the defaults by accident.
export const DARK_LUMA_THRESHOLD = 110
export function isDarkHex(hex: string | null | undefined, threshold = DARK_LUMA_THRESHOLD): boolean {
  const L = perceivedLuma(hex)
  return L != null && L < threshold
}

export type InkColor = { label: string; hex: string }

// The default ink for new text / thread / recolored art: the palette's White on a dark garment, its Black
// otherwise — by label when the palette has them (both the print and the embroidery palettes do), else the
// lightest / darkest swatch by luminance. null only when the palette is empty.
export function defaultInk(colors: readonly InkColor[], dark: boolean): string | null {
  if (!colors.length) return null
  const byLabel = colors.find(c => c.label.trim().toLowerCase() === (dark ? 'white' : 'black'))
  if (byLabel) return byLabel.hex
  let best: InkColor | null = null, bestL = dark ? -1 : 256
  for (const c of colors) {
    const L = perceivedLuma(c.hex)
    if (L == null) continue
    if (dark ? L > bestL : L < bestL) { best = c; bestL = L }
  }
  return (best ?? colors[0]).hex
}

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000', yellow: '#ffff00',
  gray: '#808080', grey: '#808080', navy: '#000080', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb',
  silver: '#c0c0c0', maroon: '#800000', lime: '#00ff00', teal: '#008080', aqua: '#00ffff', cyan: '#00ffff',
  magenta: '#ff00ff', fuchsia: '#ff00ff', brown: '#a52a2a', gold: '#ffd700',
}

// One fill value → normalized #rrggbb, 'none' for no paint, or null when it is something this scan can't
// evaluate (gradient url(), currentColor, inherit, an unknown name…).
export function normalizeFill(raw: string): string | 'none' | null {
  const v = raw.trim().toLowerCase().replace(/^['"]|['"]$/g, '')
  if (!v) return null
  if (v === 'none' || v === 'transparent') return 'none'
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v)
  if (hex) return '#' + (hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1])
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(v)
  if (rgb) return '#' + [rgb[1], rgb[2], rgb[3]].map(n => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')
  return NAMED[v] ?? null
}

// Every distinct fill color an SVG file paints with, as normalized #rrggbb — or null when the file uses
// something the scan can't read (CSS classes / <style>, gradients, currentColor, unknown names), in which case
// the caller must leave the art's colors alone. A file with NO fill anywhere paints SVG-default black.
// Reads presentation attributes (`fill="…"`) and inline styles (`style="fill:…"`), the two forms the library's
// file-prep rules (SHOP_MANUAL → Art Library) allow.
export function svgFillColors(svgText: string): string[] | null {
  if (/<style[\s>]/i.test(svgText) || /\bclass\s*=/i.test(svgText)) return null
  const out = new Set<string>()
  let sawPaint = false
  const consider = (raw: string): boolean => {
    const n = normalizeFill(raw)
    if (n == null) return false
    sawPaint = true
    if (n !== 'none') out.add(n)
    return true
  }
  for (const m of svgText.matchAll(/\sfill\s*=\s*("([^"]*)"|'([^']*)')/gi)) if (!consider(m[2] ?? m[3] ?? '')) return null
  for (const m of svgText.matchAll(/\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const style = m[2] ?? m[3] ?? ''
    for (const d of style.matchAll(/(?:^|;)\s*fill\s*:\s*([^;]+)/gi)) if (!consider(d[1])) return null
  }
  if (!sawPaint) return ['#000000']
  return [...out]
}

// Should freshly placed library art be recolored for a dark garment? Only when the whole file is ONE dark
// color (a two-color file keeps its own colors; light art is already visible). `fills` null = unreadable → no.
export function shouldRecolorArtForDarkGarment(fills: string[] | null, garmentDark: boolean): boolean {
  if (!garmentDark || !fills) return false
  if (fills.length !== 1) return false
  return isDarkHex(fills[0])
}
