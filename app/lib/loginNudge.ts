// The one-time "log in to keep this" nudge on the designer's Log in button (Denise, 2026-12-04).
//
// When the FIRST object lands on the canvas, the Log in button glows softly a few times and stops — a
// hand-off from the blank-garment greeting (whose guest tip disappears at that same moment) to the button
// that actually keeps the work. Rules, all pure here so the designer and the tests share them:
//   • only for a logged-OUT customer, and only once the session state is KNOWN (never glow at a customer who
//     turns out to be logged in a moment later);
//   • once per browser tab session (sessionStorage), so a reload / auto-draft restore / second design in
//     the same visit never re-pulses;
//   • never a continuous blink — the CSS runs a fixed iteration count and the state clears itself after.
// Red is reserved for primary actions (locked red-vocabulary rule), so the glow is a neutral charcoal ring.

export const LOGIN_PULSE_SESSION_KEY = 'designer.loginPulsed'
/** How long the React "pulse" state stays on — long enough for the CSS iterations to finish, then it's
 *  removed so a later re-render can never restart the animation. Keep ≥ the CSS duration × iterations. */
export const LOGIN_PULSE_MS = 3800

export type LoginPulseInput = {
  /** Objects on the current canvas side (the designer's reactive `canvasObjectCount`). */
  objectCount: number
  loggedIn: boolean
  /** False while /api/customer/me is still loading. */
  sessionKnown: boolean
  alreadyPulsed: boolean
}

export function shouldPulseLogin(i: LoginPulseInput): boolean {
  return i.objectCount > 0 && !i.loggedIn && i.sessionKnown && !i.alreadyPulsed
}

type StorageLike = { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function hasLoginPulsed(storage: StorageLike | null | undefined): boolean {
  try { return storage?.getItem(LOGIN_PULSE_SESSION_KEY) === '1' } catch { return false }
}

export function markLoginPulsed(storage: StorageLike | null | undefined): void {
  try { storage?.setItem(LOGIN_PULSE_SESSION_KEY, '1') } catch { /* private mode / quota — the in-memory state still prevents a re-pulse this mount */ }
}
