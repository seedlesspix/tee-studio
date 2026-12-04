'use client'
import { useEffect, useRef, useState } from 'react'
import { useT } from './StringsProvider'
import Spinner from './Spinner'

// "Save design" button + the guest's after-save note.
//
// Logged in: the design lands in My Designs on any device, so a quiet "Saved ✓" is enough. Logged out: the
// design lives on this browser's session (180-day cookie) and behind its link until the customer logs in —
// which adopts it into their account (adoptSessionRows). The note after a guest save therefore leads with
// "Log in to keep it" (the one red, primary action) and keeps the link as the fallback.
//
// State (status / savedOnce / the note) lives in ActionBar (2026-12-04): the phone renders this button INSIDE
// the ☰ menu, which closes on the tap and used to unmount the whole control mid-save — the save went through,
// but the customer saw no "Saved ✓", no link and no login nudge, and the reopened menu read "Save design"
// again (verified headless). Lifting the state lets the desktop popover and the phone card render OUTSIDE the
// menu, and both Save buttons (desktop cluster, phone menu) read the same status.

export type SaveStatus = 'idle' | 'saving' | 'error'

export default function SaveDesignControl({ status, savedOnce, dirty, onClick }: {
  status: SaveStatus
  savedOnce: boolean
  /** True when the canvas has changed since the last successful save. */
  dirty: boolean
  onClick: () => void
}) {
  const t = useT()
  // "Saved ✓" stays until the customer actually edits something (then "Save changes") — no timer.
  const isSaved = savedOnce && !dirty
  const text =
    status === 'saving' ? t('designer.save.saving', 'Saving…') :
    status === 'error' ? t('designer.save.try_again', 'Try again') :
    isSaved ? t('designer.save.saved', 'Saved ✓') :
    savedOnce ? t('designer.save.save_changes', 'Save changes') :
    t('designer.save.save_design', 'Save design')
  return (
    <button
      onClick={onClick}
      disabled={status === 'saving'}
      data-save-btn
      className={`px-3 py-1.5 rounded text-sm border transition-colors whitespace-nowrap ${
        isSaved
          ? 'border-green-600 text-green-700 bg-green-50'
          : status === 'error'
            ? 'border-brand text-brand bg-red-50'
            : 'border-gray-300 text-gray-800 hover:border-brand hover:text-brand'
      }`}
    >
      {status === 'saving'
        ? <span className="inline-flex items-center gap-1.5"><Spinner size={13} />{text}</span>
        : text}
    </button>
  )
}

// The note a LOGGED-OUT customer sees right after saving. `popover` hangs under the desktop Save button
// (dismiss: ✕ or a click elsewhere); `sheet` is a full-width card under the phone's top bar (dismiss: ✕, or
// it fades after a while — the link is still in My Designs on this browser). Same content in both.
export function GuestSavedNote({ restoreUrl, variant, onClose, onLogin }: {
  restoreUrl: string
  variant: 'popover' | 'sheet'
  onClose: () => void
  /** Starts the login flow (snapshot first, like the header button). */
  onLogin: () => Promise<void>
}) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (variant !== 'popover') return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [variant, onClose])

  useEffect(() => {
    if (variant !== 'sheet') return
    const id = setTimeout(onClose, 20000)
    return () => clearTimeout(id)
  }, [variant, onClose])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(restoreUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked — the input is selectable as a fallback.
    }
  }
  const login = async () => {
    setBusy(true)
    try { await onLogin() } finally { setBusy(false) }
  }

  const shell = variant === 'popover'
    ? 'absolute right-0 top-full z-50 mt-2 w-80'
    : 'absolute inset-x-0 top-full z-50 px-3 pt-2'
  return (
    <div ref={ref} data-guest-saved-note={variant} className={shell}>
      <div role="status" aria-live="polite" className="rounded-lg border border-gray-200 bg-white p-4 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
            <span aria-hidden="true" className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-green-600 text-[10px] font-bold text-white">✓</span>
            {t('designer.save.design_saved', 'Design saved')}
          </p>
          <button
            onClick={onClose}
            aria-label={t('designer.dismiss', 'Dismiss')}
            className="-mr-1 -mt-1 rounded p-1 text-xs leading-none text-gray-400 hover:text-gray-700"
          >
            ✕
          </button>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-gray-600">
          {t('designer.save.guest_note', 'For now it lives on this browser — and the link below brings you back to it anytime. Log in and we’ll keep it in your account for good, ready on any device.')}
        </p>
        <button
          onClick={login}
          disabled={busy}
          data-guest-login
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded bg-brand px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-dark disabled:opacity-60"
        >
          {busy ? <><Spinner size={13} />{t('designer.auth.saving', 'Saving…')}</> : t('designer.save.guest_login_button', 'Log in to keep it')}
        </button>
        <p className="mt-3 border-t border-gray-100 pt-3 text-[11px] leading-relaxed text-gray-500">
          {t('designer.save.link_hint', 'Or keep this link to come back to it later:')}
        </p>
        <div className="mt-1.5 flex gap-1.5">
          <input
            readOnly
            value={restoreUrl}
            onFocus={e => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded border border-gray-200 bg-gray-50 px-2 py-1.5 font-mono text-[11px] text-gray-700 outline-none focus:border-gray-400"
          />
          <button
            onClick={copy}
            className="whitespace-nowrap rounded border border-gray-300 px-2.5 py-1.5 text-xs font-semibold text-gray-800 transition-colors hover:border-gray-500"
          >
            {copied ? t('designer.save.copied', 'Copied') : t('designer.save.copy', 'Copy')}
          </button>
        </div>
      </div>
    </div>
  )
}
