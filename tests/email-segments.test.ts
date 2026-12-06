import { describe, it, expect } from 'vitest'
import { emailSegments } from '../app/lib/emailSegments'

describe('emailSegments', () => {
  it('splits an address out of a sentence', () => {
    expect(emailSegments('Email info@tshirtdeli.com with the email you used.')).toEqual([
      { kind: 'text', value: 'Email ' }, { kind: 'email', value: 'info@tshirtdeli.com' }, { kind: 'text', value: ' with the email you used.' },
    ])
  })
  it('passes a sentence with no address through untouched', () => {
    expect(emailSegments('No address here.')).toEqual([{ kind: 'text', value: 'No address here.' }])
  })
  it('does not swallow trailing punctuation', () => {
    const s = emailSegments('Write to help@example.co.uk.')
    expect(s[1]).toEqual({ kind: 'email', value: 'help@example.co.uk' })
    expect(s[2]).toEqual({ kind: 'text', value: '.' })
  })
  it('handles several addresses and an empty string', () => {
    expect(emailSegments('a@b.io or c@d.io').filter(s => s.kind === 'email').map(s => s.value)).toEqual(['a@b.io', 'c@d.io'])
    expect(emailSegments('')).toEqual([])
  })
})
