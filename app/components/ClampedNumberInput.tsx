'use client'
import { useState } from 'react'

// A number field that lets you TYPE freely but only commits a value inside [min, max] — on blur or Enter.
// HTML min/max don't constrain typed input, so the Size fields used to push 2 or 999 straight to the canvas
// and a cleared field became size 0 (pre-launch review D-14, 2026-11-30). While typing, the field shows the
// draft; when the committed value changes from outside (slider, selecting another object) the draft resets.
export default function ClampedNumberInput({ value, min, max, onCommit, className, ariaLabel }: {
  value: number
  min: number
  max: number
  onCommit: (v: number) => void
  className?: string
  ariaLabel?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [seen, setSeen] = useState(value)
  if (seen !== value) { setSeen(value); setDraft(null) } // external change wins over a stale draft
  const commit = () => {
    if (draft == null) return
    const n = Number(draft)
    const next = draft.trim() !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : value
    setDraft(null)
    if (next !== value) onCommit(next)
  }
  return (
    <input
      type="number" inputMode="numeric" min={min} max={max}
      value={draft ?? value}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget as HTMLInputElement).blur() } }}
      className={className}
      aria-label={ariaLabel}
    />
  )
}
