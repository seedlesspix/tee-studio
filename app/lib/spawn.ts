// Where a NEW object lands in the print box — PURE (pre-launch review D-31, 2026-11-30). Every add used to drop
// dead-center, so a second piece of art sat exactly on top of the first. Now: the center when it is free, else
// step diagonally (down-right) until the candidate is clear of every existing object's center, bounded so the
// new object still sits fully inside the box. The step is a fraction of the box, so it scales with the garment.

export type Pt = { x: number; y: number }
export type SpawnBox = { cx: number; cy: number; w: number; h: number }

export const CASCADE_STEP_FRACTION = 0.06
export const CASCADE_MAX_STEPS = 8

export function cascadeSpawn(existingCenters: readonly Pt[], box: SpawnBox, objW: number, objH: number, stepFraction = CASCADE_STEP_FRACTION): Pt {
  const step = Math.max(1, Math.min(box.w, box.h) * stepFraction)
  const near = step * 0.75
  // How far the center may move and keep the object inside the box.
  const maxOff = Math.max(0, Math.min(box.w / 2 - objW / 2, box.h / 2 - objH / 2))
  let last: Pt = { x: box.cx, y: box.cy }
  for (let k = 0; k <= CASCADE_MAX_STEPS; k++) {
    const off = k * step
    if (off > maxOff) break
    const cand = { x: box.cx + off, y: box.cy + off }
    last = cand
    const taken = existingCenters.some(c => Math.abs(c.x - cand.x) < near && Math.abs(c.y - cand.y) < near)
    if (!taken) return cand
  }
  return last
}

// Uniform shrink-only fit factor for an intrinsic size into a max box (1 = already fits).
export function fitFactor(w: number, h: number, maxW: number, maxH: number): number {
  if (!(w > 0) || !(h > 0) || !(maxW > 0) || !(maxH > 0)) return 1
  return Math.min(maxW / w, maxH / h, 1)
}
