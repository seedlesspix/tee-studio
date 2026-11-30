'use client'
import { useEffect } from 'react'
import { useT } from './StringsProvider'

// On-page notice for the designer — replaces the browser alert() popups (pre-launch review D-34, 2026-11-30):
// a dismissible, auto-hiding strip at the top of the stage. Info/warning tone (amber), never red: red is
// reserved for primary actions (locked red-vocabulary rule). Keyed by `id` so the same wording twice in a row
// still restarts the timer.
export type NoticeState = { id: number; text: string } | null

export default function Notice({ notice, onClose, duration = 8000 }: { notice: NoticeState; onClose: () => void; duration?: number }) {
  const t = useT()
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(onClose, duration)
    return () => clearTimeout(id)
  }, [notice, duration, onClose])
  if (!notice) return null
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-16 z-[80] flex justify-center px-4">
      <div className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-lg">
        {/* min-w-0 + break-words: a long unbroken token (a URL, a filename) wraps instead of running past the
            strip's edge (Denise's HEIC screenshot, 2026-11-30). */}
        <p className="min-w-0 flex-1 whitespace-pre-line break-words leading-snug" style={{ overflowWrap: 'anywhere' }}>{notice.text}</p>
        <button type="button" onClick={onClose} aria-label={t('designer.notice_dismiss', 'Dismiss')}
          className="-mr-1 -mt-1 shrink-0 rounded p-1 text-amber-700 hover:bg-amber-100">✕</button>
      </div>
    </div>
  )
}
