// Cutter-ready assembly (Phase 5). Turns the raw per-object cut paths into what the store's
// Roland actually wants, so files arrive with ZERO manual prep:
//   1. per color layer, UNION all shapes into one merged outline — overlaps gone, so the blade
//      cuts one path, not buried internal edges (the store's Pathfinder-Unite step);
//   2. CROP mathematically to the print box — flat geometry, NO <clipPath>/clip-path mask for
//      the cutter to choke on (the store's delete-the-clip step);
//   3. optionally MIRROR for heat-transfer vinyl — baked into the coordinates, not a transform
//      attribute (the store's flip step).
// ⚠️ CURVE FIDELITY: paper's boolean ops (unite/intersect) RE-TRACE the path and re-fit shallow
// curves into flat segments (a smooth "o" counter came out squared-off). So we gate them on ACTUAL
// geometry — union ONLY when a color layer self-overlaps (edges cross), crop ONLY when it crosses
// the print-box edge. Non-overlapping art fully inside the box runs NO boolean → curves stay exact
// (identical to the layout glyph). Holes and curves are preserved. Fresh PaperScope per call =
// concurrency-safe.
import paper from 'paper-jsdom'
import type { CutPath, PhysBox } from './cutFileEngine'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const idSafe = (fill: string) => fill.replace(/[^A-Za-z0-9]+/g, '_').replace(/^(\d)/, '_$1')

// 🚨 opentype's toPathData returns each contour to its start point but emits NO closepath ('Z'), so
// paper parses them as OPEN subpaths. When a boolean op (unite/intersect) then closes such a subpath,
// it replaces the contour's FINAL CURVE with a straight closing line — notching rounded features (an
// "O" counter, an "S" tail, cursive bowls) while straight-edged glyphs look fine. Every cut shape is a
// closed fill, so force an explicit Z on each subpath before paper sees it. Harmless where no boolean
// runs (endpoint already coincides with start → zero-length close) and idempotent if a Z is present.
const closeSubpaths = (d: string): string =>
  !d ? d : d.split(/(?=[Mm])/).map(s => {
    const t = s.trim()
    return !t ? '' : /[Zz]\s*$/.test(t) ? t : t + 'Z'
  }).filter(Boolean).join('')

// Phase 2 (cut model): assemble EXPLICITLY-NAMED layers into ONE Illustrator-ready SVG — so a mixed
// raster order lands as a single file whose Layers panel reads "Contour", "Vinyl #hex", "Cut #hex", and
// the bench sees every make-up option in one place (Denise 2026-08-27). Same per-layer union/crop/mirror
// treatment and the same physical 300-DPI space as assembleCutSvgUnioned; the only difference is the group
// carries the caller's name instead of one derived from the fill.
// `reorient`: normalize subpath winding for the nonzero fill rule BEFORE any boolean/output. potrace emits
// hole subpaths (letter counters) with the SAME winding as their outer contour, which nonzero fills in
// solid (opentype vector paths already wind holes opposite, so they don't need this). paper's reorient()
// makes nested subpaths wind opposite so nonzero renders the holes correctly AND they survive crop/union.
// A layer's path data must be finite before paper sees it: a "NaN" token parses as an ARC command ("a")
// and paper throws deep inside arcTo (order #17540, 2026-12-10). Nothing valid can be recovered from
// non-finite geometry, so this is a loud, typed failure the caller lists as COULD NOT GENERATE.
export class CutGeometryError extends Error {}
const assertFinite = (d: string, what: string) => {
  if (/NaN|Infinity/.test(d)) throw new CutGeometryError(`${what}: path data is not finite`)
}

export type AssembleOpts = {
  dpi?: number
  mirror?: boolean
  // Called once per layer that had to FALL BACK (paper could not parse or merge it). The fallback emits the
  // layer's raw outlines un-merged and un-cropped (mirrored by a transform attribute, not baked), so the
  // bundle still downloads; the note goes into OrderInfo.txt so the bench knows to Unite in Illustrator.
  onNote?: (note: string) => void
}

// Build one layer's path data with paper (merge overlaps / crop / mirror) or, if paper throws on it, fall
// back to the raw outlines. Returns the <path>/<g> inner markup for the layer or '' when empty.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function layerMarkup(scope: any, box: any, d: string, fill: string, label: string, reorient: boolean, viewW: number, viewH: number, opts: AssembleOpts): string {
  const closed = closeSubpaths(d)
  assertFinite(closed, label)
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const combined: any = scope.PathItem.create(closed)
    if (reorient && typeof combined.reorient === 'function') combined.reorient()
    const selfCrosses = (combined.getCrossings ? combined.getCrossings() : combined.getIntersections()).length > 0
    const insideBox = box.bounds.contains(combined.bounds)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let region: any = combined
    if (selfCrosses) { const empty = new scope.Path(); region = region.unite(empty); empty.remove() } // merge overlaps (holes preserved via winding)
    if (!insideBox) region = region.intersect(box)      // crop = mathematical print-box mask (only when it overflows)
    if (opts.mirror) region.scale(-1, 1, new scope.Point(viewW / 2, viewH / 2)) // flip for HTV
    const out = region.pathData || ''
    if (region !== combined) combined.remove()
    region.remove()
    return out ? `    <path fill="${fill}" fill-rule="nonzero" d="${out}"/>` : ''
  } catch (e) {
    // paper could not handle this geometry. Ship the RAW outlines (what opentype / the tracer produced)
    // rather than nothing: un-merged (overlaps keep their internal edges), un-cropped, mirrored via a
    // transform attribute. The bench finishes with Pathfinder → Unite; the note says so.
    opts.onNote?.(`${label}: shapes could not be merged automatically (${(e as Error).message.replace(/\s+/g, ' ').slice(0, 120)}) — this layer holds the raw un-merged outlines; in Illustrator select the layer and run Pathfinder → Unite${opts.mirror ? ' (the mirrored copy flips this layer with a transform; Object → Expand Appearance if the cutter needs baked coordinates)' : ''}.`)
    const tf = opts.mirror ? ` transform="matrix(-1 0 0 1 ${viewW} 0)"` : ''
    return `    <path fill="${fill}" fill-rule="nonzero"${tf} d="${closed}"/>`
  }
}

export type NamedCutLayer = { name: string; fill: string; d: string; reorient?: boolean }
// A raster PRINT layer (print-and-cut): the artwork embedded as an <image> so the layered SVG doubles as a
// self-contained print-and-cut — print this, cut the Contour. `matrix` places [0..w]×[0..h] natural px into
// the physical 300-DPI space (built by the caller from the raster's Fabric placement).
export type Mat6 = [number, number, number, number, number, number]
export type ImageLayer = { name: string; href: string; w: number; h: number; matrix: Mat6 }
const matMul = (m1: Mat6, m2: Mat6): Mat6 => [
  m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
]

export function assembleLayeredCutSvg(
  layers: NamedCutLayer[], phys: PhysBox, opts: AssembleOpts = {}, imageLayers: ImageLayer[] = [],
): string {
  const dpi = opts.dpi ?? 300
  const viewW = Math.round(phys.width_in * dpi), viewH = Math.round(phys.height_in * dpi)
  const scope = new paper.PaperScope()
  scope.setup(new scope.Size(Math.max(viewW, 1), Math.max(viewH, 1)))
  try {
    const box = new scope.Path.Rectangle(new scope.Rectangle(0, 0, viewW, viewH))
    const out: string[] = []
    let i = 0
    for (const layer of layers) {
      if (!layer.d) { i++; continue }
      // Fix potrace's same-winding holes BEFORE any boolean/output (see NamedCutLayer.reorient).
      const inner = layerMarkup(scope, box, layer.d, layer.fill, `layer "${layer.name}"`, !!layer.reorient, viewW, viewH, opts)
      if (inner) out.push(`  <g id="${idSafe(layer.name)}" data-name="${esc(layer.name)}">\n${inner}\n  </g>`)
      i++
    }
    box.remove()

    // PRINT layers (embedded artwork) at the BOTTOM (drawn first) so cut lines read on top. Mirror is baked
    // into the matrix (flip around viewW/2) so the print flips WITH the cuts in the mirrored file.
    const rnd = (n: number) => Math.round(n * 1e4) / 1e4
    const imgOut = imageLayers.filter(im => im.href && im.w && im.h).map(im => {
      const m = opts.mirror ? matMul([-1, 0, 0, 1, viewW, 0], im.matrix) : im.matrix
      return `  <g id="${idSafe(im.name)}" data-name="${esc(im.name)}">\n` +
        `    <image x="0" y="0" width="${im.w}" height="${im.h}" transform="matrix(${m.map(rnd).join(' ')})" preserveAspectRatio="none" xlink:href="${im.href}"/>\n  </g>`
    })

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${phys.width_in}in" height="${phys.height_in}in" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="xMidYMid meet">
${[...imgOut, ...out].join('\n')}
</svg>`
  } finally {
    scope.project?.remove()
  }
}

export function assembleCutSvgUnioned(
  paths: CutPath[], phys: PhysBox, opts: AssembleOpts = {},
): string {
  const dpi = opts.dpi ?? 300
  const viewW = Math.round(phys.width_in * dpi), viewH = Math.round(phys.height_in * dpi)

  const scope = new paper.PaperScope()
  scope.setup(new scope.Size(Math.max(viewW, 1), Math.max(viewH, 1)))
  try {
    const box = new scope.Path.Rectangle(new scope.Rectangle(0, 0, viewW, viewH))
    const byColor = new Map<string, string[]>()
    for (const p of paths) { if (!p.d) continue; const a = byColor.get(p.fill) ?? []; a.push(closeSubpaths(p.d)); byColor.set(p.fill, a) }

    const layers: string[] = []
    let i = 0
    for (const [fill, ds] of byColor) {
      // `any` inside layerMarkup: paper's TS types require getCrossings(arg) but the runtime supports the
      // no-arg SELF-crossings form, and unite/intersect return the PathItem base, which trips reassignment.
      // The lossy boolean ops are gated on real geometry there (see the fidelity note above).
      const inner = layerMarkup(scope, box, ds.join(' '), fill, `color ${fill}`, false, viewW, viewH, opts)
      if (inner) layers.push(`  <g id="Layer_${i}_${idSafe(fill)}" data-name="${esc(fill)}">\n${inner}\n  </g>`)
      i++
    }
    box.remove()

    // No <clipPath>/clip-path def — the crop is baked into the path geometry.
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${phys.width_in}in" height="${phys.height_in}in" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="xMidYMid meet">
${layers.join('\n')}
</svg>`
  } finally {
    scope.project?.remove() // free this call's project so scopes don't accumulate
  }
}
