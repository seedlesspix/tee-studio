import { describe, it, expect, beforeEach } from 'vitest'
import { allowNextLeave, resetLeaveBypass, shouldPromptBeforeLeave } from '../app/lib/leaveGuard'

describe('leave-page guard — when the "Leave site?" prompt is raised', () => {
  beforeEach(() => resetLeaveBypass())

  it('prompts when there are unsaved changes and content to lose', () => {
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: true })).toBe(true)
  })

  it('never prompts on a clean designer (nothing changed since the last save / open)', () => {
    expect(shouldPromptBeforeLeave({ dirty: false, hasContent: true })).toBe(false)
  })

  it('never prompts over an empty canvas, even if it was edited and then cleared', () => {
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: false })).toBe(false)
  })

  it('never prompts when the content still matches the last restored / saved baseline (a re-opened design, untouched)', () => {
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: true, unchanged: true })).toBe(false)
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: true, unchanged: false })).toBe(true)
  })

  it('stands down inside the bypass window after an intentional, work-preserving navigation', () => {
    allowNextLeave(15000, 1_000)
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: true }, 1_500)).toBe(false)
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: true }, 15_999)).toBe(false)
  })

  it('re-arms itself once the window has passed (a navigation that never happened cannot disarm it for good)', () => {
    allowNextLeave(15000, 1_000)
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: true }, 16_000)).toBe(true)
  })

  it('resetLeaveBypass re-arms immediately', () => {
    allowNextLeave(15000, 1_000)
    resetLeaveBypass()
    expect(shouldPromptBeforeLeave({ dirty: true, hasContent: true }, 1_001)).toBe(true)
  })
})
