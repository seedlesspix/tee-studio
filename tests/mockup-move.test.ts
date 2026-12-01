import { describe, it, expect } from 'vitest'
import { movedStoragePath, planColumnMove } from '../app/lib/mockupMove'

describe('movedStoragePath — rename a mockup file for its new zone', () => {
  it('moves a base mockup from back to hat_back', () => {
    expect(movedStoragePath('mockups/6d45/black_back.png', 'back', 'hat_back')).toBe('mockups/6d45/black_hat_back.png')
  })
  it('carries an overlay with it and keeps the extension', () => {
    expect(movedStoragePath('mockups/6d45/forest-green_back_overlay.webp', 'back', 'hat_back')).toBe('mockups/6d45/forest-green_hat_back_overlay.webp')
    expect(movedStoragePath('mockups/6d45/khaki_front.jpg', 'front', 'back')).toBe('mockups/6d45/khaki_back.jpg')
  })
  it('only touches the trailing zone token — a color containing the zone word is left alone', () => {
    expect(movedStoragePath('mockups/t/back-to-black_back.png', 'back', 'hat_back')).toBe('mockups/t/back-to-black_hat_back.png')
  })
  it('returns null for a path that is not in the naming convention (the file then stays put)', () => {
    expect(movedStoragePath('mockups/t/legacy-name.png', 'back', 'hat_back')).toBeNull()
    expect(movedStoragePath('mockups/t/black_front.png', 'back', 'hat_back')).toBeNull()
  })
  it('matches the zone token case-insensitively', () => {
    expect(movedStoragePath('mockups/t/Black_Back.PNG', 'back', 'hat_back')).toBe('mockups/t/Black_hat_back.PNG')
  })
})

describe('planColumnMove — never overwrite an occupied target slot', () => {
  it('moves the free colors and blocks the taken ones, in order', () => {
    expect(planColumnMove(['Black', 'Navy', 'White'], new Set(['Navy']))).toEqual({ moves: ['Black', 'White'], blocked: ['Navy'] })
  })
  it('moves everything when the target column is empty', () => {
    expect(planColumnMove(['Black', 'Navy'], new Set())).toEqual({ moves: ['Black', 'Navy'], blocked: [] })
  })
})
