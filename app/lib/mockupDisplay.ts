// Display-size mockup URLs (pre-launch review D-2/D-3, 2026-11-30). Managed mockups are stored as 2000×2000 PNGs
// of 0.85–1.25 MB; the stage shows them at ≤ 850 px, so every garment color / side switch downloaded ~1.2 MB
// (3–4 s blank on a fast link, 5–10 s on a slow one). Supabase's image transformation endpoint
// (/storage/v1/render/image/public/…?width=1400&format=webp) serves the SAME object at 60–105 KB, CDN-cached.
// Only Supabase public-object URLs for raster files are rewritten; anything else (Shopify CDN, data:, SVG) passes
// through untouched. The `v=` cache-buster the admin appends on overwrite is preserved as a query param (the
// endpoint tolerates it), so a replaced mockup still busts the cache.
export const MOCKUP_DISPLAY_WIDTH = 1400

const OBJECT_URL = /^(https:\/\/[^/]+\/storage\/v1)\/object\/public\/([^?#]+)(\?[^#]*)?$/

export function displayMockupUrl(url: string | null | undefined, width = MOCKUP_DISPLAY_WIDTH): string {
  if (!url) return ''
  const m = OBJECT_URL.exec(url)
  if (!m) return url
  const path = m[2]
  if (!/\.(png|jpe?g|webp)$/i.test(path)) return url // never transform SVG/GIF/unknown
  const params = new URLSearchParams(m[3] ? m[3].slice(1) : '')
  // BOTH dimensions + resize=contain. With only `width`, the endpoint's default resize=cover keeps the source
  // HEIGHT and crops the sides (a 2000×2000 mockup came back 1400×2000), so the shirt rendered as a center strip
  // stretched to the stage height and the print box no longer sat on the garment (regression caught by Denise
  // within the hour, 2026-11-30). contain scales the whole image to fit — aspect preserved, nothing cropped.
  params.set('width', String(width))
  params.set('height', String(width))
  params.set('resize', 'contain')
  params.set('format', 'webp')
  return `${m[1]}/render/image/public/${path}?${params.toString()}`
}
