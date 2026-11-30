'use client'
import { useEffect } from 'react'
import { supabase } from '../lib/supabase'

// Runtime font loader — Font Management, Phase A.
//
// Registers a browser FontFace for every `designer_fonts` row that has a `file_url` (an admin-uploaded
// font), so uploaded fonts render on the shirt + in the picker WITHOUT a code change. The face's family
// is the base token of the row's CSS `value` (e.g. "Bebas Neue" from "Bebas Neue, sans-serif") — the
// SAME string the designer applies as fontFamily, so it resolves exactly.
//
// Phase A note: the existing 58 fonts have file_url = null (still served by the hardcoded @font-face in
// globals.css + the Google <link> in layout.tsx), so this only covers NEW uploads and runs harmlessly
// alongside them (identical family names). Phase B migrates the 58 to file_url and retires the hardcoded
// declarations, at which point this becomes the sole browser source for local fonts.
function baseFamily(value: string): string {
  return value.split(',')[0].trim().replace(/^['"]|['"]$/g, '')
}

export default function FontProvider() {
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts || typeof FontFace === 'undefined') return
    let cancelled = false
    supabase
      .from('designer_fonts')
      .select('value, file_url')
      .not('file_url', 'is', null)
      .eq('is_active', true)
      .then(({ data }) => {
        if (cancelled || !data) return
        for (const row of data) {
          if (!row.file_url) continue
          const family = baseFamily(row.value)
          // Idempotent: skip a family already registered (re-mount / HMR / duplicate rows).
          if (Array.from(document.fonts).some(f => f.family === family)) continue
          try {
            // REGISTER only — never load here. An unloaded FontFace in document.fonts loads itself the first
            // time text uses the family (a picker row scrolling into view, a text object taking the font),
            // exactly like an @font-face rule; canvas text that needs a font awaits it explicitly
            // (ensureFontLoaded / remeasureTextObjects in DesignerCanvas). The old eager face.load() pulled all
            // ~35 files (1.7 MB) on every designer open — 74% of first-load bytes, ~6 s to interactive
            // (pre-launch review D-2, measured 2026-11-30). display:swap → fallback first, swap when loaded.
            const face = new FontFace(family, `url("${row.file_url}")`, { display: 'swap' })
            document.fonts.add(face)
            // A file the browser's sanitizer rejects (the Univers/Exotic case, D-12) used to fail silently —
            // log it so a broken font is visible in the console the moment it is first used.
            face.loaded.catch((e: unknown) => console.warn(`[fonts] "${family}" failed to load:`, e))
          } catch { /* FontFace ctor threw (malformed family) — ignore */ }
        }
      })
    return () => { cancelled = true }
  }, [])
  return null
}
