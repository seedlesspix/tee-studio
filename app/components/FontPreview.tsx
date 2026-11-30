'use client'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

// A font preview that only asks for its font once it is (nearly) on screen. Rendering 58 picker rows each in
// its own family made the browser fetch every font file the moment the Text panel mounted — 1.99 MB, 74% of the
// designer's first-load bytes (pre-launch review D-2, measured 2026-11-30). Until the row scrolls into view it
// renders in the UI font; the swap is a one-way latch, so a row never flips back.
export default function FontPreview({ family, root, inline = false, className, style, children }: {
  family: string
  root?: { current: HTMLElement | null } // the scroll container (null/undefined = the viewport)
  inline?: boolean
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  const ref = useRef<HTMLElement | null>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || inView) return
    if (typeof IntersectionObserver === 'undefined') { setInView(true); return }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setInView(true); io.disconnect() }
    }, { root: root?.current ?? null, rootMargin: '160px' })
    io.observe(el)
    return () => io.disconnect()
  }, [root, inView])
  const merged: CSSProperties = { ...style, fontFamily: inView ? family : undefined }
  return inline
    ? <span ref={ref as React.RefObject<HTMLSpanElement>} className={className} style={merged}>{children}</span>
    : <div ref={ref as React.RefObject<HTMLDivElement>} className={className} style={merged}>{children}</div>
}
