// Type-on-path glyph placement — the SHARED geometry for a curved text that follows an ADMIN-DRAWN arc
// (the hat-back "type on path" model). Both the on-screen raster (curvedArc.ts) and the production cut
// file (server/cutFileEngine.ts) call this, so preview and cut can't drift — the same guarantee
// curveGeometry.ts gives the older fixed-degrees model.
//
// KEY DIFFERENCE from the degrees model: there, radius = textLength / fixedAngle, so curvature changes
// with text length (short text curls sharply). HERE the PATH is fixed (drawn per template on the mockup);
// the text renders at a FIXED height with its BASELINE on the path (the letters stand on the line), centered
// along it, shrinking only if it would overrun. The path controls placement + curvature, NOT size. The curvature belongs to the hat, not the text.
//
// SIGN CONVENTION (app-wide, matches the customer Curve slider + the degrees fallback): a POSITIVE curve
// is a FROWN ∩ (what sits over a cap opening); negative is a smile ∪. The path model itself carries NO
// signed number — the drawn bulge direction IS the shape (bulge above the endpoints = frown ∩, below =
// smile ∪) — but the "frown over the opening" intent is identical, so the two models never disagree.
//
// The path is a quadratic Bézier P0..C..P2 (C = control point). The admin draws 2 endpoints + a PEAK that
// lies ON the curve (the visual bulge); bezierControlFromPeak() converts that to C. We sample the curve to
// a polyline, walk it by arc length, center the run, auto-shrink to fit, and return each glyph's CENTER
// point + baseline tangent angle IN THE PATH'S COORDINATE SPACE. The caller translates to (x,y), rotates
// by angle, and draws the glyph horizontally centered with its BASELINE at that point (textAlign center,
// textBaseline alphabetic; the cut engine pivots at the baseline too) — so the drawn arc is literally the
// line the letters stand on, the same line the dotted guide shows (Denise, 2026-12-02; it used to be the
// em-middle, which ran the guide through the letters). This function is unit-agnostic: control points and
// glyph widths must be in the same units (the designer uses canvas px).

export interface Pt { x: number; y: number }
export interface GlyphPlacement { x: number; y: number; angle: number } // angle radians = baseline tangent
export interface PathTextLayout {
  glyphs: GlyphPlacement[]
  scale: number       // ≤ 1 when the text was shrunk to fit the path length; the caller scales the font by it
  pathLength: number
}

// A PEAK point that lies ON the quadratic at t=0.5 → the Bézier control point. B(0.5) = (P0 + 2C + P2)/4,
// so C = 2·peak − (P0 + P2)/2. (A flatter peak → a wider, ovaler arc; a straight peak → a straight line.)
export function bezierControlFromPeak(p0: Pt, peak: Pt, p2: Pt): Pt {
  return { x: 2 * peak.x - (p0.x + p2.x) / 2, y: 2 * peak.y - (p0.y + p2.y) / 2 }
}

const SAMPLES = 256 // polyline resolution — fine enough that arc-length + tangent are smooth at print scale

function quadAt(p0: Pt, c: Pt, p2: Pt, t: number): Pt {
  const u = 1 - t
  return {
    x: u * u * p0.x + 2 * u * t * c.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * c.y + t * t * p2.y,
  }
}

// Sample the quadratic to a polyline + cumulative arc length (cum[i] = length from start to pts[i]).
function samplePath(p0: Pt, c: Pt, p2: Pt): { pts: Pt[]; cum: number[] } {
  const pts: Pt[] = []
  const cum: number[] = []
  let len = 0
  for (let i = 0; i <= SAMPLES; i++) {
    const pt = quadAt(p0, c, p2, i / SAMPLES)
    if (i > 0) len += Math.hypot(pt.x - pts[i - 1].x, pt.y - pts[i - 1].y)
    pts.push(pt)
    cum.push(len)
  }
  return { pts, cum }
}

// Point + tangent angle at arc-length s along the polyline (s clamped to [0, total]).
function atLength(pts: Pt[], cum: number[], s: number): GlyphPlacement {
  const total = cum[cum.length - 1]
  const ss = Math.max(0, Math.min(total, s))
  let i = 0
  while (i < cum.length - 2 && cum[i + 1] < ss) i++
  const segLen = cum[i + 1] - cum[i] || 1
  const f = (ss - cum[i]) / segLen
  const a = pts[i], b = pts[i + 1]
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  }
}

// Lay `glyphWidths` (advance widths in render order) along the drawn quadratic path. Spacing matches the
// circular model exactly (spacingPx after EACH glyph → totalEff = Σwidth + spacing·n).
export function pathTextLayout(p0: Pt, control: Pt, p2: Pt, glyphWidths: number[], spacingPx: number): PathTextLayout {
  const { pts, cum } = samplePath(p0, control, p2)
  const pathLength = cum[cum.length - 1]
  if (!glyphWidths.length || pathLength <= 0) return { glyphs: [], scale: 1, pathLength }

  const totalWidth = glyphWidths.reduce((a, b) => a + b, 0)
  const totalEff = totalWidth + spacingPx * glyphWidths.length
  // FIXED letter height: the text renders at its given size, CENTERED on the arc — the arc controls
  // placement + curvature, not size. Only shrink when the text would overrun the path (long words). Short
  // words sit centered at full size, not ballooned to fill — the size comes from a set per-zone height.
  const scale = totalEff > pathLength ? pathLength / totalEff : 1
  const w = glyphWidths.map(g => g * scale)
  const sp = spacingPx * scale
  const effTotal = totalEff * scale // = min(totalEff, pathLength)

  let s = (pathLength - effTotal) / 2 // center the run on the path
  const glyphs: GlyphPlacement[] = []
  for (let i = 0; i < w.length; i++) {
    glyphs.push(atLength(pts, cum, s + w[i] / 2)) // the glyph's horizontal center sits on the path (its baseline rides the curve)
    s += w[i] + sp
  }
  return { glyphs, scale, pathLength }
}

// A NUDGED type-on-path text (2026-12-02, Denise: "attached to the arch … but nudgeable"): the image is baked ON
// the path (its center = `_curveAnchor`) and the customer may then drag it. The nudge is DERIVED — current center
// minus the anchor — never stored, so a print-box clamp or a re-bake can never leave it stale. The dotted guide is
// the path shifted by the same nudge, and the cut engine anchors glyphs to the image center, so letters, guide and
// cut all move together. Missing / non-finite inputs (legacy objects without an anchor) read as un-nudged.
export function curveNudge(center: Pt | null | undefined, anchor: Pt | null | undefined): Pt {
  const ok = (p: Pt | null | undefined): p is Pt => !!p && Number.isFinite(p.x) && Number.isFinite(p.y)
  return ok(center) && ok(anchor) ? { x: center.x - anchor.x, y: center.y - anchor.y } : { x: 0, y: 0 }
}
export function shiftPath<T extends { p0: Pt; control: Pt; p2: Pt }>(path: T, by: Pt): T {
  if (!by.x && !by.y) return path
  const mv = (p: Pt): Pt => ({ x: p.x + by.x, y: p.y + by.y })
  return { ...path, p0: mv(path.p0), control: mv(path.control), p2: mv(path.p2) }
}

// The PATH for a degrees-only configuration (no drawn arc): used BOTH as the dotted guide the designer shows
// while the customer works with text AND as the type-on-path the text is baked along (2026-12-02, Denise: "make
// the text sit on the guide line") — one quadratic for both, so they cannot disagree. Centered in the print box,
// spanning `fraction` of its width along the chord, subtending |degrees| (clamped to GUIDE_MAX_DEG: one
// quadratic cannot trace a near-circle). Positive = frown ∩ (peak above the ends), negative = smile ∪ (the
// slider's sign convention). Null for 0 / non-finite degrees or an empty box (= no arc, nothing to show).
export const GUIDE_MAX_DEG = 150
export interface GuideBox { left: number; top: number; width: number; height: number }
export function degreesArcGuide(box: GuideBox, degrees: number, fraction = 0.8): { p0: Pt; control: Pt; p2: Pt } | null {
  if (!Number.isFinite(degrees) || degrees === 0 || !(box.width > 0)) return null
  const theta = Math.max((Math.min(GUIDE_MAX_DEG, Math.abs(degrees)) * Math.PI) / 180, 1e-3)
  const half = theta / 2
  const r = (box.width * fraction) / theta // radius from the assumed text length ÷ angle (the degrees model's rule)
  const chord = 2 * r * Math.sin(half)
  const sag = r * (1 - Math.cos(half))
  const cx = box.left + box.width / 2
  const cy = box.top + box.height / 2
  const frown = degrees > 0
  const endY = frown ? cy + sag / 2 : cy - sag / 2
  const peakY = frown ? cy - sag / 2 : cy + sag / 2
  const p0 = { x: cx - chord / 2, y: endY }
  const p2 = { x: cx + chord / 2, y: endY }
  const peak = { x: cx, y: peakY }
  return { p0, control: bezierControlFromPeak(p0, peak, p2), p2 }
}
