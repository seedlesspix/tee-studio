import { describe, it, expect } from 'vitest'
import { shouldPulseLogin, hasLoginPulsed, markLoginPulsed, LOGIN_PULSE_SESSION_KEY, LOGIN_PULSE_MS } from '../app/lib/loginNudge'

const fakeStorage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } }
}

describe('login nudge — when the Log in button glows once', () => {
  it('glows when the first object lands for a logged-out customer whose session state is known', () => {
    expect(shouldPulseLogin({ objectCount: 1, loggedIn: false, sessionKnown: true, alreadyPulsed: false })).toBe(true)
  })
  it('never glows over an empty canvas', () => {
    expect(shouldPulseLogin({ objectCount: 0, loggedIn: false, sessionKnown: true, alreadyPulsed: false })).toBe(false)
  })
  it('never glows at a logged-in customer', () => {
    expect(shouldPulseLogin({ objectCount: 3, loggedIn: true, sessionKnown: true, alreadyPulsed: false })).toBe(false)
  })
  it('waits until the session state is known (no glow at someone who is about to read as logged in)', () => {
    expect(shouldPulseLogin({ objectCount: 1, loggedIn: false, sessionKnown: false, alreadyPulsed: false })).toBe(false)
  })
  it('glows once per tab session only (a reload, an auto-draft restore or a second design never re-pulse)', () => {
    expect(shouldPulseLogin({ objectCount: 1, loggedIn: false, sessionKnown: true, alreadyPulsed: true })).toBe(false)
  })
  it('remembers the pulse in session storage under one key', () => {
    const s = fakeStorage()
    expect(hasLoginPulsed(s)).toBe(false)
    markLoginPulsed(s)
    expect(hasLoginPulsed(s)).toBe(true)
    expect(s.getItem(LOGIN_PULSE_SESSION_KEY)).toBe('1')
  })
  it('survives a missing or throwing storage (private mode) without pulsing forever', () => {
    expect(hasLoginPulsed(null)).toBe(false)
    const throwing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(hasLoginPulsed(throwing)).toBe(false)
    expect(() => markLoginPulsed(throwing)).not.toThrow()
  })
  it('keeps the React state on at least as long as the CSS runs (3 glows × 1.15 s)', () => {
    expect(LOGIN_PULSE_MS).toBeGreaterThanOrEqual(3 * 1150)
  })
})
