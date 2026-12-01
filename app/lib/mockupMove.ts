// Mockup position re-assign (Denise, 2026-11-30). A mockup can land in the wrong zone without anyone
// mis-naming anything: the Shopify import can only file photos as Front/Back, and a filename ending
// "_Back" parses as the shirt Back — so a hat's back photos land in `back`, a zone a hat never shows.
// Rather than re-uploading, the Mockups admin MOVES the row (and its storage file) to the right zone.
// This module is the pure part: the storage-path rewrite and the per-column conflict rule. The storage
// and DB calls live in TemplateMockupsEditor (moveZone / moveColumn).

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `mockups/<template>/<color>_<fromZone>[_overlay].<ext>` → the same path under `toZone`. Null when the
 *  path doesn't end in the convention (legacy names) — the caller then keeps the file where it is. The
 *  file is renamed so a later Shopify re-import into the OLD zone (which writes `<color>_<zone>.<ext>`)
 *  can't overwrite the moved mockup's bytes under it. */
export function movedStoragePath(path: string, fromZone: string, toZone: string): string | null {
  const re = new RegExp(`_${escapeRe(fromZone)}(_overlay)?\\.([a-z0-9]+)$`, 'i')
  if (!re.test(path)) return null
  return path.replace(re, (_m, overlay: string | undefined, ext: string) => `_${toZone}${overlay ?? ''}.${ext}`)
}

/** Which colors of a column can move into `toZone`: a color whose target slot is already taken is
 *  BLOCKED (the admin deletes the existing one first — never a silent overwrite). Order preserved. */
export function planColumnMove(colors: readonly string[], takenInTarget: ReadonlySet<string>): { moves: string[]; blocked: string[] } {
  const moves: string[] = []
  const blocked: string[] = []
  for (const c of colors) (takenInTarget.has(c) ? blocked : moves).push(c)
  return { moves, blocked }
}
