// Leave-page guard: decides whether the designer should raise the browser's own "Leave site?" prompt on a
// FULL navigation (the header logo to the store, the address bar, closing the tab, Back to the Grab 'n Go
// page, Log out). Pure decision + a tiny bypass window; the DOM wiring (beforeunload) lives in DesignerCanvas.
// Denise, 2026-11-30: built after the logo became a link to the store — the auto-draft only restores on a
// reload, so a logo click mid-design followed by Back could land on an empty designer.

let bypassUntil = 0

/** Call right before an INTENTIONAL, work-preserving navigation (Next Step after the order row is written,
 *  Log in after the draft snapshot, the Products-rail switch after its draft): the next unload inside
 *  `windowMs` is not challenged. A time window rather than a latch, so a navigation that never happens
 *  (error, blocked) can't leave the guard permanently disarmed. */
export function allowNextLeave(windowMs = 15000, now = Date.now()): void {
  bypassUntil = now + windowMs
}

export function resetLeaveBypass(): void {
  bypassUntil = 0
}

/** Prompt only when there is something to lose: changes since the last save/open (`dirty`), content on some
 *  zone (a cleared canvas is dirty but empty — nothing to protect), the content actually differing from the
 *  last restored/saved baseline (`unchanged` false — re-opening a saved design fires the same style effects
 *  as editing), and no intentional navigation in flight. */
export function shouldPromptBeforeLeave(
  s: { dirty: boolean; hasContent: boolean; unchanged?: boolean },
  now = Date.now(),
): boolean {
  return s.dirty && s.hasContent && !s.unchanged && now >= bypassUntil
}
