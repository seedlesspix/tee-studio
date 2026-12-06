// Split a sentence into text + email-address segments so a UI string that mentions an address (editable in the
// Language admin) can render the address as a tappable mailto: link without hard-coding it in the component.
export type EmailSegment = { kind: 'text'; value: string } | { kind: 'email'; value: string }

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

export function emailSegments(text: string): EmailSegment[] {
  const out: EmailSegment[] = []
  let last = 0
  for (const m of text.matchAll(EMAIL_RE)) {
    const i = m.index ?? 0
    if (i > last) out.push({ kind: 'text', value: text.slice(last, i) })
    out.push({ kind: 'email', value: m[0] })
    last = i + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) })
  return out
}
