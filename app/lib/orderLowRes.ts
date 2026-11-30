// Low-resolution notes for the ORDER page, recomputed from the saved row (pre-launch review D-28, 2026-11-30):
// the designer's live warning and the bench's OrderInfo flag already share app/lib/lowRes.ts; this is the third
// reader, so the customer sees the same judgment on Order Options before they add to cart. Pure: parses the
// side's canvas_json, rebuilds the print box in canvas px from the frozen print_area snapshot (the cut
// pipeline's own transform) and measures every placed raster upload. Nothing is stored — no schema change.
import { boxFromSnapshot, isSnapshot } from './server/cutFileGeometry'
import { placedInches, lowResTier, effectiveDpi } from './lowRes'

export type LowResNote = { side: string; name: string; tier: 'small' | 'placed'; dpi: number; srcW: number; srcH: number }

type Obj = Record<string, unknown>

// Readable name for one placed raster: the customer's filename when stamped, else the hosted file's basename.
export function uploadDisplayName(t: Obj): string {
  const stamped = typeof t._uploadName === 'string' ? t._uploadName.trim() : ''
  if (stamped) return stamped
  const src = String(t._uploadSrc || t.src || '')
  if (!src || src.startsWith('data:')) return 'image'
  const base = decodeURIComponent(src.split('/').pop()?.split('?')[0] || 'image')
  return base.length > 40 ? base.slice(0, 37) + '…' : base
}

export function lowResNotesForSide(side: string, canvasJson: string | null | undefined, snap: unknown): LowResNote[] {
  if (!canvasJson || !isSnapshot(snap)) return []
  let objects: Obj[] = []
  try {
    const parsed = JSON.parse(canvasJson) as { objects?: unknown }
    objects = Array.isArray(parsed?.objects) ? (parsed.objects as Obj[]) : []
  } catch { return [] }
  const box = boxFromSnapshot(snap)
  const worst = new Map<string, LowResNote>()
  for (const t of objects) {
    if (!t._uploadSrc || t._isVectorUpload) continue // vectors print crisp at any size (matches the designer)
    const natW = Number(t.width ?? 0), natH = Number(t.height ?? 0)
    if (!(natW > 0) || !(natH > 0)) continue
    const sx = Number(t.scaleX ?? 1) || 1, sy = Number(t.scaleY ?? 1) || 1
    const placedInW = placedInches(natW * sx, box.width, snap.width_in)
    const placedInH = placedInches(natH * sy, box.height, snap.height_in)
    const tier = lowResTier(natW, natH, placedInW, placedInH)
    if (!tier) continue
    const dpi = Math.round(effectiveDpi(natW, natH, placedInW, placedInH))
    const key = String(t._uploadSrc)
    const prev = worst.get(key)
    if (!prev || tier === 'small' || dpi < prev.dpi) worst.set(key, { side, name: uploadDisplayName(t), tier, dpi, srcW: natW, srcH: natH })
  }
  return [...worst.values()]
}

type OrderLike = {
  canvas_json_front?: string | null
  canvas_json_back?: string | null
  print_area_front?: unknown
  print_area_back?: unknown
  zones?: unknown
}

// Every flagged raster across front, back and the extra zones (sleeves / hat back), in display order.
export function lowResNotesForOrder(order: OrderLike): LowResNote[] {
  const out: LowResNote[] = [
    ...lowResNotesForSide('front', order.canvas_json_front, order.print_area_front),
    ...lowResNotesForSide('back', order.canvas_json_back, order.print_area_back),
  ]
  const zones = order.zones && typeof order.zones === 'object' && !Array.isArray(order.zones) ? (order.zones as Record<string, Obj>) : {}
  for (const [zone, z] of Object.entries(zones)) {
    if (!z || typeof z !== 'object') continue
    const json = z.canvas_json
    const text = typeof json === 'string' ? json : json && typeof json === 'object' ? JSON.stringify(json) : null
    out.push(...lowResNotesForSide(zone, text, z.print_area))
  }
  return out
}
