'use client'
import { useCallback, useState } from 'react'
import { CustomerAuthButton, startCustomerLogin } from './CustomerAuthButton'
import SaveDesignControl, { GuestSavedNote, type SaveStatus } from './SaveDesignControl'
import BrandMark from './BrandMark'
import BrandLogo from './BrandLogo'
import { STORE_HOME_URL } from '../lib/brand'
import { useT } from './StringsProvider'

// ActionBar — the designer's top action bar.
//
// D0 restructure step 1a (move-not-rewrite): extracted VERBATIM from
// DesignerCanvas's <header> — identical markup, the same two child components
// (SaveDesignControl, CustomerAuthButton), same classes. Every handler stays in
// the parent and arrives as a thin prop; the Next Step handler in particular is
// lifted UNCHANGED into the parent's handleNextStep and passed as onNextStep, and
// its `data-cart-btn` global DOM-query still finds the button here. Behavior is
// unchanged — verified by the human backstop; the parity harness stays green only
// as a geometry guardrail (this touches no canvas geometry).
//
// Phase 2 progress: the Build It → Order It → Pick Up/Ship stepper now renders as
// its own strip under this bar (Stepper.tsx); the per-item PRICE is folded in here
// (neutral, just left of Next Step); the title is centered via equal flex-1 sides.
// Still queued: the top→BOTTOM action-bar move (sealed "price + Save + Next" bottom
// bar — deferred, overlaps mobile) and replacing the `data-cart-btn` DOM-mutation
// with an `isSubmitting` prop.
export default function ActionBar({
  productTitle,
  onSave,
  loggedIn,
  dirty,
  savedDesignsCount,
  onOpenDesigns,
  onBeforeLogin,
  onNextStep,
  pricePerItem,
  onDownloadPng,
  loginPulse = false,
  isMobile = false,
}: {
  productTitle: string
  onSave: () => Promise<{ restoreUrl: string } | null>
  loggedIn: boolean
  dirty: boolean
  savedDesignsCount: number
  onOpenDesigns: () => void
  onBeforeLogin: () => Promise<string | null>
  onNextStep: () => void
  pricePerItem?: number
  // Staff only (Denise, 2026-10-17): present only when the designer detected an admin session. Desktop
  // cluster only — a bench/office tool, not a phone one. 'mockup' = garment + design as shown;
  // 'artwork' = the design alone, transparent, 2×.
  onDownloadPng?: (kind: 'mockup' | 'artwork') => void
  // One-time soft glow on Log in when the first object lands for a guest (app/lib/loginNudge.ts). On the
  // phone Log in lives inside the ☰ menu, so the ☰ button carries the glow there.
  loginPulse?: boolean
  // The designer's live `(max-width: 1023px)` flag. The guest save note renders ONE variant from it — a
  // popover under the desktop Save button, or a card under the phone's top bar — never both: when both were
  // mounted and CSS hid one, the hidden popover's outside-click listener dismissed the phone card on the
  // first tap, and the hidden card's timer would have auto-closed the desktop popover (caught headless).
  isMobile?: boolean
}) {
  // Mobile (BLOCKER-2 condensed-top-bar pass): the wordmark/title/Save/My Designs/
  // Log-in collapse into a ☰ menu below the lg breakpoint; price + Next Step stay
  // always-visible so the checkout path can never be clipped. Desktop is byte-
  // identical — every desktop element is `hidden lg:*` (shows ≥1024 exactly as
  // before) and every mobile element is `lg:hidden` (display:none on desktop).
  const [menuOpen, setMenuOpen] = useState(false)
  const [dlOpen, setDlOpen] = useState(false)
  const t = useT()

  // Save state lives HERE, not in the button (2026-12-04): the phone's Save button sits inside the ☰ menu,
  // which closes on the tap and unmounted the old self-contained control mid-save (the save went through, the
  // customer saw nothing). Both Save buttons read this state; the guest note renders outside the menu.
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [savedOnce, setSavedOnce] = useState(false)
  const [guestNoteUrl, setGuestNoteUrl] = useState<string | null>(null)
  const closeGuestNote = useCallback(() => setGuestNoteUrl(null), [])
  const handleSave = async () => {
    setSaveStatus('saving')
    setGuestNoteUrl(null)
    try {
      const result = await onSave()
      if (!result) { setSaveStatus('error'); setTimeout(() => setSaveStatus('idle'), 3000); return }
      setSaveStatus('idle')
      setSavedOnce(true)
      if (!loggedIn) setGuestNoteUrl(result.restoreUrl)
    } catch {
      setSaveStatus('error')
      setTimeout(() => setSaveStatus('idle'), 3000)
    }
  }
  const loginFromNote = () => startCustomerLogin(onBeforeLogin)
  const saveButton = <SaveDesignControl status={saveStatus} savedOnce={savedOnce} dirty={dirty} onClick={handleSave} />
  return (
    <header className="sticky lg:relative top-0 lg:top-auto z-30 lg:z-auto flex items-center px-6 h-14 bg-white border-b border-gray-200 shrink-0">
      {/* Mobile ☰ (never on desktop) */}
      <button
        type="button"
        onClick={() => setMenuOpen(o => !o)}
        aria-label={t('designer.menu_button', 'Menu')}
        aria-expanded={menuOpen}
        data-menu-btn
        className={`lg:hidden -ml-2 mr-1 flex h-9 w-9 items-center justify-center rounded text-gray-800 hover:bg-gray-100${loginPulse ? ' animate-login-glow' : ''}`}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M3 5h14M3 10h14M3 15h14" />
        </svg>
      </button>

      {/* Desktop wordmark + centered title (hidden on mobile). Equal-width flex-1
          sides keep the title centered on desktop, exactly as before. */}
      <div className="hidden lg:flex flex-1 min-w-0 items-center gap-3 text-gray-900">
        <BrandLogo className="h-12 w-auto shrink-0" href={STORE_HOME_URL} />
        <span className="font-black text-xl tracking-widest"><BrandMark /></span>
      </div>
      <div className="hidden lg:block text-sm text-gray-800 truncate max-w-xs text-center px-4">{productTitle}</div>

      {/* Desktop: natural width (never squeezed — at 1024 px the equal-width split gave this cluster ~310 px for
          ~550 px of controls, so "Log in" wrapped under its neighbours — D-51); the wordmark side absorbs. */}
      <div className="flex-1 min-w-0 flex items-center justify-end gap-3 lg:flex-none lg:shrink-0">
        {/* Desktop-only controls — these live in the ☰ menu on mobile */}
        {/* Order (Denise #25a): Log in / Save Design / My Designs */}
        <div className="hidden lg:flex items-center gap-3">
          {onDownloadPng && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setDlOpen(o => !o)}
                aria-haspopup="menu"
                aria-expanded={dlOpen}
                title={t('designer.download_png_hint', 'Staff only — customers never see this button')}
                className="px-3 py-1.5 rounded text-sm border border-dashed border-gray-400 text-gray-800 hover:border-brand hover:text-brand transition-colors whitespace-nowrap"
              >
                {t('designer.download_png', 'Download PNG')} ▾
              </button>
              {dlOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setDlOpen(false)} aria-hidden="true" />
                  <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-64 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                    <button role="menuitem" type="button" onClick={() => { setDlOpen(false); onDownloadPng('mockup') }}
                      className="block w-full px-4 py-2 text-left text-sm text-gray-800 hover:bg-gray-50">
                      {t('designer.download_png_mockup', 'Mockup — garment + design, as shown')}
                    </button>
                    <button role="menuitem" type="button" onClick={() => { setDlOpen(false); onDownloadPng('artwork') }}
                      className="block w-full px-4 py-2 text-left text-sm text-gray-800 hover:bg-gray-50">
                      {t('designer.download_png_artwork', 'Artwork only — transparent, 2× size')}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          <CustomerAuthButton variant="quiet" onBeforeLogin={onBeforeLogin} pulse={loginPulse} />
          <div className="relative">
            {saveButton}
            {guestNoteUrl && !isMobile && <GuestSavedNote restoreUrl={guestNoteUrl} variant="popover" onClose={closeGuestNote} onLogin={loginFromNote} />}
          </div>
          <button
            onClick={onOpenDesigns}
            className="px-3 py-1.5 rounded text-sm border border-gray-300 text-gray-800 hover:border-brand hover:text-brand transition-colors whitespace-nowrap"
          >
            {t('designer.my_designs', 'My Designs')}{savedDesignsCount > 0 ? ` (${savedDesignsCount})` : ''}
          </button>
        </div>
        {/* Always visible: folded-in price (neutral — info, not action) + Next Step */}
        {pricePerItem != null && (
          <span className="text-sm font-bold text-gray-900 whitespace-nowrap tabular-nums">
            ${pricePerItem.toFixed(2)} <span className="font-normal text-gray-500">{t('designer.price_each', 'each')}</span>
          </span>
        )}
        <button
          onClick={onNextStep}
          data-cart-btn
          className="bg-brand text-white px-5 py-2 rounded text-sm font-bold tracking-wide hover:opacity-80 transition-opacity">
          {t('designer.next_step', 'Next Step →')}
        </button>
      </div>

      {/* Mobile ☰ menu (lg:hidden). Full-screen backdrop closes it on tap. */}
      {menuOpen && (
        <>
          <div className="lg:hidden fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
          <div className="lg:hidden absolute left-4 top-14 z-50 w-60 rounded-lg border border-gray-200 bg-white py-2 shadow-lg">
            <p className="truncate border-b border-gray-100 px-4 pb-2 pt-1 font-mono text-xs text-gray-500">{productTitle || t('designer.your_design_fallback', 'Your design')}</p>
            {/* Order (Denise #25a): Log in / Save Design / My Designs */}
            <div className="px-4 py-2" onClick={() => setMenuOpen(false)}>
              <CustomerAuthButton variant="quiet" onBeforeLogin={onBeforeLogin} />
            </div>
            <div className="px-4 py-2" onClick={() => setMenuOpen(false)}>
              {saveButton}
            </div>
            <div className="px-4 py-2">
              <button
                onClick={() => { onOpenDesigns(); setMenuOpen(false) }}
                className="inline-flex items-center rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50"
              >
                {t('designer.my_designs', 'My Designs')}{savedDesignsCount > 0 ? ` (${savedDesignsCount})` : ''}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Phone: the guest's after-save note, as a card under the top bar (outside the ☰ menu, which has
          closed by now). Desktop renders the same note as a popover under its Save button. */}
      {guestNoteUrl && isMobile && (
        <div className="lg:hidden">
          <GuestSavedNote restoreUrl={guestNoteUrl} variant="sheet" onClose={closeGuestNote} onLogin={loginFromNote} />
        </div>
      )}
    </header>
  )
}
