// Which designer tools are offered, and when a zone is an "arc zone" (text locked to a hat-style curve).
// Pure rules, so the designer, the on-garment greeting and the tests all read the same decision.
//
// History (Denise, 2026-12-02): the hat back used to be hard-wired by its ZONE NAME — every `hat_back`
// zone was a text-only, single-line, arc-locked zone with a built-in 45° frown even when the template had
// no arc configured. That made a Print hat back (no arc drawn, no degrees) show no print box, force the
// "Set by the hat arc" size lock and hide Art/Upload. The rule is now:
//   • ARC MODE comes from the ACTIVE METHOD'S print area for the zone — a drawn `curve_path` or a
//     non-zero `curve_degrees`. No arc configured = an ordinary rectangular print area.
//   • UPLOAD is hidden by METHOD (embroidery can't take customer files yet), never by zone.
//   • ART is hidden when NO active library art supports the method (today: embroidery has none), never by
//     zone. Once art is tagged for embroidery in the Art Library, the tool appears on its own.
//   • NAMES & NUMBERS stays hidden on a hat back (a jersey stack makes no sense on a cap), in embroidery,
//     and when the template turns N&N off.

export type CurvePathPts = { p0?: { x: number; y: number }; peak?: { x: number; y: number }; p2?: { x: number; y: number } } | null | undefined

export type ArcAreaLike = { curve_degrees?: number | null; curve_path?: CurvePathPts } | null | undefined

const isPt = (p: unknown): p is { x: number; y: number } =>
  !!p && typeof (p as { x?: unknown }).x === 'number' && typeof (p as { y?: unknown }).y === 'number'

/** A drawn arc with all three points present. */
export function hasDrawnArc(area: ArcAreaLike): boolean {
  const cp = area?.curve_path
  return !!cp && isPt(cp.p0) && isPt(cp.peak) && isPt(cp.p2)
}

/** Does this print area put its text on a curve? A drawn path, or a non-zero degrees value. Null / 0 /
 *  missing = a normal rectangular area (straight text, free size, box shown). */
export function areaHasArc(area: ArcAreaLike): boolean {
  if (hasDrawnArc(area)) return true
  const d = area?.curve_degrees
  return typeof d === 'number' && Number.isFinite(d) && d !== 0
}

export type ToolVisibilityInput = {
  printMethod: string | null | undefined
  zone: string
  /** Is there at least one active library art item that supports `printMethod`? `undefined` = not known
   *  yet → Art stays visible (never hide a tool on a guess). */
  artAvailable: boolean | undefined
  namesNumbersEnabled: boolean
}

/** Rail / band tool keys to hide for this method + zone. Keys match Rail.tsx ITEMS. */
export function hiddenToolKeys(input: ToolVisibilityInput): string[] {
  const hidden: string[] = []
  if (input.printMethod === 'embroidery') hidden.push('upload', 'names')
  if (input.artAvailable === false) hidden.push('clipart')
  if (input.zone === 'hat_back' && !hidden.includes('names')) hidden.push('names')
  if (!input.namesNumbersEnabled && !hidden.includes('names')) hidden.push('names')
  return hidden
}

/** The dotted arc guide shows only while the customer is WORKING WITH TEXT on an arc zone: the text box has
 *  the caret, or a text is selected (typing and dragging both imply one of these). Nothing selected → no
 *  guide (Denise, 2026-12-02). The guide is a DOM overlay on the stage, never a canvas object, so it cannot
 *  appear in a saved preview, an order-page image or a cart image — those composite the Fabric canvas only. */
export function shouldShowArcGuide(i: { isArcZone: boolean; textBoxFocused: boolean; textSelected: boolean }): boolean {
  return i.isArcZone && (i.textBoxFocused || i.textSelected)
}
