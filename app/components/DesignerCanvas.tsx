'use client'
// Module-level variable to persist active object across button clicks
let _activeObj: any = null
// Transient per-session id assigned to canvas objects for the Layers list (stable React keys +
// row→object lookup). NOT persisted (absent from CANVAS_CUSTOM_PROPS) — objects are re-ided on restore.
let _layerSeq = 0
const NN_ROW_ID = '__nn__' // the single collapsed "Names & Numbers" row's id

import { useEffect, useRef, useState, useCallback, useLayoutEffect } from 'react'
import { supabase } from '../lib/supabase'
import { isDarkHex, defaultInk, svgFillColors, shouldRecolorArtForDarkGarment } from '../lib/ink'
import { cascadeSpawn, fitFactor } from '../lib/spawn'
import { displayMockupUrl } from '../lib/mockupDisplay'
import { orderedSizeKeys, reorderQuantities } from '../lib/sizes'
import Notice, { type NoticeState } from './Notice'
import CanvasStage from './CanvasStage'
import { getProduct } from '../lib/shopify'
import { buildColorImageMap, getColorImages } from '../lib/productImages'
import { normalizeColorKey } from '../lib/mockupFilename'
import { deriveProductZones, zoneLabel, customerZoneLabel, isSleeveZone } from '../lib/zones'
import { areaHasArc, hasDrawnArc, hiddenToolKeys, shouldShowArcGuide } from '../lib/toolVisibility'
import { degreesArcGuide, curveNudge, shiftPath } from '../lib/curvePath'
import { shouldPulseLogin, hasLoginPulsed, markLoginPulsed, LOGIN_PULSE_MS } from '../lib/loginNudge'
import { AUTODRAFT_KEY, buildEnvelope, parseEnvelope, shouldRestore } from '../lib/autodraft'
import { allowNextLeave, shouldPromptBeforeLeave } from '../lib/leaveGuard'
import { placedInches, lowResTier, effectiveDpi } from '../lib/lowRes'
import { maxScaleForRotation } from '../lib/rotationFit'
import NamesNumbersPanel from './NamesNumbersPanel'
import { type RosterEntry, type NnRole, NN_ROLE_PROP, entryHasContent, condensedScaleX, rosterShirtCount, rosterSizeQuantities, rosterValue, jerseyStackLayout } from '../lib/namesNumbers'
import { renderCurvedArc, CURVE_BAKE_DENSITY, effectiveCurvedScale } from '../lib/curvedArc'
import { bezierControlFromPeak, type Pt } from '../lib/curvePath'
import { applyEmbroideryLook, removeEmbroideryLook } from '../lib/embroideryLook'
import { drawDeleteIcon, drawRotateIcon, drawResizeIcon, makeHandleRender } from '../lib/selectionHandles'
import { useT } from './StringsProvider'
import { format } from '../lib/uiStrings'
import { refitSide, rebakeCurveParams, type RefitBox, type CanvasObj } from '../lib/refitEngine'
import { boxFromSnapshot, isSnapshot, boxFromPct } from '../lib/boxSnapshot'

// Locked jersey placeholders can't be moved/resized/rotated by the customer (geometry is canonical;
// only font + color are theirs). These locks ENFORCE that on desktop AND mobile regardless of which
// control handles show; the control sets are separately trimmed to delete-only for a placeholder.
const NN_LOCK_PROPS = {
  lockMovementX: true, lockMovementY: true,
  lockScalingX: true, lockScalingY: true, lockRotation: true,
} as const

// Placeholders are single-line, all-caps/digits, display-only. Fabric IGNORES lineHeight for a
// single line's box height (calcTextHeight uses getHeightOfLineImpl for the last line, no lineHeight
// factor) — so the box is fontSize × _fontSizeMult (default 1.13) with a fat descender gap below the
// caps (_fontSizeFraction default 0.222). We tune BOTH: a small _fontSizeFraction keeps the BOTTOM
// tight (no empty band under the letters), while _fontSizeMult stays high enough that the ASCENT
// (=(1-frac)×mult ≈ 0.83) exceeds even tall-cap jersey fonts — otherwise their caps poke out the top
// of the box (and risk the print area). Ascent 0.83 covers ~any font; bottom stays hugged. NAME also
// sits with head room from the print-area top (STACK_Y_FRAC) so no font's caps can exceed the zone.
const NN_TEXT_METRICS = { _fontSizeMult: 0.88, _fontSizeFraction: 0.06 } as const
import { toPctContain, mockupPxToCanvas, CANVAS_W, CANVAS_H, type PrintAreaPct } from '../lib/printAreaGeometry'
import ActionBar from './ActionBar'
import Stepper from './Stepper'
import Rail from './Rail'
import SelectionPanel from './SelectionPanel'
import LayersPanel, { type LayerKind, type LayerRow } from './LayersPanel'
import MobileToolBand from './MobileToolBand'
import MobileTextBand from './MobileTextBand'
import MobileUploadBand from './MobileUploadBand'
import MobileArtBand from './MobileArtBand'
import { type UploadItem } from './MyUploadsPanel'
import {
  AlignStartVertical, AlignCenterVertical, AlignEndVertical,
  AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  Undo2, Redo2, ZoomIn, ZoomOut, Frame,
} from 'lucide-react'
import MyDesignsDrawer, { type SavedDesign } from './MyDesignsDrawer'
import ProductPickerModal, { type TemplateProduct } from './ProductPickerModal'
import { stripDeepLinkParams, methodsCompatible, bareProductId } from '../lib/deepLink'
import { normalizeShopifyProductId } from '../lib/productImages'
import PrintSizePreview, { type PrintPreviewData } from './PrintSizePreview'
import { useCustomerSession } from '../hooks/useCustomerSession'
import { useAdminSession } from '../hooks/useAdminSession'
import { knockoutColorGlobal, knockoutWhiteFromEdges, elementToImageData, imageDataToPngDataUrl, sampleColorAt, cropToDataUrl } from '../lib/imageEdit'

// Uploads a File/Blob/data-URI to Cloudinary (unsigned preset) and returns the
// hosted image URL + metadata, or null if Cloudinary isn't configured or the
// upload fails. Used to give every "My Uploads" library entry a durable URL;
// the designer still works without Cloudinary (the library just won't persist).
async function uploadToCloudinary(
  file: File | Blob | string,
): Promise<{ url: string; publicId: string; width?: number; height?: number } | null> {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
  const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET
  if (!cloudName || !uploadPreset) return null
  try {
    const fd = new FormData()
    fd.append('file', file as Blob)
    fd.append('upload_preset', uploadPreset)
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: fd,
    })
    if (!res.ok) return null
    const data = await res.json()
    return { url: data.secure_url, publicId: data.public_id, width: data.width, height: data.height }
  } catch {
    return null
  }
}

// Max upload size. Cloudinary's unsigned /image/upload rejects files over the plan's
// image cap (free tier = 10 MB), which used to fail silently — worst for PDFs, where the
// preview was kept but the original was dropped with no error. We now validate client-
// side FIRST for a clear rejection + a "just email us" pressure valve.
// ← ONE NUMBER TO CHANGE: bump to 20 when the account upgrades to the paid tier at launch.
const MAX_UPLOAD_MB = 10
// Upload-box guidance (customer-facing). EDITABLE STRING — destined for the labels-as-data /
// language editor (not built yet); until it exists, tune the wording here. The size interpolates
// MAX_UPLOAD_MB so it ALWAYS matches the real limit (shows 10 MB now, 20 MB after the launch bump).
// Low-resolution WARNING (never blocks — a quality nudge, unlike the hard MAX_UPLOAD_MB cap). Two tiers,
// two tailored messages (Denise 2026-08-06). The tier MATH + thresholds live in ../lib/lowRes (shared
// with the OrderInfo.txt bench flag so they can't disagree); only these EDITABLE customer STRINGS live
// here (destined for the labels-as-data / language editor). Applies to RASTER uploads only (SVG clipart
// is vector → never low-res). See project_lowres_warning.
const LOWRES_MSG_SMALL = '⚠ This image is low-resolution and may print blurry. For the sharpest print use 300 DPI or higher — or email us your original file.'
const LOWRES_MSG_PLACED = '⚠ Low resolution at this size — may print blurry. Try making it smaller, use a higher-resolution image, or email us your original.'
// Customer-facing method labels (Denise: the site says "Print", never "Screen Print"). Editable /
// labels-as-data-ready; the internal keys (screen_print/embroidery) are load-bearing and never change.
const METHOD_LABELS: Record<string, string> = { screen_print: 'Print', embroidery: 'Embroidery' }
const methodLabel = (m: string) => METHOD_LABELS[m] || m
// Rail tools that don't apply to embroidery — hidden entirely in embroidery mode (Denise). Upload =
// raster (can't be embroidered); names = the print cut-file N&N (embroidered N&N needs stitch files,
// a future thread). Keep Text (embroidery fonts) · Thread colors · Art (embroidery clipart) · Curve.
const HIDDEN_FOR_EMBROIDERY = ['upload', 'names']
// The full tool-visibility rule (Upload by method, Art by whether any art supports the method, Names by zone /
// method / template) is the pure `hiddenToolKeys` in app/lib/toolVisibility.ts — the old "hat_back is
// text-only" zone rule (2026-12-02) lives on only for Names & Numbers there.
// Customer-facing address for the "email us the big file" valve. Shown in the reject
// message so an oversize file still reaches the shop.
const SUPPORT_EMAIL = 'orders@tshirtdeli.com' // TODO(Denise): confirm the real address

interface ShopifyVariant {
  id: string
  title: string
  availableForSale: boolean
  price: { amount: string; currencyCode: string }
  selectedOptions: { name: string; value: string }[]
}

interface ShopifyProduct {
  id: string
  title: string
  options: { name: string; values: string[] }[]
  variants: { edges: { node: ShopifyVariant }[] }
  images: { edges: { node: { url: string; altText: string } }[] }
}

interface Props {
  productId: string
  variantId: string
  productTitle: string
  productPrice: number
  designId?: string
  restoreId?: string
  // Quantity carried from the product page (?quantity=). Applied to the
  // matched size so the count survives into design_orders. Optional/blank → 1.
  initialQuantity?: string
  // D2 Design Portability: when true, the designId design was made on a DIFFERENT product — re-fit its
  // artwork onto THIS product's print box on open (proportional scale-to-fit + re-center) instead of a
  // plain edit-restore. Set by the "Use on another product" flow.
  refit?: boolean
  // D2 color reconcile: the color to prefer on load (?color=), carried from the saved design so a port
  // lands on the SAME color when the target offers it (exact name match), else the target's first color.
  // Only used when no variant_id pins a color.
  initialColor?: string
  // Edit-from-cart (item 28): the design_order id whose existing cart line(s) to replace when this edit
  // finishes. Carried through Next Step → the order page's add-to-cart (as replaceDesignOrderId).
  replaceCart?: string
  // …and the exact cart line KEY, so the order page can remove that line first-party (seamless replace).
  replaceLine?: string
  // Grab 'n Go deep link (2026-10-16): a library design (by its design number) to place on open through
  // the normal Art-panel spawn path, once the garment + print box are on screen. Resolved by the designer
  // page from ?design=T2491 via /api/deep-link.
  placeDecal?: PlaceDecal
  // …and whether the garment picker should open on load ("Put it on something") — true when the link
  // chose no garment, so the FIRST decision is the garment.
  openPickerOnLoad?: boolean
}

// Grab 'n Go deep link: the art to place on open. Mirrors ClipartPanel's ArtMeta (decal + methods).
export type PlaceDecal = { number: number; name: string; fileUrl: string; fileType: string; supportedMethods?: string[] }

const COLOR_HEX_MAP: Record<string, string> = {
  'Black': '#1a1a1a',
  'White': '#f5f0e8',
  'Natural': '#e8dcc8',
  'Navy': '#1b3a6b',
  'Forest Green': '#2e5e3e',
  'Athletic Grey': '#9e9e9e',
  'Athletic Heather': '#9e9e9e',
  'Charcoal': '#4a4a4a',
  'Red': '#c0392b',
  'Royal Blue': '#1a4b9e',
  'Cardinal': '#8b0000',
  'Maroon': '#6b0000',
  'Purple': '#5b4fcf',
  'Gold': '#c9a227',
  'Orange': '#d35400',
  'Kelly Green': '#1e8449',
  'Light Pink': '#e0abe0',
  'Light Blue': '#7ac7ee',
  'Columbia Blue': '#2283de',
  'Silver': '#c0c0c0'
}

// Props Fabric's default serializer drops but we rely on. `_uploadSrc` is the
// stamp that ties a placed image back to its uploaded file — see the used-files
// filter in saveDesignAndAddToCart.
const CANVAS_CUSTOM_PROPS = ['_isSvg', '_originalText', '_currentColor', '_isCurvedText', '_uploadSrc',
  '_uploadName', // the customer's original filename for an upload (Layers label, order-page low-res note) — D-35
  // Bake params for a curved-text image, so selecting it reflects the curve
  // slider + font/size/color and adjusting the curve re-bakes from its OWN values.
  '_curveAmount', '_curveFontFamily', '_curveFontSize', '_curveFill', '_curveBold', '_curveItalic', '_curveCharSpacing', '_curveUppercase',
  '_curvePath', // Z-hp type-on-path: the admin-drawn quadratic a curved text follows (persist so re-open + the cut match)
  '_curveAnchor', // where a type-on-path bake sits ON its arc (image center); nudge = center − anchor, derived (2026-12-02)
  '_curveDensity', // bake density of a curved image (2 since 2026-10-23); its Fabric scale = size / density — the cut engine divides it out
  '_isVectorUpload', // an uploaded SVG (vector) — excluded from the low-res warning (client + bench)
  '_cutFromDifferentSource', // convert/re-add whose bench cut-source differs from _uploadSrc — cut-edge preview suppressed (Lens 2)
  '_nnRole', // Names & Numbers placeholder role ('name'|'number') — the substitution + cut-file split key
  // A placed DESIGN (decal): the admin-assigned number + its name, frozen onto the object so the order
  // can record which decals were used (sell-through). Survives serialization via this allowlist.
  '_decalNumber', '_decalName',
  // Which print methods a placed art supports — a method switch keeps art valid in the new method
  // (dual-method clipart survives Print↔Embroidery) instead of removing everything.
  '_supportedMethods',
  // SVG clipart displayed as a HI-RES raster (crisp when enlarged): the object's src is a big rasterized
  // data-URL, so keep the ORIGINAL svg url here for the cut/layout engines (they fetch it + key off viewBox).
  '_svgOrigSrc']

// An UPLOADED image is loaded into Fabric FROM a base64 data-URL, so its serialized `src` carries the whole
// image; `_uploadSrc` holds the hosted (Cloudinary/storage) URL for those same bytes. Rewrite `src` -> that
// hosted URL in the SERIALIZED json so canvas_json REFERENCES the image instead of embedding it — otherwise
// one multi-MB upload pushes the inline save/draft POST past Vercel's 4.5MB request-body cap (413
// FUNCTION_PAYLOAD_TOO_LARGE). Operates on the plain toObject() OUTPUT only; the live Fabric object keeps its
// data-URL src, so nothing on-canvas re-fetches or flickers. crossOrigin='anonymous' is set alongside so the
// restored image (Edit design / draft restore) loads CORS-clean and the canvas stays exportable (Cloudinary
// serves Access-Control-Allow-Origin). No hosted _uploadSrc yet (Cloudinary still uploading, or unconfigured)
// -> the object is left as-is, preserving the image over the size win. Library SVG clipart (_svgOrigSrc, no
// _uploadSrc) is intentionally untouched — its restore re-rasterizes hi-res and needs the raster src.
const dehydrateUploadedSrcs = (serialized: any): any => {
  const walk = (objs: any[]) => {
    for (const o of objs) {
      if (o && typeof o.src === 'string' && o.src.startsWith('data:') &&
          typeof o._uploadSrc === 'string' && !o._uploadSrc.startsWith('data:')) {
        o.src = o._uploadSrc
        o.crossOrigin = 'anonymous'
      }
      if (Array.isArray(o?.objects)) walk(o.objects) // groups / nested objects
    }
  }
  if (Array.isArray(serialized?.objects)) walk(serialized.objects)
  return serialized
}

// Rasterize an SVG at HIGH RES so library clipart stays crisp when enlarged. A plain FabricImage.fromURL
// rasterizes the SVG at its tiny natural size (~250px) → blur when scaled up. Fetch the SVG, PRESERVE its
// viewBox, and set a large root width/height so the browser rasterizes at ~targetPx. The cut/layout engines
// read the ORIGINAL url (via _svgOrigSrc) and key off the viewBox, so the bigger display width is invariant
// there (sImgX = width/viewBox). Interim; the true-vector load is the parked proper fix. Falls back to a
// plain natural-size load on any hiccup (CORS/parse) — may blur, but never fails to place.
async function loadSvgHiRes(FabricImage: any, url: string, targetPx = 1500): Promise<any> {
  try {
    const res = await fetch(url, { mode: 'cors' })
    if (!res.ok) throw new Error('fetch')
    const text = await res.text()
    const open = text.match(/<svg\b[^>]*>/i)?.[0]
    if (!open) throw new Error('no <svg>')
    let vbW = 0, vbH = 0
    const vb = open.match(/viewBox\s*=\s*"([^"]+)"/i)
    if (vb) { const p = vb[1].trim().split(/[\s,]+/).map(Number); vbW = p[2]; vbH = p[3] }
    if (!(vbW > 0 && vbH > 0)) {
      vbW = parseFloat(open.match(/\bwidth\s*=\s*"([\d.]+)/i)?.[1] || '') || 0
      vbH = parseFloat(open.match(/\bheight\s*=\s*"([\d.]+)/i)?.[1] || '') || 0
    }
    if (!(vbW > 0 && vbH > 0)) throw new Error('no dims')
    const scale = targetPx / Math.max(vbW, vbH)
    const outW = Math.round(vbW * scale), outH = Math.round(vbH * scale)
    let newOpen = open.replace(/\s(width|height)\s*=\s*"[^"]*"/gi, '')        // drop the root width/height
    if (!/viewBox\s*=/i.test(newOpen)) newOpen = newOpen.replace(/<svg\b/i, `<svg viewBox="0 0 ${vbW} ${vbH}"`)
    newOpen = newOpen.replace(/<svg\b/i, `<svg width="${outW}" height="${outH}"`) // scale up (viewBox preserved)
    const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text.replace(open, newOpen))
    return await FabricImage.fromURL(dataUrl, { crossOrigin: 'anonymous' })
  } catch {
    return await FabricImage.fromURL(url, { crossOrigin: 'anonymous' })
  }
}

// Fallback size list ONLY — real sizes come per-product from the Shopify Size
// option (see productSizes). Used when a product exposes no Size option.
const SIZES = ['S', 'M', 'L', 'XL', '2XL', '3XL']

// buildColorImageMap / getColorImages now live in ../lib/productImages (shared
// with the template admin) and match by color-name-contains rather than a rigid
// filename parse.

// Constrain a Fabric object to stay within the print area bounds
function constrainObject(obj: any, bounds: { left: number; top: number; right: number; bottom: number }) {
  // Use aCoords for accurate canvas-relative bounding box. Take min/max across ALL FOUR corners — for a
  // ROTATED object any corner can be the extreme on a given axis, so the old two-corners-per-edge form
  // (min(tl,bl) etc., correct only when axis-aligned) computed a too-small box and a rotated object
  // could be dragged out of the print area. (Pre-existing since the initial commit.)
  obj.setCoords()
  const coords = obj.aCoords
  if (!coords) return

  const xs = [coords.tl.x, coords.tr.x, coords.bl.x, coords.br.x]
  const ys = [coords.tl.y, coords.tr.y, coords.bl.y, coords.br.y]
  const objLeft   = Math.min(...xs)
  const objRight  = Math.max(...xs)
  const objTop    = Math.min(...ys)
  const objBottom = Math.max(...ys)

  let newLeft = obj.left
  let newTop  = obj.top

  if (objLeft < bounds.left)    newLeft = obj.left + (bounds.left  - objLeft)
  if (objRight > bounds.right)  newLeft = obj.left - (objRight - bounds.right)
  if (objTop < bounds.top)      newTop  = obj.top  + (bounds.top   - objTop)
  if (objBottom > bounds.bottom) newTop = obj.top  - (objBottom - bounds.bottom)

  obj.set({ left: newLeft, top: newTop })
  obj.setCoords()
}

// Loads an image only to read its natural pixel dimensions (naturalWidth/Height
// need no CORS). Used to convert admin-captured print-area pixels into the
// percentages the overlay renders. Resolves null on error.
// Font families a saved side's objects need — plain text's fontFamily and a curved bake's source font — so a
// restore can load them BEFORE Fabric measures anything. With on-demand fonts (FontProvider registers, never
// preloads) a restored text would otherwise be measured + drawn in a fallback face.
function fontFamiliesInObjects(lists: unknown[]): string[] {
  const out = new Set<string>()
  for (const l of lists) {
    if (!Array.isArray(l)) continue
    for (const o of l as Array<Record<string, unknown>>) {
      const f = o?.fontFamily || o?._curveFontFamily
      if (typeof f === 'string' && f) out.add(f)
    }
  }
  return [...out]
}
function objectsOfJson(cj: unknown): unknown[] {
  if (!cj) return []
  try {
    const p = typeof cj === 'string' ? JSON.parse(cj) : cj
    return Array.isArray(p?.objects) ? p.objects : []
  } catch { return [] }
}

function getImageNaturalSize(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image()
    // Same CORS mode as the stage <img crossOrigin="anonymous">, so the browser shares ONE request / cache entry
    // for the mockup instead of downloading it twice (the duplicate used to finish at ~11 s and gate the print
    // box — pre-launch review D-2, measured 2026-11-30).
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = url
  })
}

export default function DesignerCanvas({
  productId, variantId, productTitle, productPrice, designId = '', restoreId = '', initialQuantity = '', refit = false, initialColor = '', replaceCart = '', replaceLine = '',
  placeDecal, openPickerOnLoad = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const shirtImgRef = useRef<HTMLImageElement>(null)
  const [fabricCanvas, setFabricCanvas] = useState<any>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [product, setProduct] = useState<ShopifyProduct | null>(null)
  // True when /api/product can't load this product (unpublished/unavailable/not found in Shopify) — the
  // designer shows a graceful "unavailable" message instead of a blank, broken canvas.
  const [productUnavailable, setProductUnavailable] = useState(false)
  const [selectedColor, setSelectedColor] = useState<string>('')
  const [selectedVariant, setSelectedVariant] = useState<ShopifyVariant | null>(null)
  const [shirtHex, setShirtHex] = useState('#1a1a1a')
  const [colorImageMap, setColorImageMap] = useState<Record<string, { front: string; back: string }>>({})
  // Per-template garment colors (hex + optional swatch image), keyed by color
  // name. Loaded from product_template_colors; drives the swatch rendering and
  // the selected_color_hex capture, with COLOR_HEX_MAP as the fallback for
  // non-templated products.
  const [templateColors, setTemplateColors] = useState<Record<string, { hex: string; swatch_image_url: string | null }>>({})
  // Print Zones Z2: the active print zone. Retyped from 'front'|'back' to a zone string so the same state
  // can hold sleeves / hat_back. All existing `=== 'front'` / `=== 'back'` comparisons stay valid; new
  // zones simply add more possible values. Front/back remain the only reachable values until the zone
  // selector (Z2b) + capture (Z3) land.
  const [shirtView, setShirtView] = useState<string>('front')
  const [hasBackImages, setHasBackImages] = useState(false)
  // Ref mirror so method-reactive callbacks read the back-photo signal without a stale closure.
  const hasBackImagesRef = useRef(false)
  // Print Zones Z2b: this product's zones in canonical order (front, back, sleeves, hat_back), derived
  // from its template print areas. Drives the zone selector. Default front/back; set at product load.
  const [zones, setZones] = useState<string[]>(['front', 'back'])
  const [printArea, setPrintArea] = useState<{xPct:number,yPct:number,widthPct:number,heightPct:number} | null>(null)
  const [activeTab, setActiveTab] = useState<'text' | 'upload' | 'clipart' | 'style' | 'names' | 'layers'>('text')
  // Names & Numbers roster (Phase 1: component state + auto-draft; DB persistence = Phase 2 migration).
  const [roster, setRoster] = useState<RosterEntry[]>([])
  const [nnFields, setNnFields] = useState<{ name: boolean; number: boolean; title: boolean }>({ name: false, number: false, title: false })
  const [selectedNnRole, setSelectedNnRole] = useState<'name' | 'number' | 'title' | null>(null) // which placeholder is selected (drives in-panel styling)
  // Live roster preview: substitutes one entry onto the placeholders so the customer sees a real
  // shirt cycle through the list. TRANSIENT — never persisted. nnPreviewRef mirrors the index so
  // the auto-draft writer / snapshot / side-swap can synchronously tell "we're mid-preview, restore
  // the sample first" without waiting for a re-render. nnPreviewSavedRef holds each placeholder's
  // sample text + base scaleX to restore on exit.
  const [nnPreviewIndex, setNnPreviewIndex] = useState<number | null>(null)
  const nnPreviewRef = useRef<number | null>(null)
  const nnPreviewSavedRef = useRef<Map<any, { text: string; scaleX: number }>>(new Map())
  const [textInput, setTextInput] = useState('')
  const [selectedFont, setSelectedFont] = useState('Arial Black')
  const [textColor, setTextColor] = useState('#ffffff')
  // Default new-text size. Stays 36 for SSR parity (a lazy mobile initializer would
  // hydrate-mismatch: server prerenders 36, a phone would hydrate 70). A mount effect
  // below bumps mobile to 70 (see the fontSize mobile-default effect).
  const [fontSize, setFontSize] = useState(36)
  const t = useT() // admin-editable wording (Language editor, BETA item 9)
  // Method DISPLAY name via the Language editor ("Print"/"Embroidery"); falls back to the hardcoded map
  // for any method key not registered. Internal keys (screen_print/embroidery) are unaffected.
  const tMethod = (m: string) => { const s = t('method.' + m); return s.startsWith('method.') ? methodLabel(m) : s }
  const uploadGuidanceText = format(t('upload.guidance', 'Vector or high-resolution artwork (300 DPI or more) will look best. Max size {max} MB.'), { max: MAX_UPLOAD_MB })
  const [printMethod, setPrintMethod] = useState<string>('')
  // Embroidery mode (2026-08-06): a product's template can support MULTIPLE print methods (e.g. a hat =
  // print OR embroidery). supportedMethods drives the in-designer Print/Embroidery toggle; a single
  // supported method locks with no toggle. printMethod is the active one. The template is the source of
  // truth (default_print_method); the legacy Shopify metafield is a fallback for non-templated products.
  const [supportedMethods, setSupportedMethods] = useState<string[]>([])
  // Per-product Names & Numbers gate (2026-08-07): a template can turn OFF N&N for products it doesn't
  // belong on (accessories, etc.). Default true (non-templated + un-flagged products keep N&N).
  const [namesNumbersEnabled, setNamesNumbersEnabled] = useState(true)
  // Cached so a method toggle can re-pick this product's per-method print area without re-fetching.
  const loadedTemplateRef = useRef<any>(null)
  const mockupNaturalRef = useRef<{ w: number; h: number } | null>(null)
  // Set when a switch TO embroidery is confirmed: existing text is reset to the default embroidery font
  // + thread color once that config finishes loading (it loads async after setPrintMethod). See the
  // conversion effect near fetchDesignerConfig.
  const pendingEmbConvertRef = useRef(false)
  // The reverse of pendingEmbConvertRef: set when switching FROM embroidery back to a print method, so
  // the reconcile effect resets any embroidery-ONLY font (which the cut outliner can't outline — a
  // silent cut-file failure) back to the print default. Only INVALID fonts are touched; a font valid in
  // both methods is left as the customer's choice.
  const pendingPrintReconcileRef = useRef(false)
  // True once the customer has used the method toggle, so the (async) product-load resolution can't
  // clobber their choice if they toggle during the load window.
  const userToggledMethodRef = useRef(false)
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right' | 'justify'>('center')
  const [selectedSvgColor, setSelectedSvgColor] = useState<string>('#000000')
  // Print Zones Z3: per-zone print surcharge keyed by zone (front/back/left_sleeve/right_sleeve/hat_back).
  // designer_pricing now carries a `zone` on every active row (front/back backfilled), so one map covers
  // all zones. Charge = sum of this map over the zones that actually have design content.
  const [zonePricing, setZonePricing] = useState<Record<string, number>>({ front: 12, back: 12 })
  // Per method: is there at least one active library art item that supports it? Drives whether the Art tool is
  // offered at all (hidden when known-zero — embroidery until art is tagged for it; unknown = shown).
  const [artAvailableByMethod, setArtAvailableByMethod] = useState<Record<string, boolean>>({})
  const [dbFonts, setDbFonts] = useState<{ label: string; value: string; category?: string | null }[]>([])
  const [dbColors, setDbColors] = useState<{ label: string; hex: string }[]>([])
  // The method dbFonts/dbColors were loaded FOR. Both methods have non-empty sets, so "is the embroidery
  // palette loaded yet?" can't be answered by length — the warn+convert restyle must wait until this
  // equals the target method, or it would restyle text to the STALE (print) palette then lock itself out.
  const [configMethod, setConfigMethod] = useState('')
  // Bumped once the product's template + mockup size are cached, so the print-area effect re-picks the
  // area on template-load (not just on method change) — needed when the resolved method equals the
  // initial one (setPrintMethod is then a no-op and wouldn't otherwise fire the effect).
  const [templateReadyTick, setTemplateReadyTick] = useState(0)
  const [letterSpacing, setLetterSpacing] = useState(0)
  const [lineHeight, setLineHeight] = useState(1.16) // Fabric IText default; the Line Spacing slider drives this (multi-line text)
  const [isBold, setIsBold] = useState(false)
  const [isItalic, setIsItalic] = useState(false)
  // BETA #32(a) — upload-rights confirmation. Defaulted CHECKED on 2026-08-12; REVERSED 2026-11-30 (pre-launch
  // review D-27, Denise): the customer ticks it themselves, every visit — a pre-ticked rights statement is
  // not a confirmation. Unchecked blocks uploads (enforced in handleImageUpload via the ref, which also
  // covers drag-drop). Ref mirrors state for the stable handler.
  const [uploadRightsOk, setUploadRightsOk] = useState(false)
  const uploadRightsOkRef = useRef(false)
  useEffect(() => { uploadRightsOkRef.current = uploadRightsOk }, [uploadRightsOk])
  const [isUppercase, setIsUppercase] = useState(false)
  const [textShadow, setTextShadow] = useState(false)
  const [textOutline, setTextOutline] = useState(false)
  const [textDirection, setTextDirection] = useState<'horizontal' | 'vertical' | 'curve-up' | 'curve-down'>('horizontal')
  const [curveAmount, setCurveAmount] = useState(0)
  // Bumped when the WORDS of a selected curved text are edited — a dep of the curve effect, so the arc
  // re-bakes with the new words (in-place re-wording; letter-spacing already re-bakes the same way).
  const [curveTextTick, setCurveTextTick] = useState(0)
  const [selectedTextPreview, setSelectedTextPreview] = useState<string>('')
  const [selectedObjectType, setSelectedObjectType] = useState<'text' | 'image' | 'svg' | null>(null)
  // Low-resolution warning for the SELECTED raster upload (null = fine / not an upload). Recomputed on
  // select + live while scaling — a bigger placement lowers effective DPI. Never blocks. See the
  // LOWRES_* constants + lowResMessageFor.
  const [lowResWarning, setLowResWarning] = useState<string | null>(null)
  // "Preview at print size" (Lens 1): whether the selected object is a raster upload with a known
  // physical placement (so we can render it at true print scale), and the payload for the open modal.
  // Availability is set alongside the low-res warning in refreshLowRes; the modal recomputes fresh on click.
  const [printPreviewAvailable, setPrintPreviewAvailable] = useState(false)
  // Text cues (pre-launch review): the selected text's printed size in inches (D-20) and a "wrapped to fit"
  // note when reWrapText added line breaks the customer didn't type (D-19). Both follow the selection.
  const [textInches, setTextInches] = useState<{ w: number; h: number } | null>(null)
  const [wrapNote, setWrapNote] = useState<string | null>(null)
  // On-page notice (D-34) — every former notify() in the designer goes through notify(); the Notice component
  // at the root renders + auto-hides it. Keyed so a repeated message restarts the timer.
  const [notice, setNotice] = useState<NoticeState>(null)
  const notify = useCallback((text: string) => setNotice({ id: Date.now(), text }), [])
  const closeNotice = useCallback(() => setNotice(null), [])
  const [printPreview, setPrintPreview] = useState<PrintPreviewData | null>(null)
  // Upload-image editing (Phase 5): eyedropper mode for Remove-a-Color, its tolerance, a busy
  // flag so the tool buttons disable while a pixel op + re-upload runs, a LIVE-PREVIEW state
  // (pick a color -> preview while dragging tolerance -> Apply/Cancel), and a tick to re-evaluate
  // the Undo/Redo enabled state (edit history lives on the Fabric object, not in React state).
  const [eyedropperActive, setEyedropperActive] = useState(false)
  const [removeColorTol, setRemoveColorTol] = useState(30)
  const [imageEditBusy, setImageEditBusy] = useState(false)
  const [colorPreview, setColorPreview] = useState(false)
  const colorPreviewRef = useRef<{ obj: any; original: ImageData; originalSrc: string; pickedColor: { r: number; g: number; b: number } } | null>(null)
  const [editHistTick, setEditHistTick] = useState(0)
  // Manual drag-crop: a Fabric Rect overlay + 4 dimming scrims + the image it's cropping.
  const [cropMode, setCropMode] = useState(false)
  const cropRectRef = useRef<{ rect: any; img: any; scrims: any[]; sync: () => void; angle: number } | null>(null)
  // Reactive count of objects on the CURRENT side's canvas — drives the blank-shirt
  // empty-state overlay (greeting + on-garment CTAs). Updated on object:added/removed.
  const [canvasObjectCount, setCanvasObjectCount] = useState(0)
  // Layers list nudge: a pure reorder (bringObjectForward/sendObjectBackwards) changes neither the
  // object count nor fires add/removed, so bump this to force the Layers panel to re-read getObjects().
  const [layersTick, setLayersTick] = useState(0)

  // ── Mobile (BLOCKER-2, canvas-scaling pass) ──────────────────────────────────
  const stageAreaRef = useRef<HTMLElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const [isMobile, setIsMobile] = useState(false)
  // Live mirror of isMobile for callbacks captured once at canvas-init (the pre-existing
  // applyControls closure) that can't see React state updates.
  const isMobileRef = useRef(false)
  const [stageScale, setStageScale] = useState(1)
  // Mobile pinch-to-zoom ON THE SHIRT (Denise 2026-08-09). App-level: a two-finger pinch
  // CSS-transforms the stage wrapper (view-only — Fabric re-reads the live bounding rect per
  // pointer event, so object coords stay correct at any zoom, exactly like stageScale). Only
  // the shirt zooms (not the UI chrome). Single-finger stays with Fabric for object drag.
  // `view` drives the transform; viewRef mirrors it for the (non-React) gesture handler.
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const viewRef = useRef(view)
  useEffect(() => { viewRef.current = view }, [view])
  const pinchRef = useRef<{ startDist: number; startMid: { x: number; y: number }; startView: { zoom: number; x: number; y: number } } | null>(null)
  // Capture-phase listeners on the stage so a TWO-finger pan/zoom is intercepted before Fabric
  // (whose touch-action:none owns single-finger drags). Mobile only; desktop never attaches these.
  //
  // Zoomed-in is a WORKING mode (Denise): ONE finger selects/drags objects exactly as at 1× —
  // coordinate-safe because Fabric re-derives the touch→canvas scale from the LIVE transformed
  // getBoundingClientRect on every pointer event (_getPointerImpl), so the CSS zoom just works.
  // We swallow input ONLY while 2+ fingers are actually down (an active pan/zoom) — never "while
  // zoomed" generally. One subtlety: a pinch's finger 1 lands first as a 1-touch Fabric may grab,
  // so when the 2nd finger lands we cancel that grab (reset Fabric's private transform/selection
  // state, pinned to fabric 7.3.1) — the object doesn't move during pan/zoom and a leftover finger
  // can't drag it. To move an object after a pinch, lift and touch again (a fresh 1-finger drag).
  useEffect(() => {
    if (!isMobile) return
    const el = stageAreaRef.current
    if (!el) return
    const distOf = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const midOf = (t: TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 })
    const cancelFabricGesture = () => {
      const c = fabricCanvasRef.current as unknown as Record<string, unknown> & { discardActiveObject?: () => void; requestRenderAll?: () => void }
      if (!c) return
      c._currentTransform = null
      c._groupSelector = null
      c._isClick = false
      delete c.mainTouchId
      c.discardActiveObject?.()
      c.requestRenderAll?.()
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length < 2) return // single finger → Fabric owns it (select/drag at ANY zoom)
      // 2+ fingers → swallow so nothing reaches Fabric; only the exact 2-finger case baselines the pan/zoom.
      e.preventDefault(); e.stopPropagation()
      if (e.touches.length !== 2) return
      cancelFabricGesture() // undo any grab finger 1 started, so the object won't move while we pan/zoom
      pinchRef.current = { startDist: distOf(e.touches) || 1, startMid: midOf(e.touches), startView: { ...viewRef.current } }
    }
    const onMove = (e: TouchEvent) => {
      if (e.touches.length < 2 || !pinchRef.current) return // 1 finger → let Fabric drag (don't swallow)
      e.preventDefault(); e.stopPropagation()
      const p = pinchRef.current
      const zoom = Math.min(3, Math.max(1, p.startView.zoom * (distOf(e.touches) / p.startDist)))
      const m = midOf(e.touches)
      const x = zoom === 1 ? 0 : p.startView.x + (m.x - p.startMid.x)
      const y = zoom === 1 ? 0 : p.startView.y + (m.y - p.startMid.y)
      setView({ zoom, x, y })
    }
    const onEnd = (e: TouchEvent) => {
      if (!pinchRef.current) return // not in a pan/zoom → Fabric handles the single-finger end
      if (e.touches.length >= 2) return // still 2+ fingers → pan/zoom continues
      // Dropped below 2 fingers → END the pan/zoom. Swallow THIS transition so the lifting finger
      // doesn't reach Fabric, cancel any grab so a leftover finger can't drag, and snap back near 1×.
      e.preventDefault(); e.stopPropagation()
      pinchRef.current = null
      cancelFabricGesture()
      setView(v => (v.zoom <= 1.02 ? { zoom: 1, x: 0, y: 0 } : v))
    }
    el.addEventListener('touchstart', onStart, { passive: false, capture: true })
    el.addEventListener('touchmove', onMove, { passive: false, capture: true })
    el.addEventListener('touchend', onEnd, { passive: false, capture: true })
    el.addEventListener('touchcancel', onEnd, { passive: false, capture: true })
    return () => {
      el.removeEventListener('touchstart', onStart, true)
      el.removeEventListener('touchmove', onMove, true)
      el.removeEventListener('touchend', onEnd, true)
      el.removeEventListener('touchcancel', onEnd, true)
    }
  }, [isMobile])
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)')
    const update = () => { isMobileRef.current = mq.matches; setIsMobile(mq.matches) }
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  // fontSize mobile-default: bump the default new-text size to 70 on phones (36 pops
  // too small on a tiny screen — Denise round 2). Runs ONCE after hydration so there's
  // no SSR mismatch; the tool band is closed at mount and no text exists yet, so no
  // visible jump. Desktop keeps 36. A later selection overwrites this with the object's
  // own size, so it only seeds the FIRST new text.
  useEffect(() => {
    if (window.matchMedia('(max-width: 1023px)').matches) setFontSize(70)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Mobile designer touch model (Denise 2026-08-09/10):
  //  • Pull-to-refresh is intentionally OFF (Option A) — the fixed 100dvh app frame has no
  //    scrolling document for native PTR to hook, and overscroll-behavior:none (globals.css)
  //    backs that up, to protect against accidental mid-design refreshes. The browser reload
  //    button + auto-draft (restores on reload) cover any real refresh need.
  //  • Pinch-zoom is handled by the APP-LEVEL canvas zoom above (the two-finger `view` transform
  //    on the stage) — NOT browser page zoom: Fabric sets touch-action:none on its canvas, so the
  //    browser never receives the pinch on the shirt. There is deliberately no touch-lock class.

  // Mobile tool band (rework, ImprintNext pattern): the tools live in an IN-FLOW
  // fixed-height band at the bottom of the mobile column (MobileToolBand), NOT an
  // overlay — so the shirt is never covered. On load the band is CLOSED (just the
  // icon strip; the shirt gets full space and the on-shirt "Let's build it" card is
  // the invitation). It OPENS when you tap a tool/CTA or select an object; switching
  // tools while open doesn't resize the shirt. Desktop: isMobile false → never mounts.
  const [bandOpen, setBandOpen] = useState(false)
  useEffect(() => {
    if (isMobile && selectedObjectType) setBandOpen(true)
  }, [selectedObjectType, isMobile])

  // Mobile keyboard: handled entirely by the BROWSER. No visualViewport JS, no height
  // locking — those were the bug. The mobile shell uses a STABLE height
  // (.designer-mobile-shell: -webkit-fill-available / 100vh — neither reacts to the
  // iOS keyboard, unlike 100dvh) and the page is a normal scrolling document, so iOS
  // scrolls the focused text box into view on its own. This is ImprintNext's approach,
  // verified against the same iPhone/Chrome. See the .designer-mobile-shell + touch-
  // lock notes in globals.css. Desktop is untouched (it keeps lg:h-screen).

  // Companion to the sticky top bar: iOS scrolls the document to lift the focused text
  // box above the keyboard, but doesn't reliably scroll back on dismiss — leaving the
  // shirt (and, without the sticky bar, the price/Next Step) scrolled out of view. When
  // focus leaves the text fields (keyboard closing), snap the page back to the top.
  useEffect(() => {
    if (!isMobile || typeof window === 'undefined') return
    const onFocusOut = () => {
      setTimeout(() => {
        const ae = document.activeElement
        const typing = ae instanceof HTMLElement && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')
        if (!typing) window.scrollTo(0, 0)
      }, 80)
    }
    document.addEventListener('focusout', onFocusOut)
    return () => document.removeEventListener('focusout', onFocusOut)
  }, [isMobile])

  // Size the mobile shell to window.innerHeight (imperative, so no React lag). This is
  // the FIX for the top bar vanishing: -webkit-fill-available reported 767px on iOS
  // Chrome while the real window was 653px, so the column overflowed by 114px, became
  // scrollable, and the bar scrolled off. innerHeight is the true layout viewport, is
  // STABLE through the keyboard (verified: 653 with keyboard up AND down), and updates
  // on URL-bar show/hide + rotation via 'resize'. With the shell == the window, the
  // page fits (nothing to scroll) so the top bar can't leave.
  useEffect(() => {
    if (!isMobile || typeof window === 'undefined') return
    const apply = () => { if (shellRef.current) shellRef.current.style.height = window.innerHeight + 'px' }
    apply()
    window.addEventListener('resize', apply)
    window.addEventListener('orientationchange', apply)
    return () => {
      const el = shellRef.current
      if (el) el.style.height = ''
      window.removeEventListener('resize', apply)
      window.removeEventListener('orientationchange', apply)
    }
  }, [isMobile])



  // Below the lg breakpoint (1024px — tablets are touch users too), CSS-scale the
  // fixed 680×850 stage to fit the canvas area. The COORDINATE space stays 680×850
  // (objects/bounds/saves unchanged); only the DISPLAY scales — Fabric's pointer
  // math and our bounds math both read getBoundingClientRect, which includes the
  // transform, so it's scale-invariant. On DESKTOP `isMobile` is false → stageScale
  // stays 1 → NO transform → layout byte-identical (proven by the parity harness).
  //
  // NOT pinned (Denise's call): the shirt fills the space it actually HAS — biggest
  // on load (band closed, ~width-bound), then re-fits smaller when the band opens.
  // Pinning to the band-open size made the load shirt tiny with a huge empty halo;
  // the moderate re-fit is the better trade. The ResizeObserver re-fits on any
  // section-height change (band open/close, contextual align strip).
  useEffect(() => {
    if (!isMobile) { setStageScale(1); return }
    const el = stageAreaRef.current
    if (!el) return
    const compute = () => {
      const w = el.clientWidth, h = el.clientHeight
      if (w > 0 && h > 0) setStageScale(Math.min(w / 680, h / 850, 1))
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [isMobile])

  // Helper to constrain all objects on canvas after property changes
  const constrainAllObjects = () => {
    if (!fabricCanvas) return
    const canvasEl = canvasRef.current
    const overlay = document.querySelector('[data-print-area]') as HTMLElement
    if (!overlay || !canvasEl) return
    const canvasRect = canvasEl.getBoundingClientRect()
    const overlayRect = overlay.getBoundingClientRect()
    const scaleX = CANVAS_W  / canvasRect.width
    const scaleY = CANVAS_H / canvasRect.height
    const bounds = {
      left:   (overlayRect.left   - canvasRect.left)   * scaleX,
      top:    (overlayRect.top    - canvasRect.top)    * scaleY,
      right:  (overlayRect.right  - canvasRect.left)   * scaleX,
      bottom: (overlayRect.bottom - canvasRect.top)    * scaleY,
    }
    fabricCanvas.getObjects().forEach((obj: any) => {
      constrainObject(obj, bounds)
    })
    fabricCanvas.renderAll()
  }
  // Quantities keyed by the product's REAL sizes — populated on product load
  // (see productSizes). Starts empty so we never assume the adult size set.
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  // The product's sizes in Shopify's variant order (the merchant's intended
  // display order — never alphabetized: "3-6mo, 6-12mo" and "S, M, L" both
  // break under a sort). Falls back to module SIZES only if a product has no
  // Size option.
  const [productSizes, setProductSizes] = useState<string[]>([])
  // Mirror of productSizes for effects that run without it in their dep list (the D2 refit branch reads
  // the target's sizes to reconcile carried quantities, and it can't take productSizes as a dep).
  const productSizesRef = useRef<string[]>([])

  // Fetch fonts and colors from Supabase based on print method
  const fetchDesignerConfig = useCallback(async (method: string) => {
    if (!method) return
    const [{ data: fontData }, { data: colorData }] = await Promise.all([
      supabase
        .from('designer_fonts')
        .select('label, value, category')
        .eq('print_method_key', method)
        .eq('is_active', true)
        .order('sort_order'),
      supabase
        .from('designer_colors')
        .select('label, hex')
        .eq('print_method_key', method)
        .eq('is_active', true)
        .order('sort_order'),
    ])
    if (fontData && fontData.length > 0) {
      setDbFonts(fontData)
      setSelectedFont(fontData[0].value)
    }
    if (colorData && colorData.length > 0) {
      setDbColors(colorData)
      setTextColor(colorData.find((c: any) => c.label === 'Black')?.hex || colorData[0].hex)
    }
    setConfigMethod(method)
  }, [])

  useEffect(() => {
    if (printMethod) {
      fetchDesignerConfig(printMethod)
      // Fetch pricing for this print method
      import('../lib/supabase').then(({ supabase }) => {
        supabase
          .from('designer_pricing')
          .select('zone, price_add')
          .eq('print_method_key', printMethod)
          .eq('is_active', true)
          .then(({ data }) => {
            if (data) {
              const map: Record<string, number> = {}
              data.forEach((row: any) => { if (row.zone) map[row.zone] = parseFloat(row.price_add) })
              setZonePricing(map)
            }
          })
        // Art for this method? Count only (HEAD) — the Art tool hides when it is known to be zero.
        supabase
          .from('clipart_items')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true)
          .contains('supported_methods', [printMethod])
          .then(({ count, error }) => {
            if (!error && typeof count === 'number') setArtAvailableByMethod(prev => ({ ...prev, [printMethod]: count > 0 }))
          })
      })
    }
  }, [printMethod, fetchDesignerConfig])

  // Restore canvas when designId provided. Plain EDIT restore (refit=false, "Edit design" flow) loads
  // the saved design as-is onto its own product. A D2 PORT (refit=true, "Use on another product")
  // RE-FITS the artwork onto THIS product's print box first (proportional scale-to-fit + re-center),
  // then re-wraps text / re-curves curved text; the N&N stack regenerates itself on the new box.
  // BLOCKER-1 lockdown: reads flow through the server route (service role); uploaded_files + roster +
  // print_area snapshots ride along (the port needs the frozen source box).
  useEffect(() => {
    if (!designId) return
    // P3 — on a RELOAD of an in-progress PORT, the sessionStorage auto-draft holds the customer's
    // post-port edits (arrow-nudge / drag). Defer to the auto-draft restore effect instead of re-porting
    // from scratch (which discards them). Decided UP FRONT from the URL product id (GID-normalized to
    // match the snapshot's productId) — NOT from `product` state, which the setInterval closure below
    // captures STALE (deps are [designId, refit]; that stale read was why the first fix didn't fire). A
    // FIRST port load (not a reload) still re-ports normally.
    if (refit && typeof window !== 'undefined') {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      const isReloadNav = nav?.type === 'reload'
      let env = null
      try { env = parseEnvelope(sessionStorage.getItem(AUTODRAFT_KEY)) } catch { /* storage disabled */ }
      // On a RELOAD with a valid auto-draft, DEFER to the auto-draft restore effect (it holds the post-port
      // edits) — do NOT re-port, or BOTH run and their objects DUPLICATE on the canvas (one nudged copy from
      // the restore, one original copy from the re-port). NO product-match here: matching by GID was
      // unreliable (product.id vs the URL param GID-normalized didn't always agree — the failed match let
      // the re-port run alongside the restore = the duplicate). Instead this is the EXACT condition the
      // auto-draft effect restores on (isPortReload), so the two can never disagree, and the fresh-nav clear
      // below guarantees the only snapshot present on a reload is THIS port's own.
      if (isReloadNav && env) return
      // FRESH port nav ONLY (never a reload): drop any leftover same-tab auto-draft NOW, so a reload landing
      // inside the port's async window can't restore a stale earlier snapshot instead of this port. The port
      // re-establishes its own snapshot once it applies (markDirty in the finally). A reload never clears.
      if (!isReloadNav) clearAutodraft()
    }
    let attempts = 0
    const poll = setInterval(() => {
      attempts++
      const canvas = fabricCanvasRef.current
      // A port also needs THIS product's print box loaded — the target box for the re-fit.
      const targetReady = !refit || !!printAreaDataRef.current
      if (!canvas || !targetReady) { if (attempts > 40) clearInterval(poll); return }
      clearInterval(poll)
      // Backup deferral (authoritative): the auto-draft restore effect uses the LIVE product, so if it
      // already claimed this reload we must not re-port over it. It runs before this poll reaches
      // targetReady (product loads before the print box), so the flag is set by now.
      if (refit && autodraftWonRef.current) return
      fetch(`/api/design-orders/${designId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then(async (payload) => {
          const data = payload?.order as {
            canvas_json_front: string | null
            canvas_json_back: string | null
            selected_color?: string | null // the API returns the whole row; the saved garment color is applied on a same-product edit (D-30)
            print_area_front: unknown
            print_area_back: unknown
            zones: unknown
            uploaded_files: unknown
            roster: unknown
            quantities: unknown
            print_method: string | null
          } | undefined
          if (!data) return
          try {
            const { util } = await import('fabric')
            if (refit) {
              // D2 PORT — re-fit each side's JSON onto the target box (boxFromSnapshot = source, the
              // live product's box = target), then per-type follow-ups. Guard on across the transform
              // so the auto-draft writer never snapshots a mid-port state.
              isRestoringRef.current = true
              // Fonts first (on-demand loading, D-2): load every family the saved sides use before Fabric
              // enlivens/measures anything, so a restored text never keeps fallback metrics.
              {
                const zonesObj = ((data as any).zones && typeof (data as any).zones === 'object' ? (data as any).zones : {}) as Record<string, any>
                await ensureFontsFor([objectsOfJson(data.canvas_json_front), objectsOfJson(data.canvas_json_back), ...Object.values(zonesObj).map(z => objectsOfJson(z?.canvas_json))])
              }
              const refitJson = (cj: string | null, snap: unknown, pct: { xPct: number; yPct: number; widthPct: number; heightPct: number } | null | undefined): { objs: CanvasObj[]; scale: number } => {
                if (!cj) return { objs: [], scale: 1 }
                let parsed: { objects?: CanvasObj[] }
                try { parsed = JSON.parse(cj) } catch { return { objs: [], scale: 1 } }
                const objs = (parsed.objects ?? []) as CanvasObj[]
                if (!isSnapshot(snap) || !pct) return { objs, scale: 1 } // no reconstructable box → pass through
                const r = refitSide(objs, boxFromSnapshot(snap) as RefitBox, boxFromPct(pct) as RefitBox)
                return { objs: r.objects, scale: r.scale }
              }
              const front = refitJson(data.canvas_json_front, data.print_area_front, printAreaDataRef.current?.front)
              if (front.objs.length) {
                const fobjs = (await util.enlivenObjects(front.objs)) as any[]
                fobjs.forEach(o => canvas.add(o))
                await refitFollowups(fobjs, front.scale, getPrintAreaBounds())
                // N&N placeholders were passed through by refitSide (their geometry is regenerated,
                // never transformed). Re-lay the whole stack onto THIS product's print box now that
                // it's mounted — otherwise a ported jersey keeps its source-box position/size.
                applyStackLayout()
              }
              // Back re-fit is now FULLY EAGER + headless (P2/P3). refitSide already re-projected the
              // geometry; here we also run the DOM-coupled refinements against the back box derived from
              // printAreaDataRef % (no overlay needed — reWrapText takes an explicit box, bakeCurvedArc is
              // headless): plain-text re-wrap, curved re-bake, image constrain, then re-stack N&N. So a
              // ported design's back is correct in the preview / order / auto-draft even if the customer
              // never flips to Back — and nothing is deferred, so the auto-draft captures a complete design.
              const back = refitJson(data.canvas_json_back, data.print_area_back, printAreaDataRef.current?.back)
              const backPct = printAreaDataRef.current?.back
              const backLTRB = backPct ? (() => { const bx = boxFromPct(backPct); return { left: bx.left, top: bx.top, right: bx.left + bx.width, bottom: bx.top + bx.height } })() : null
              let backObjs = back.objs.length ? (await util.enlivenObjects(back.objs)) as any[] : []
              // Only run the follow-ups when the target actually HAS a back print area (backLTRB non-null).
              // Otherwise reWrapText(undefined) would fall back to the live overlay — which is the FRONT box
              // during a port — and mis-wrap orphan back text. refitSide already left them untransformed.
              if (backObjs.length && backLTRB) backObjs = await refitBackFollowups(backObjs, back.scale, backLTRB)
              backObjectsRef.current = backObjs
              const backPh = backObjs.filter((o: any) => o[NN_ROLE_PROP])
              if (backPh.length && backLTRB) layoutStackInto(backPh, backLTRB)
              backRefitPendingRef.current = null // fully re-fit eagerly — nothing deferred to a flip
              // Keep the SOURCE method on a port when the target offers it (an embroidered hat design moved
              // onto another hat stays embroidery); only fall back to the target's default when it can't
              // (pre-launch review D-16: the switch looked "stuck" after "Use on another product").
              {
                const targetMethods = loadedTemplateRef.current?.supported_print_methods as string[] | null | undefined
                if (data.print_method && Array.isArray(targetMethods) && targetMethods.includes(data.print_method)) {
                  userToggledMethodRef.current = true
                  setPrintMethod(data.print_method)
                }
              }
            } else {
              if (data.canvas_json_front) {
                const frontJson = JSON.parse(data.canvas_json_front)
                if (frontJson.objects?.length > 0) await canvas.loadFromJSON(frontJson)
              }
              if (data.canvas_json_back) {
                const backJson = JSON.parse(data.canvas_json_back)
                backObjectsRef.current = backJson.objects?.length ? (await util.enlivenObjects(backJson.objects)) as any[] : []
              }
              // Preserve the SAVED method through the Edit-design flow: the row's print_method is
              // authoritative (same product), so an EMBROIDERY design must not reopen in the product's
              // default (usually Print). Mark userToggled so the async product-load resolution can't
              // overwrite it back to the default. (Port/refit path intentionally adopts the target
              // product's default instead.)
              if (data.print_method) { userToggledMethodRef.current = true; setPrintMethod(data.print_method) }
            }
            // Print Zones Z3: rehydrate extra zones (sleeves/hat) from the saved row's zones map into their
            // slots. Edit (same product) loads them as-is; on a D2 port they pass through un-refit for now
            // (front/back are what the port re-fits today — sleeve re-fit is a future D2 enhancement).
            extraZoneObjectsRef.current = {}
            const dataZones = (data.zones && typeof data.zones === 'object') ? data.zones as Record<string, any> : null
            if (dataZones) {
              for (const zone of Object.keys(dataZones)) {
                if (zone === 'front' || zone === 'back') continue
                const zObjs = dataZones[zone]?.canvas_json?.objects
                setZoneObjs(zone, Array.isArray(zObjs) && zObjs.length ? (await util.enlivenObjects(zObjs)) as any[] : [])
              }
            }
            if (Array.isArray(data.uploaded_files)) {
              uploadedFilesRef.current = data.uploaded_files as typeof uploadedFilesRef.current
            }
            // Names & Numbers: placeholders ride back on the canvas JSON, but the ROSTER (the player
            // list) is separate state — restore it or a 15-name list is silently lost.
            if (Array.isArray(data.roster)) setRoster(data.roster as RosterEntry[])
            // The saved garment COLOR (same-product edit only — a port re-resolves color against the target).
            // Nothing applied it here before: the shirt showed the saved color's mockup via the image sync
            // while the swatch ring + "Color" label kept Shopify's first option, Columbia Blue (pre-launch
            // review D-30). The order page's Edit link now also carries ?color=, which the product-load
            // resolution honours (and picks the matching variant); this covers a bare design_id link.
            if (!refit && typeof data.selected_color === 'string' && data.selected_color) {
              setSelectedColor(data.selected_color)
              setShirtHex(COLOR_HEX_MAP[data.selected_color] || '#888')
            }
            // Size reconcile (D2 port/switch): the customer's picked quantities were for the SOURCE
            // garment. Carry the counts for sizes the TARGET also offers (exact name), drop the rest —
            // tee→triblend (both S–3XL) keeps the order; tee→onesie (adult→baby) resets to 0. Product-load
            // already zeroed quantities for the target's sizes; this overlays the surviving counts. N&N
            // orders derive quantities from the roster, so this is a no-op for them.
            if (refit && data.quantities && typeof data.quantities === 'object' && productSizesRef.current.length) {
              const carried = data.quantities as Record<string, number>
              setQuantities(productSizesRef.current.reduce(
                (acc: Record<string, number>, s: string) => ({ ...acc, [s]: Number(carried[s]) || 0 }), {}))
            }
            canvas.discardActiveObject()
            canvas.renderAll()
          } catch (e) { /* ignore restore errors */ }
          finally {
            if (refit) { isRestoringRef.current = false; markDirty() }
            // leave-page guard: a re-opened (or re-ported) design is reproducible from its URL — baseline it
            baselinePendingRef.current = true; setBaselineTick(t => t + 1)
          }
        })
    }, 300)
    return () => clearInterval(poll)
  }, [designId, refit])

  const fonts = [
    { label: 'Arial Black',     value: 'Arial Black, sans-serif' },
    { label: 'Impact',          value: 'Impact, sans-serif' },
    { label: 'Georgia',         value: 'Georgia, serif' },
    { label: 'Courier New',     value: 'Courier New, monospace' },
    { label: 'Trebuchet MS',    value: 'Trebuchet MS, sans-serif' },
    { label: 'Verdana',         value: 'Verdana, sans-serif' },
    { label: 'Times New Roman', value: 'Times New Roman, serif' },
    { label: 'Palatino',        value: 'Palatino, serif' },
    { label: 'Garamond',        value: 'Garamond, serif' },
    { label: 'Bookman',         value: 'Bookman, serif' },
    { label: 'Comic Sans MS',   value: 'Comic Sans MS, cursive' },
    { label: 'Candara',         value: 'Candara, sans-serif' },
    { label: 'Geneva',          value: 'Geneva, sans-serif' },
    { label: 'Optima',          value: 'Optima, sans-serif' },
  ]

  // Update selected text object whenever any text property changes
  useEffect(() => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    if (reflectingRef.current) return  // mirror-on-select, not a real knob change
    const active = canvas.getActiveObject()
    if (!active || (active.type !== 'i-text' && active.type !== 'textbox')) return
    // Locked jersey placeholder: apply ONLY font + color. Its size + position are canonical (set by
    // applyStackLayout) — never reWrap/resize/reposition it here. FONT is per-field; COLOR is UNIFIED
    // across the whole stack (Name/Number/Title share one ink — easier to print; Denise). So a color
    // pick lands on every placeholder, on this side or the other.
    if ((active as any)[NN_ROLE_PROP]) {
      (active as any).set({ fontFamily: selectedFont })
      ;[...(canvas.getObjects() as any[]), ...allZoneObjs()]
        .forEach((o: any) => { if (o && o[NN_ROLE_PROP]) o.set({ fill: textColor }) })
      canvas.renderAll()
      return
    }
    {
      const currentText = (active as any).text || ''
      const currentFontSize = (active as any).fontSize || fontSize
      // Normalize text - convert to lowercase first so uppercase toggle works correctly
      // Store original on the object if not already stored
      if (!(active as any)._originalText) {
        (active as any)._originalText = currentText.replace(/\n/g, ' ').trim()
      }
      const baseText = isUppercase
        ? (active as any)._originalText.toUpperCase()
        : (active as any)._originalText
      const { text: rewrapped, fontSize: newSize } = reWrapText(
        baseText, currentFontSize, selectedFont, isBold, isItalic, letterSpacing * 10, lineHeight, undefined, textDirection === 'vertical'
      )
      active.set({
        text: rewrapped,
        fontSize: newSize,
        fontFamily: selectedFont,
        fill: textColor,
        fontWeight: isBold ? 'bold' : 'normal',
        fontStyle: isItalic ? 'italic' : 'normal',
        textAlign: textAlign,
        charSpacing: letterSpacing * 10,
        lineHeight: lineHeight,
        angle: textDirection === 'vertical' ? 90 : 0,
      })
      canvas.renderAll()
      // Re-constrain after property update
      const canvasEl = canvasRef.current
      const overlay = document.querySelector('[data-print-area]') as HTMLElement
      if (overlay && canvasEl) {
        const canvasRect = canvasEl.getBoundingClientRect()
        const overlayRect = overlay.getBoundingClientRect()
        const scaleX = CANVAS_W / canvasRect.width
        const scaleY = CANVAS_H / canvasRect.height
        const bounds = {
          left:   (overlayRect.left   - canvasRect.left) * scaleX,
          top:    (overlayRect.top    - canvasRect.top)  * scaleY,
          right:  (overlayRect.right  - canvasRect.left) * scaleX,
          bottom: (overlayRect.bottom - canvasRect.top)  * scaleY,
        }
        constrainObject(active, bounds)
        canvas.renderAll()
      }
    }
  }, [selectedFont, textColor, isBold, isItalic, isUppercase, textAlign, letterSpacing, lineHeight, textDirection, textOutline, curveAmount])

  // After a font CHANGE on the selected text, re-measure once the new font has actually loaded — the
  // synchronous set above may have measured a fallback (see ensureFontLoaded). Corrects the box and
  // re-constrains. Guarded against mirror-on-select so merely picking a text never reflows it.
  useEffect(() => {
    const canvas = fabricCanvasRef.current
    const active = canvas?.getActiveObject() as any
    if (!canvas || !active || reflectingRef.current) return
    if (active.type !== 'i-text' && active.type !== 'textbox') return
    let cancelled = false
    ;(async () => {
      await ensureFontLoaded(selectedFont)
      if (cancelled || fabricCanvasRef.current !== canvas) return
      const { cache } = await import('fabric')
      cache.clearFontCache()
      if (!active.isEditing && typeof active.initDimensions === 'function') { active.initDimensions(); active.setCoords() }
      // Locked placeholder: never constrain/reposition it — re-assert the canonical stack instead
      // (its size + position are jersey-canonical, not the fit-to-box treatment).
      if (active[NN_ROLE_PROP]) { applyStackLayout() } else { const b = getPrintAreaBounds(); if (b) constrainObject(active, b) }
      canvas.requestRenderAll()
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFont])

  // Initial FOUT guard: the page's web fonts (Google display=swap + local @font-face) can still be
  // downloading when text is first created or a saved design is restored, so Fabric measures a
  // fallback and caches wrong widths. When the fonts finish, drop the stale widths and re-measure
  // everything (live canvas + both side refs) so every box matches its rendered glyphs. Re-runs as
  // objects change, since a newly-used local font can kick off a fresh load.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts?.ready) return
    let cancelled = false
    document.fonts.ready.then(async () => {
      if (cancelled) return
      const { cache } = await import('fabric')
      cache.clearFontCache()
      const canvas = fabricCanvasRef.current
      const fix = (objs: any[]) => objs.forEach(o => {
        if (!o || o.isEditing || typeof o.initDimensions !== 'function') return
        o.initDimensions(); o.setCoords?.()
      })
      if (canvas) fix(canvas.getObjects())
      fix(frontObjectsRef.current); fix(backObjectsRef.current)
      canvas?.requestRenderAll()
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fabricCanvas, canvasObjectCount])

  // Constrain all objects whenever fontSize changes (slider update)
  const fabricCanvasRef = useRef<any>(null)
  const lastActiveObjectRef = useRef<any>(null)
  // True only while a Layers row selects its object — tells the selection handlers to skip the
  // auto tab-switch so the customer stays on the Layers tab while reordering.
  const selectingFromLayersRef = useRef(false)
  const frontObjectsRef = useRef<any[]>([])
  const backObjectsRef = useRef<any[]>([])
  // Print Zones Z2 — zone-object accessor layer. Front/back keep their dedicated refs above (proven,
  // byte-identical behavior); any NEW zone (left_sleeve/right_sleeve/hat_back) stores its off-canvas
  // objects in this map. The accessors let generic code paths (view-switch, both-sides merges, export,
  // snapshot, pricing) treat every zone uniformly without desyncing front/back — reads delegate to the
  // SAME underlying refs, so mixing direct `frontObjectsRef.current` access and `zoneObjs('front')` is
  // always consistent. Reads are non-mutating (safe to call during render).
  const extraZoneObjectsRef = useRef<Record<string, any[]>>({})
  // Per-zone garment image + print-area box for the NEW zones (front/back still come from
  // getColorImages() / printAreaDataRef). Populated in Z2b from product_template_mockups +
  // product_template_print_areas; empty until then, so extra zones simply have no image/box yet.
  const extraZoneImageRef = useRef<Record<string, string>>({})
  const extraZonePrintAreaRef = useRef<Record<string, PrintAreaPct | null>>({})
  // The full print-area ROW + its id per extra zone — capture parity with printAreaFront/BackSnapRef/IdRef
  // (the order save stores print_area + print_area_id per zone; cut-files / D2 read them). Populated in
  // applyTemplateAreaForMethod alongside the % box.
  const extraZonePrintAreaSnapRef = useRef<Record<string, any>>({})
  const extraZonePrintAreaIdRef = useRef<Record<string, string | null>>({})
  // Arc zones (2026-12-02): the zones whose ACTIVE-METHOD print area carries an arc (a drawn `curve_path` or a
  // non-zero `curve_degrees`) — text there is baked onto the curve and size/rotation-locked. Set alongside the
  // snaps in applyTemplateAreaForMethod; ref for callbacks, state for render. Replaces the old rule that EVERY
  // hat_back zone was an arc (which forced a 45° frown + "Set by the hat arc" on a Print hat back with no arc
  // configured, and hid its print box). A zone with no arc is an ordinary rectangular print area.
  const arcZonesRef = useRef<Set<string>>(new Set())
  const [arcZones, setArcZones] = useState<Set<string>>(() => new Set())
  // Reference guides (chest guide): SECONDARY print areas of a side (beyond its primary design box — e.g. a
  // "Left Chest" front area) are shown as dashed labelled outlines. Placement/size references only — NOT
  // design zones, never priced. Keyed by side. Populated in applyTemplateAreaForMethod.
  const referenceGuidesRef = useRef<Record<string, { pct: PrintAreaPct; label: string }[]>>({})
  // Per-color per-zone mockup images from product_template_mockups (Z0), keyed by normalized color →
  // zone → url. Populated at template load; a color change copies the current color's extra-zone images
  // into extraZoneImageRef so switchView can show a sleeve/hat its own mockup.
  const zoneMockupMapRef = useRef<Record<string, Record<string, string>>>({})
  // Layered mockups: normalized color → zone → FOREGROUND overlay url (e.g. hoodie strings). Parallel to
  // zoneMockupMapRef; only populated for mockups that have an overlay. Empty = no overlays for this product.
  const zoneOverlayMapRef = useRef<Record<string, Record<string, string>>>({})
  const zoneObjs = (zone: string): any[] =>
    zone === 'front' ? frontObjectsRef.current
    : zone === 'back' ? backObjectsRef.current
    : (extraZoneObjectsRef.current[zone] ?? [])
  const setZoneObjs = (zone: string, objs: any[]) => {
    if (zone === 'front') frontObjectsRef.current = objs
    else if (zone === 'back') backObjectsRef.current = objs
    else extraZoneObjectsRef.current[zone] = objs
  }
  // Every OFF-canvas zone's objects (front + back + any extra zones). Replaces the hardcoded
  // `[...frontObjectsRef.current, ...backObjectsRef.current]` merges; identical when only front/back exist.
  const allZoneObjs = (): any[] => {
    const out = [...frontObjectsRef.current, ...backObjectsRef.current]
    for (const k of Object.keys(extraZoneObjectsRef.current)) out.push(...extraZoneObjectsRef.current[k])
    return out
  }
  // D2 port: the back side re-fits its GEOMETRY into backObjectsRef up front, but the DOM-coupled
  // follow-ups (text re-wrap, curved re-bake, N&N re-stack) need the back print-area overlay mounted,
  // which only happens on the first flip to Back. This holds the back re-fit scale until then; a flip
  // to Back consumes it (see the lazy back-refit effect). null = nothing pending.
  const backRefitPendingRef = useRef<number | null>(null)
  // One-shot latch for the N&N auto-open-on-back (below): once we've auto-flipped to Back for the Names
  // tool this session, never do it again, so a deliberate flip to Front is respected. Reset by Clear All.
  const autoShownBackForNamesRef = useRef(false)

  // Mobile: a REDUCED control set (Instagram/Canva-style) instead of Fabric's 8 tiny
  // handles. THREE controls sitting OUTSIDE the selection box corners so they never
  // cover the object: delete (top-left), rotate (top-right), scale (bottom-right);
  // dragging the object body still moves it. Handles are drawn in CANVAS coords and the
  // mobile stage CSS-scales the 680×850 canvas DOWN by stageScale, so both the size AND
  // the outward offset are computed INVERSELY (~23px on screen) — which is why the
  // controls are rebuilt on every stage/object change (offset can't be static). Rotate/
  // scale reuse Fabric's DEFAULT handlers (properly anchored) via
  // createObjectDefaultControls(); delete reuses the app's deleteSelected. controls/
  // cornerSize are UI chrome — NOT serialized (toObject) and NOT in the PNG/SVG export —
  // so saves and parity hashes are unaffected. Desktop keeps Fabric's default 8 handles.
  const deleteSelectedRef = useRef<() => void>(() => {})
  useEffect(() => {
    if (!isMobile) return
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    let cancelled = false
    let cleanupAdded = () => {}
    ;(async () => {
      const { Control, controlsUtils } = await import('fabric')
      if (cancelled) return
      const d = controlsUtils.createObjectDefaultControls()
      const s = stageScale || 1
      const cornerSize = Math.round(28 / s)       // ~28px visual on screen (bigger tap target, #20)
      const touchCornerSize = Math.round(40 / s)  // generous touch hit area
      const borderScaleFactor = Math.max(2, Math.round(2 / s))
      const off = cornerSize * 0.7                // push the disc OUTSIDE the box corner
      // Discs render via the shared selection-handle helpers (identical look on desktop):
      // white disc + RED delete, BLUE rotate, BLUE resize. sizeOf reads the object's
      // inverse-scaled cornerSize so the disc stays a constant ~28px through the stage scale.
      const sizeOf = (obj: any) => obj.cornerSize || 28
      const reuse = (base: any, x: number, y: number, ox: number, oy: number, draw: any, cursor: string) =>
        new Control({
          x, y, offsetX: ox, offsetY: oy, cursorStyle: cursor,
          actionHandler: base?.actionHandler,
          cursorStyleHandler: base?.cursorStyleHandler,
          actionName: base?.actionName,
          render: makeHandleRender(draw, sizeOf),
        })
      const controls = {
        del: new Control({
          x: -0.5, y: -0.5, offsetX: -off, offsetY: -off, cursorStyle: 'pointer',
          mouseUpHandler: (_e: any, transform: any) => {
            const tt = transform?.target
            if (tt?.canvas) tt.canvas.setActiveObject(tt)
            deleteSelectedRef.current()
            return true
          },
          render: makeHandleRender(drawDeleteIcon, sizeOf),
        }),
        rot: reuse(d.mtr, 0.5, -0.5, off, -off, drawRotateIcon, 'crosshair'),
        scale: reuse(d.br, 0.5, 0.5, off, off, drawResizeIcon, 'nwse-resize'),
      }
      const applyTo = (obj: any) => {
        if (obj._isCropRect) return // the crop frame owns its own edge-only handles — never disc/delete it
        // Locked jersey placeholder: DELETE disc only — no move/resize/rotate (locks enforce it too).
        obj.controls = obj[NN_ROLE_PROP] ? { del: controls.del } : controls
        obj.set({ cornerSize, touchCornerSize, transparentCorners: false, borderColor: '#111827', borderScaleFactor, lockScalingFlip: true })
        obj.setCoords?.()
      }
      canvas.getObjects().forEach(applyTo)
      canvas.requestRenderAll()
      // Also re-assert on every add (created / restored / re-added), since the pre-
      // existing applyControls now no-ops on mobile — otherwise a re-added object would
      // fall back to Fabric's default handles.
      const onAdded = (e: any) => { if (e?.target) { applyTo(e.target); canvas.requestRenderAll() } }
      canvas.on('object:added', onAdded)
      // Parity with desktop (#6 group case): a multi-select group corner-drag scales the
      // ActiveSelection wrapper, whose lockScalingFlip defaults false — assert it so a group
      // can't be mirrored on touch either.
      const onSelect = () => {
        const grp = canvas.getActiveObject()
        if (grp && grp.type === 'activeselection') grp.set({ lockScalingFlip: true })
      }
      canvas.on('selection:created', onSelect)
      canvas.on('selection:updated', onSelect)
      cleanupAdded = () => {
        canvas.off('object:added', onAdded)
        canvas.off('selection:created', onSelect)
        canvas.off('selection:updated', onSelect)
      }
    })()
    return () => { cancelled = true; cleanupAdded() }
  }, [isMobile, stageScale, canvasObjectCount])
  // `url` is the DISPLAY rendition (what's on the canvas). `originalUrl` is the
  // file the customer actually uploaded — set only when they differ, i.e. when we
  // converted (AI/PSD/EPS/PDF). The print shop needs the original, not the PNG.
  const uploadedFilesRef = useRef<
    { name: string; url: string; type: string; originalUrl?: string; originalFormat?: string; edited?: boolean }[]
  >([])
  // Product's first/featured image — the shirt fallback when a color resolves no
  // matching mockup (so we never show a blank canvas; the gap is flagged in the
  // template admin's Colors section instead).
  const firstImageUrlRef = useRef<string>('')
  // The canvas event handlers below are registered ONCE, so they must not read
  // panel state directly or they'd close over the first render's values forever.
  // These refs give them a live view of the two things the fit contract needs.
  const fontSizeRef = useRef(fontSize)
  const isUppercaseRef = useRef(isUppercase)
  useEffect(() => { fontSizeRef.current = fontSize }, [fontSize])
  useEffect(() => { isUppercaseRef.current = isUppercase }, [isUppercase])
  // Current side, mirrored to a ref: the low-res check reads it from canvas handlers that are
  // registered ONCE at mount (onReady), so the `shirtView` STATE would be frozen at 'front' there —
  // the ref stays live so the back side's own print-area inches are used (not the front's).
  const shirtViewRef = useRef(shirtView)
  useEffect(() => { shirtViewRef.current = shirtView }, [shirtView])

  // Pull-on-select guard. The panel is otherwise PUSH-only: the style/size/
  // dirty/curve effects below watch the knob states and WRITE them onto the
  // active object. When we select a text and mirror ITS properties back into
  // those knobs (reflectTextObject), we must NOT let that mirror fire the push
  // effects — they'd re-apply values (harmless) but also reset scaleX/scaleY to
  // 1 (visibly resizing a hand-scaled text) and mark the design dirty on mere
  // selection. reflectingRef makes the mirror inert; a last-declared effect
  // clears it after the guarded effects have flushed in the same commit.
  const reflectingRef = useRef(false)

  // Curve re-bake pacing (Bug #1: the slider used to rasterize+swap on every
  // input tick → the tool "shook"). curveRafRef coalesces bakes to one per
  // animation frame (live but not per-tick). curveTokenRef drops any bake
  // superseded by a newer one before its async image decode finishes (the
  // overlapping-async hazard). curveBakingRef flags the re-bake's re-selection
  // so the selection handlers keep the refs but skip the panel reflect/tab churn.
  const curveRafRef = useRef<number | null>(null)
  const curveTokenRef = useRef(0)
  const curveBakingRef = useRef(false)
  // Set to a curved-text object while it's being SCALE-dragged (object:scaling), consumed on
  // object:modified to re-bake it crisp. A bare scaleX≠1 test can't stand in for "was just resized":
  // bakeCurvedArc fit-clamps oversized arcs to scale<1 and that scale PERSISTS, so a plain move/rotate
  // of a clamped/restored curved text would otherwise spuriously re-bake. This flag fires only on a real
  // scale gesture (move→object:moving, rotate→object:rotating never set it).
  const curvedScaleGestureRef = useRef<any>(null)

  // Mirror a selected text object's real properties into the panel knobs, so the
  // panel reflects THAT object (fixes the logged color-swatch gap AND the latent
  // "touch one knob → the text snaps to the panel's defaults" clobber — once the
  // knobs hold the object's own values, the push effects re-apply identical
  // ones). Handles both a live IText and a curved-text baked image, which reads
  // its stamped bake params instead (the _isCurvedText branch below).
  // The mirror guard is armed ONLY when something will actually change. When every mirrored value already
  // equals the knob (selecting a text you just created), React bails out of the identical setStates, no commit
  // happens, the deps-less clearing effect never runs — and the guard stayed stuck, so the NEXT real knob click
  // (B / I / AA) was swallowed as "a mirror" and the canvas lagged one toggle behind (pre-launch review D-15).
  const reflectTextObject = (obj: any) => {
    // Curved text is a baked image — its type/props aren't live, so read the
    // params we stamped at curve time. Only the props the curve effect uses are
    // mirrored (spacing/align/direction/case don't apply to a single arc); this
    // keeps the curve slider + font/size/color truthful, so adjusting the curve
    // re-bakes from the text's OWN values.
    if (obj._isCurvedText) {
      const n = {
        font: obj._curveFontFamily || selectedFont, size: Math.round(obj._curveFontSize || fontSize),
        color: typeof obj._curveFill === 'string' ? obj._curveFill : textColor, bold: !!obj._curveBold, italic: !!obj._curveItalic,
        spacing: Math.round((obj._curveCharSpacing || 0) / 10), upper: !!obj._curveUppercase, curve: obj._curveAmount ?? 0,
        // Bind the box to the curved text's words so they can be re-typed in place (judge readability
        // while curved) — the arc re-bakes on edit, same as adjusting its curve/spacing.
        words: String(obj._originalText ?? '').replace(/\n/g, ' '),
      }
      reflectingRef.current = n.font !== selectedFont || n.size !== fontSize || n.color !== textColor || n.bold !== isBold
        || n.italic !== isItalic || n.spacing !== letterSpacing || n.upper !== isUppercase || n.curve !== curveAmount || n.words !== textInput
      setSelectedFont(n.font)
      setFontSize(n.size)
      setTextColor(n.color)
      setIsBold(n.bold)
      setIsItalic(n.italic)
      setLetterSpacing(n.spacing)
      setIsUppercase(n.upper) // reflect the AA state so a toggle re-bakes from the right base
      setCurveAmount(n.curve)
      setTextInput(n.words); setSelectedTextPreview(n.words.trim())
      return
    }
    const fill = typeof obj.fill === 'string' ? obj.fill : textColor
    const orig = (obj._originalText ?? '') as string
    const flat = (obj.text || '').replace(/\n/g, ' ')
    // Uppercase isn't a stored flag: it's ON iff the displayed text is the
    // original upper-cased AND the original actually had lowercase to fold
    // (an already-all-caps source reads as OFF, harmlessly — re-upper is a no-op).
    // Flatten newlines on BOTH sides so multi-line text detects correctly (obj.text's wrap
    // newlines are spaces while orig's are real \n — comparing them directly never matched).
    const flatOrig = orig.replace(/\n/g, ' ')
    const uppercase = !!orig && flatOrig !== flatOrig.toUpperCase() && flat === flatOrig.toUpperCase()
    const n = {
      font: obj.fontFamily || selectedFont, size: Math.round(obj.fontSize || fontSize), color: fill,
      spacing: Math.round((obj.charSpacing || 0) / 10), line: typeof obj.lineHeight === 'number' ? obj.lineHeight : 1.16,
      bold: obj.fontWeight === 'bold' || obj.fontWeight === 700, italic: obj.fontStyle === 'italic', upper: uppercase,
      align: (obj.textAlign === 'left' || obj.textAlign === 'right' || obj.textAlign === 'justify' ? obj.textAlign : 'center') as typeof textAlign,
      direction: (obj.angle === 90 ? 'vertical' : 'horizontal') as typeof textDirection,
    }
    reflectingRef.current = n.font !== selectedFont || n.size !== fontSize || n.color !== textColor || n.spacing !== letterSpacing
      || n.line !== lineHeight || n.bold !== isBold || n.italic !== isItalic || n.upper !== isUppercase || n.align !== textAlign
      || n.direction !== textDirection || curveAmount !== 0
    setSelectedFont(n.font)
    setFontSize(n.size)
    setTextColor(n.color)
    setLetterSpacing(n.spacing)
    setLineHeight(n.line)
    setIsBold(n.bold)
    setIsItalic(n.italic)
    setIsUppercase(n.upper)
    setTextAlign(n.align)
    setTextDirection(n.direction)
    setCurveAmount(0)
  }

  // Which rail section an object belongs to. Selecting an object sets activeTab
  // to this, so the rail highlight AND the panel both follow what you're editing
  // (they read the same activeTab — they can't disagree).
  //
  // Text objects AND curved-text baked images (`_isCurvedText`) both map to 'text'
  // so a curved text keeps the Text panel + curve slider (Issue-1 fix — no more
  // jump to Upload). Otherwise the discriminator is `_isSvg`, NOT `_uploadSrc`:
  // clipart stamps `_isSvg` (true for SVG, false for raster) at creation, BEFORE
  // setActiveObject fires the selection event, so it's reliably present; `_uploadSrc`
  // is stamped AFTER the upload is placed+selected, so it's undefined at selection
  // time (a fresh upload would misroute). So clipart→Art; any other image→Upload.
  const sectionForObject = (obj: any): 'text' | 'upload' | 'clipart' | 'names' => {
    // Placeholders stay in the Names & Numbers panel (styled there), never the generic text-edit flow.
    if (obj?.[NN_ROLE_PROP]) return 'names' // any placeholder (name/number/title)
    if (obj?.type === 'i-text' || obj?.type === 'textbox') return 'text'
    if (obj?._isCurvedText) return 'text'
    if (typeof obj?._isSvg === 'boolean') return 'clipart'
    return 'upload'
  }

  // Has the canvas changed since the last successful save? Drives the Save
  // button's "Saved ✓" vs "Save changes" state.
  //
  // Marked from USER-INTENT actions plus object:modified (which only fires on a
  // real drag/scale/rotate). Deliberately NOT object:added/removed — those also
  // fire during programmatic rebuilds (switching sides clears and re-adds the
  // canvas; restore repopulates it), which would claim "unsaved changes" when
  // the customer changed nothing.
  const [isDirty, setIsDirty] = useState(false)
  // Auto-draft: a debounced sessionStorage snapshot so an accidental refresh / pull-to-refresh
  // doesn't lose UNSAVED work. markDirty (fired on every design change) schedules a write; the
  // writer itself is kept current via a ref (see the effect after snapshotDesignState).
  const autodraftTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autodraftWriteRef = useRef<() => void>(() => {})
  const isRestoringRef = useRef(false) // true while applyDesignState runs — suppresses the writer so a mid-restore (transiently empty) canvas can't wipe the snapshot
  const scheduleAutodraft = useCallback(() => {
    if (typeof window === 'undefined') return
    if (autodraftTimer.current) clearTimeout(autodraftTimer.current)
    autodraftTimer.current = setTimeout(() => autodraftWriteRef.current(), 1000)
  }, [])
  const clearAutodraft = useCallback(() => {
    try { if (typeof window !== 'undefined') sessionStorage.removeItem(AUTODRAFT_KEY) } catch { /* storage disabled */ }
  }, [])
  const markDirty = () => { setIsDirty(true); scheduleAutodraft() }

  // Every style control is a design change. Guarded so this effect's own mount
  // run doesn't declare a fresh, untouched canvas dirty.
  const styleDirtyMounted = useRef(false)
  useEffect(() => {
    if (!styleDirtyMounted.current) { styleDirtyMounted.current = true; return }
    if (reflectingRef.current) return  // selecting a text isn't a design change
    markDirty()
  }, [selectedFont, textColor, isBold, isItalic, isUppercase, textAlign,
      letterSpacing, lineHeight, textDirection, textOutline, curveAmount, fontSize])
  // The "Your Text" box is the typing surface: the button focuses it, and the
  // first keystroke with nothing selected spawns the text on the shirt.
  const textInputRef = useRef<HTMLTextAreaElement>(null)
  const spawningRef = useRef(false)
  const pendingTextRef = useRef('')
  // "My Uploads" library — the caller's previously-uploaded images (server
  // returns them scoped to the Shopify customer, or the anonymous session
  // cookie). Files live in Cloudinary; these rows just index them.
  const [libraryUploads, setLibraryUploads] = useState<UploadItem[]>([])
  const [libraryLoading, setLibraryLoading] = useState(true)
  // Drives the save feedback only: logged-out customers get the restore link
  // surfaced (their only handle), logged-in ones just get "Saved ✓" since it's
  // in their account. The server derives the real owner — this is never trusted.
  const { loggedIn, isLoading: sessionLoading } = useCustomerSession()

  // One-time Log in glow when the first object lands for a guest (Denise, 2026-12-04; rule in
  // app/lib/loginNudge.ts). The blank-garment greeting's guest tip disappears at that same moment, so the
  // button it points at takes over for ~3 s. Once per tab session (sessionStorage), so a reload / auto-draft
  // restore / second design never re-pulses. The timer is NOT cleared on re-run: if it were, a second object
  // arriving mid-glow would leave the class on forever and a remounted button would glow again.
  const [loginPulse, setLoginPulse] = useState(false)
  const loginPulsedRef = useRef(false)
  useEffect(() => {
    if (loginPulsedRef.current) return
    const storage = typeof window !== 'undefined' ? window.sessionStorage : null
    if (!shouldPulseLogin({ objectCount: canvasObjectCount, loggedIn, sessionKnown: !sessionLoading, alreadyPulsed: hasLoginPulsed(storage) })) return
    loginPulsedRef.current = true
    markLoginPulsed(storage)
    setLoginPulse(true)
    window.setTimeout(() => setLoginPulse(false), LOGIN_PULSE_MS)
  }, [canvasObjectCount, loggedIn, sessionLoading])
  // "My Designs" library — saved designs, server-scoped to the Shopify customer
  // or the anonymous session cookie (same owner model as My Uploads).
  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>([])
  const [designsLoading, setDesignsLoading] = useState(true)
  const [designsOpen, setDesignsOpen] = useState(false)
  // D2 Design Portability: the saved design the customer chose "Use on another product" for.
  // Opening the picker while it's set; on pick we navigate to the designer for the target product
  // with the same design_id + refit=1 (the design_orders row carries the frozen source print box).
  const [portDesign, setPortDesign] = useState<SavedDesign | null>(null)
  // D2.5 switch-garment: the Products rail opens the picker; on pick we snapshot the CURRENT draft and
  // re-open it on the chosen product via the same design_id+refit path (switch = quick re-open).
  const [switchOpen, setSwitchOpen] = useState(false)
  // Grab 'n Go deep link: the on-load garment picker ("Put it on something"). Initial state comes from the
  // prop because the designer page only mounts this component after the link is resolved.
  const [chooseOpen, setChooseOpen] = useState<boolean>(!!openPickerOnLoad)
  const deepLinkPlacedRef = useRef(false)
  // Placement guides (the dashed "Chest" reference box etc.) — hidden by default, shown while the customer
  // is dragging / resizing / rotating something (Denise, 2026-10-23: the always-on box + label sat on top of
  // the artwork), or always when the "Show guides" toggle is on (remembered per browser).
  const GUIDES_KEY = 'designer.showGuides'
  const [showGuides, setShowGuides] = useState<boolean>(() => { try { return typeof window !== 'undefined' && window.localStorage.getItem(GUIDES_KEY) === '1' } catch { return false } })
  const toggleGuides = () => setShowGuides(v => { try { window.localStorage.setItem(GUIDES_KEY, v ? '0' : '1') } catch { /* ignore */ } return !v })
  const [interacting, setInteracting] = useState(false)
  // Is the caret in the text box? (The desktop panel and the mobile band mount the same ref.) With a selected
  // text, this drives the arc guide: shown while the customer works with text, gone when nothing is selected.
  const [textBoxFocused, setTextBoxFocused] = useState(false)
  // Bumped after a keyboard / Align move of a type-on-path text so the guide re-renders at its new nudge.
  const [, setArcGuideTick] = useState(0)
  useEffect(() => {
    const sync = () => setTextBoxFocused(!!textInputRef.current && document.activeElement === textInputRef.current)
    const onOut = () => { setTimeout(sync, 0) } // activeElement is <body> during focusout; read it after the move
    document.addEventListener('focusin', sync)
    document.addEventListener('focusout', onOut)
    return () => { document.removeEventListener('focusin', sync); document.removeEventListener('focusout', onOut) }
  }, [])
  const interactingRef = useRef(false)
  // The nudge the arc guide was last RENDERED with — object:moving shifts the guide by (live − rendered) imperatively.
  const arcGuideRenderedNudgeRef = useRef<Pt>({ x: 0, y: 0 })
  // After every render the guide path already includes the current nudge: drop any mid-drag imperative shift.
  useLayoutEffect(() => { document.querySelector('[data-arc-shift]')?.removeAttribute('transform') })
  const beginInteract = () => { if (!interactingRef.current) { interactingRef.current = true; setInteracting(true) } }
  const endInteract = () => { if (interactingRef.current) { interactingRef.current = false; setInteracting(false) } }
  // The design currently being edited (set on restore, and after a save) so
  // re-saving updates it in place instead of forking a copy.
  const currentDesignIdRef = useRef<string | null>(null)
  // Which template / print areas the current session resolved — stamped onto
  // the design_orders row at save time (Day 3 backend-completeness). The *Snap
  // refs hold the full area rows so print geometry survives later admin edits.
  const templateIdRef = useRef<string | null>(null)
  const printAreaFrontIdRef = useRef<string | null>(null)
  const printAreaBackIdRef = useRef<string | null>(null)
  const printAreaFrontSnapRef = useRef<any>(null)
  const printAreaBackSnapRef = useRef<any>(null)
  // 1b: replaces the window._printAreaData bridge — front/back print-area %s,
  // written at product load, read by the Front/Back toggle. In-component ref.
  const printAreaDataRef = useRef<{ front: PrintAreaPct | null; back: PrintAreaPct | null } | null>(null)

  // Compute + apply THIS product's print area for a given print METHOD. A hat can carry a different
  // print area per method (embroidery vs screen-print), so a method toggle must re-pick. Reads the
  // cached template + mockup natural size (no refetch). Logic lifted VERBATIM from the product-load
  // block, so single-method products are unaffected; the method-reactive effect below re-invokes it.
  // Returns true if an area was applied (false → no area for that method; caller keeps the fallback).
  const applyTemplateAreaForMethod = useCallback((m: string): boolean => {
    const tpl = loadedTemplateRef.current
    const natural = mockupNaturalRef.current
    if (!tpl || !natural) return false
    const areas = (tpl.product_template_print_areas || []) as any[]
    const forMethod = areas.filter(a => a.print_method === m)
    const pickSide = (side: string) =>
      forMethod.filter(a => a.side === side).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))[0] || null
    // Convert px→% against the mockup the box was DRAWN on (mockup_natural_w/h, recorded by the admin
    // editor) when present — so a box drawn on a back/flat mockup of different dimensions lands exactly
    // where drawn. Falls back to the first-loaded product image's natural size for legacy rows (null).
    const toPct = (a: any) => a
      ? toPctContain(a, a.mockup_natural_w || natural.w, a.mockup_natural_h || natural.h, 680, 850)
      : null
    const frontArea = pickSide('front')
    const backArea = pickSide('back')
    const pa = { front: toPct(frontArea), back: toPct(backArea) }

    // Print Zones Z2b: resolve the NEW zones too (sleeves, hat_back) — the PRIMARY (lowest sort_order)
    // area of each non-front/back side — into the extra-zone map. Front/back keep pa + their named refs.
    // A SECONDARY front area (e.g. "Chest", a higher sort_order front row) is deliberately NOT a zone —
    // it's a reference guide; pickSide already keeps the lowest-sort_order front as the front design box.
    const extraSides = Array.from(new Set(forMethod.map(a => a.side))).filter(s => s !== 'front' && s !== 'back')
    const extraPct: Record<string, PrintAreaPct | null> = {}
    const extraSnap: Record<string, any> = {}
    const extraId: Record<string, string | null> = {}
    for (const side of extraSides) {
      const area = pickSide(side)
      extraPct[side] = toPct(area)
      extraSnap[side] = area ?? null
      extraId[side] = area?.id ?? null
    }
    extraZonePrintAreaRef.current = extraPct
    extraZonePrintAreaSnapRef.current = extraSnap
    extraZonePrintAreaIdRef.current = extraId
    // Arc zones for THIS method: any zone whose primary area carries an arc (admin exposes the arc fields on the
    // hat back today; the check is generic so a future curved zone needs no designer change).
    const arcs = new Set<string>()
    for (const side of Array.from(new Set(forMethod.map(a => a.side)))) { if (areaHasArc(pickSide(side))) arcs.add(side) }
    arcZonesRef.current = arcs
    setArcZones(prev => (prev.size === arcs.size && Array.from(arcs).every(z => prev.has(z))) ? prev : arcs)

    // Reference guides: every SECONDARY area of a side (beyond its primary design box) → a dashed labelled
    // outline. Primarily the front "chest" guide; generic so any side can carry one. Reference-only.
    const refGuides: Record<string, { pct: PrintAreaPct; label: string }[]> = {}
    for (const side of Array.from(new Set(forMethod.map(a => a.side)))) {
      const sideAreas = forMethod.filter(a => a.side === side).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      const guides = sideAreas.slice(1) // skip the primary (design box); the rest are references
        .map(a => ({ pct: toPct(a), label: String(a.name || '') }))
        .filter((g): g is { pct: PrintAreaPct; label: string } => !!g.pct)
      if (guides.length) refGuides[side] = guides
    }
    referenceGuidesRef.current = refGuides

    if (pa.front || pa.back || extraSides.some(s => extraPct[s])) {
      printAreaDataRef.current = pa
      // Zone-aware: apply the box for whichever zone is showing. Matters when this runs LATE (template
      // load resolves after a restore that already landed off-front) — ref read, so no extra effect re-runs.
      const cur = shirtViewRef.current
      setPrintArea(
        cur === 'back' ? (pa.back || pa.front)
        : cur !== 'front' ? (extraPct[cur] || pa.front || pa.back)
        : (pa.front || pa.back),
      )
      templateIdRef.current = tpl.id
      printAreaFrontIdRef.current = frontArea?.id ?? null
      printAreaBackIdRef.current = backArea?.id ?? null
      printAreaFrontSnapRef.current = frontArea ?? null
      printAreaBackSnapRef.current = backArea ?? null
      return true
    }
    return false
  }, [])

  // Zones the customer may design IN A GIVEN METHOD. A templated product offers only the sides that have a
  // print area for that method (so Embroidery, drawn front-only, drops Back and any print-only sleeve); a
  // non-templated product keeps the legacy front/back-from-photos behavior. Reads cached refs, so it is
  // safe to call from the method-reactive effect with no extra deps.
  const computeZones = useCallback((method: string): string[] => {
    const tpl = loadedTemplateRef.current
    const allAreas = (tpl?.product_template_print_areas || []) as any[]
    const methodSides = allAreas.filter((a: any) => a.print_method === method).map((a: any) => a.side)
    return deriveProductZones({ areaSides: methodSides, hasBackImages: hasBackImagesRef.current, isTemplated: allAreas.length > 0 })
  }, [])

  // Re-pick the print area AND the offered zones for the CURRENT method — fires both when the customer
  // toggles the method AND when the template finishes loading (templateReadyTick). The latter matters when
  // the resolved method equals the initial one (setPrintMethod is then a no-op). This is the SINGLE place
  // the templated print area is applied AND the zone list is re-derived, so both always match the live
  // printMethod even if a toggle raced the load. No-op before a method resolves.
  useEffect(() => {
    if (!printMethod) return
    applyTemplateAreaForMethod(printMethod)
    setZones(computeZones(printMethod))
  }, [printMethod, templateReadyTick, applyTemplateAreaForMethod, computeZones])

  // Print Zones Z2b: keep the extra zones' garment image (sleeves / hat) in sync with the selected color,
  // from the per-color per-zone mockup map. Ref write only (switchView reads it imperatively) — no
  // re-render, no setState-in-effect. Front/back are unaffected (they use getColorImages / Shopify).
  useEffect(() => {
    extraZoneImageRef.current = { ...(zoneMockupMapRef.current[normalizeColorKey(selectedColor)] || {}) }
  }, [selectedColor, templateReadyTick])

  // If this product doesn't offer Names & Numbers, never sit on the (now-hidden) Names tab.
  useEffect(() => {
    if (!namesNumbersEnabled && activeTab === 'names') setActiveTab('text')
  }, [namesNumbersEnabled, activeTab])

  // Rail / band tools to hide for THIS method + zone (pure rule in app/lib/toolVisibility.ts): Upload + Names in
  // embroidery, Art when no library art supports the method (embroidery today — the tool appears by itself once
  // art is tagged for it), Names on a hat back and on templates with N&N off. Undefined = show everything.
  const artAvailable = printMethod ? artAvailableByMethod[printMethod] : undefined
  const railHiddenKeysList = hiddenToolKeys({ printMethod, zone: shirtView, artAvailable, namesNumbersEnabled })
  const railHiddenKeys = railHiddenKeysList.length ? railHiddenKeysList : undefined
  const railHiddenKeysKey = railHiddenKeysList.join(',')
  // If the active tool tab just became hidden (method toggle, zone switch, art count resolved), drop to Text so
  // the customer never sits on a panel the rail no longer shows.
  useEffect(() => {
    if (railHiddenKeysKey.split(',').includes(activeTab)) setActiveTab('text')
  }, [railHiddenKeysKey, activeTab])

  // Warn+convert follow-through: after a confirmed switch to embroidery, restyle existing text to the
  // now-loaded embroidery font + thread color. The embroidery fonts/colors load ASYNC after setPrintMethod,
  // so this MUST wait until configMethod === 'embroidery' (both palettes are non-empty, so length can't
  // tell them apart — gating on length restyled text to the stale PRINT font, then locked itself out).
  // Skips N&N placeholders (their own font system) and curved-text bakes (not i-text).
  useEffect(() => {
    if (printMethod !== 'embroidery' || !pendingEmbConvertRef.current) return
    if (configMethod !== 'embroidery' || !dbFonts.length) return // embroidery palette not loaded yet
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const font = dbFonts[0]?.value
    const thread = dbColors.find((c: any) => c.label === 'Black')?.hex || dbColors[0]?.hex
    const restyle = (o: any) => {
      if (!o || o[NN_ROLE_PROP] || (o.type !== 'i-text' && o.type !== 'textbox')) return
      if (font) o.set({ fontFamily: font })
      if (thread) o.set({ fill: thread })
      // The embroidery font has different metrics than the print font, so text sized to fill the box
      // now overflows it. Recompute dimensions with the new font, THEN re-fit + re-constrain to the
      // print area (same path every text mutation uses) — otherwise the converted text lands outside.
      o.initDimensions?.()
      fitAndConstrain(o)
    }
    const applyConversion = async () => {
      ;[...canvas.getObjects(), ...allZoneObjs()].forEach(restyle)
      // Curved-text bakes can't reflow (font lives in the pixels) — RE-BAKE any whose font isn't an
      // embroidery font to the embroidery default, so a hat's arc text converts too (not just plain text).
      await recurveCurvedToValidFont(new Set(dbFonts.map((f: any) => f.value)), font)
      canvas.renderAll()
      pendingEmbConvertRef.current = false
      markDirty()
    }
    // Measure ONLY after the embroidery font has actually loaded. reWrapText sizes text via
    // canvas measureText; if the font isn't loaded yet it measures a FALLBACK font (smaller metrics),
    // then the real font renders larger and the text spills outside the box (the "less drastic but still
    // outside" case). document.fonts.load resolves immediately if there's nothing to fetch.
    const fonts = (document as unknown as { fonts?: { load?: (f: string) => Promise<unknown> } }).fonts
    if (font && fonts?.load) fonts.load(`32px "${font}"`).then(applyConversion).catch(applyConversion)
    else applyConversion()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printMethod, configMethod, dbFonts, dbColors])

  // Reverse reconciliation (embroidery → print): the forward switch sets text to an embroidery font;
  // switching BACK leaves that font in place, and embroidery-only fonts (e.g. Calistoga/Arial) are
  // exactly the ones the cut outliner can't outline — a silent cut-file failure at fulfillment. So once
  // the print font list has loaded, reset any text whose font is NOT in that list to the print default,
  // then re-fit (the emb font's metrics differ, same overflow trap as the forward path). A font valid in
  // BOTH methods is left untouched — we only repair the invalid ones, never override a real choice.
  // Curved-text bakes (E2) are handled too: they can't reflow, so an invalid baked font is RE-BAKED with
  // the print default (recurveInvalidFonts below), so preview and cut agree.
  useEffect(() => {
    if (printMethod === 'embroidery' || !pendingPrintReconcileRef.current) return
    if (configMethod !== printMethod || !dbFonts.length) return // print palette not loaded yet
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const valid = new Set(dbFonts.map((f: any) => f.value))
    const fallback = dbFonts[0]?.value
    if (!fallback) return
    const reconcile = (o: any) => {
      if (!o || o[NN_ROLE_PROP] || (o.type !== 'i-text' && o.type !== 'textbox')) return
      if (valid.has(o.fontFamily)) return // already a valid print font — keep the customer's choice
      o.set({ fontFamily: fallback })
      o.initDimensions?.()
      fitAndConstrain(o)
    }
    // E2 — a curved-text bake carries its font in the PIXELS (a raster), so it can't be reflowed like
    // plain text; the baked embroidery-only font IS the one the cut outliner would fail on. So RE-BAKE any
    // curved text whose baked font isn't a valid print font, with the print default — preview AND cut then
    // agree. The bake is headless (bakeCurvedArc); the current side uses the live overlay box, the other
    // side its printAreaDataRef % box. Only the non-current side's REF is authoritative (the canvas owns
    // the current side), so we re-bake canvas + that one ref — never the current side's stale ref.
    const needsRecurve = (o: any) => o?._isCurvedText && o._curveFontFamily && !valid.has(String(o._curveFontFamily))
    const recurveWithFont = (o: any, bounds: { left: number; top: number; right: number; bottom: number } | null) =>
      bakeCurvedArc(
        String(o._originalText || ''),
        { curveAmount: Number(o._curveAmount) || 0, fontSize: Number(o._curveFontSize) || 36, fontFamily: fallback, fill: String(o._curveFill || '#000000'), bold: !!o._curveBold, italic: !!o._curveItalic, charSpacing: Number(o._curveCharSpacing) || 0, path: o._curvePath, nudge: nudgeOf(o), uppercase: !!o._curveUppercase },
        o.left, o.top, bounds, Number(o.angle) || 0,
      )
    const recurveInvalidFonts = async () => {
      const view0 = shirtViewRef.current
      const curLTRB = getPrintAreaBounds()
      const otherIsBack = view0 !== 'back' // viewing front → the OTHER side is back
      const otherRef = otherIsBack ? backObjectsRef : frontObjectsRef
      const otherPct = otherIsBack ? printAreaDataRef.current?.back : printAreaDataRef.current?.front
      const otherLTRB = otherPct ? (() => { const bx = boxFromPct(otherPct); return { left: bx.left, top: bx.top, right: bx.left + bx.width, bottom: bx.top + bx.height } })() : null
      for (const o of [...canvas.getObjects()]) {
        if (!needsRecurve(o)) continue
        const rebaked = await recurveWithFont(o, curLTRB)
        // A Front/Back flip during the async bake would have swapped sides — never land the re-bake on the
        // wrong canvas. If the object is gone or the view changed, skip it (it re-bakes on the next switch).
        if (shirtViewRef.current !== view0 || !canvas.contains(o)) continue
        canvas.remove(o); canvas.add(rebaked)
      }
      if (shirtViewRef.current !== view0) return // sides swapped mid-bake — don't mutate the (now-swapped) refs
      const arr = otherRef.current
      for (let i = 0; i < arr.length; i++) {
        if (!needsRecurve(arr[i])) continue
        const rebaked = await recurveWithFont(arr[i], otherLTRB)
        if (shirtViewRef.current !== view0) return
        arr[i] = rebaked
      }
    }
    const apply = async () => {
      // isRestoringRef suppresses the auto-draft writer so it can't snapshot a mid-re-bake canvas; the
      // view-change checks inside recurveInvalidFonts close the cross-side half (a flip during a bake).
      isRestoringRef.current = true
      try {
        ;[...canvas.getObjects(), ...allZoneObjs()].forEach(reconcile)
        await recurveInvalidFonts()
        canvas.renderAll()
        pendingPrintReconcileRef.current = false
      } finally {
        isRestoringRef.current = false
        markDirty()
      }
    }
    const fonts = (document as unknown as { fonts?: { load?: (f: string) => Promise<unknown> } }).fonts
    if (fonts?.load) fonts.load(`32px "${fallback}"`).then(apply).catch(apply)
    else void apply()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printMethod, configMethod, dbFonts])

  // Embroidery-look preview (BETA item 10, v1): in embroidery mode, give text + vector art the satin-thread
  // texture + a raised shadow — the fill stays the solid ink color, so cut/save are untouched (see
  // embroideryLook.ts). Runs across BOTH sides' objects so a flip keeps it, and re-applies on method/color
  // change (deps), config load, and object add/remove (canvasObjectCount). N&N placeholders keep their own
  // styling in v1.
  const refreshEmbroideryLook = useCallback(async () => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const emb = printMethod === 'embroidery'
    const { Shadow } = await import('fabric')
    // Text, vector + raster clip art, and baked curved text all get the look; uploads (print-only) and
    // N&N placeholders (kept plain) do not. Any non-upload image in embroidery mode is clip art or a
    // curved-text bake (uploads are hidden in embroidery), so include images broadly minus _uploadSrc.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const isArt = (o: any) =>
      o && !o.excludeFromExport && !o[NN_ROLE_PROP] && !o._uploadSrc &&
      (o.type === 'i-text' || o.type === 'textbox' || o.type === 'group' || o.type === 'path' || o.type === 'image')
    // Embroidery look = one THREAD of a chosen color, so it applies ONLY where a single thread color
    // exists: TEXT (its fill), a recolored single-color CLIP ART (its _currentColor), and baked CURVED
    // text (_curveFill — its image `fill` is a default that would wrongly win). Multicolor raster clip art
    // / pre-made designs have no single thread color (and often already read as stitched), so they render
    // PLAIN — no black-stitch overlay. (Denise 2026-08-10; clip-art side still exploratory.)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const singleThread = (o: any): string | null => {
      if (o._isCurvedText) return typeof o._curveFill === 'string' && o._curveFill ? o._curveFill : null
      if (o.type === 'i-text' || o.type === 'textbox') return typeof o.fill === 'string' && o.fill ? o.fill : textColor
      if (typeof o._currentColor === 'string' && o._currentColor) return o._currentColor // recolored SVG clip art
      return null // raster / un-recolored multicolor art → no single thread color
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const seen = new Set<any>()
    for (const o of [...canvas.getObjects(), ...allZoneObjs()]) {
      if (!o || seen.has(o)) continue
      seen.add(o)
      if (!isArt(o)) continue
      const ink = emb ? singleThread(o) : null
      if (ink) {
        applyEmbroideryLook(o, ink, false) // always colored satin now — the neutral multicolor path is retired
        if (!o._embShadow) { o.set('shadow', new Shadow({ color: 'rgba(0,0,0,0.45)', blur: 3, offsetX: 0, offsetY: 2 })); o._embShadow = true }
      } else {
        removeEmbroideryLook(o) // print mode, OR embroidery on multicolor art → leave it plain
        if (o._embShadow) { o.set('shadow', null); o._embShadow = false }
      }
    }
    canvas.requestRenderAll()
  }, [printMethod, textColor])

  useEffect(() => { void refreshEmbroideryLook() }, [refreshEmbroideryLook, configMethod, canvasObjectCount])

  // Live ref so the curve-bake path (an effect that doesn't depend on printMethod, and which swaps the
  // object in place = net-zero canvasObjectCount) can re-apply the embroidery look to the freshly-baked
  // curved image without a stale closure or an effect-dependency loop.
  const refreshEmbLookRef = useRef(refreshEmbroideryLook)
  useEffect(() => { refreshEmbLookRef.current = refreshEmbroideryLook }, [refreshEmbroideryLook])

  useEffect(() => {
    fabricCanvasRef.current = fabricCanvas
  }, [fabricCanvas])

  // Rehydrate the canvas + surrounding state from a DesignState. Shared by the login-restore path
  // AND the auto-draft (local snapshot) restore, so the two can't drift. Front objects load into the
  // live canvas; back objects live in the ref (the Back toggle enlivens them); color/qty/uploads
  // re-applied AFTER the product's defaults so the saved values win.
  const applyDesignState = useCallback(async (state: any) => {
    const canvas = fabricCanvasRef.current
    if (!canvas || !state) return
    // Suppress the auto-draft writer for the whole restore: loadFromJSON leaves the canvas briefly
    // empty, and a queued write firing then would wipe the snapshot. Cancel any pending write too.
    isRestoringRef.current = true
    if (autodraftTimer.current) { clearTimeout(autodraftTimer.current); autodraftTimer.current = null }
    try {
      const { util } = await import('fabric')
      // Fonts first (on-demand loading, D-2): load every family the snapshot uses before Fabric measures it.
      const zoneLists = Object.values((state.zones && typeof state.zones === 'object' ? state.zones : {}) as Record<string, any>).map(z => z?.canvas_json?.objects)
      await ensureFontsFor([state.front?.objects, state.back?.objects, ...zoneLists])
      if (state.front) await canvas.loadFromJSON(state.front)
      if (state.back?.objects?.length) backObjectsRef.current = (await util.enlivenObjects(state.back.objects)) as any[]
      else backObjectsRef.current = []
      frontObjectsRef.current = []
      // Print Zones Z3: rehydrate extra zones (sleeves/hat) from the snapshot into their slots (reset any
      // stale extra zones from a prior design first). Front/back are handled above.
      extraZoneObjectsRef.current = {}
      const stateZones = (state.zones && typeof state.zones === 'object') ? state.zones as Record<string, any> : null
      if (stateZones) {
        for (const zone of Object.keys(stateZones)) {
          if (zone === 'front' || zone === 'back') continue
          const zObjs = stateZones[zone]?.canvas_json?.objects
          setZoneObjs(zone, Array.isArray(zObjs) && zObjs.length ? (await util.enlivenObjects(zObjs)) as any[] : [])
        }
      }
      canvas.discardActiveObject()
      canvas.renderAll()
      if (state.selectedColor) {
        setSelectedColor(state.selectedColor)
        setShirtHex(COLOR_HEX_MAP[state.selectedColor] || '#888')
        const restoreSrc = zoneGarmentUrl('front', state.selectedColor, colorImageMap)
        if (restoreSrc && shirtImgRef.current) shirtImgRef.current.src = restoreSrc
        const match = product?.variants.edges.find(({ node }) =>
          node.selectedOptions.some((o: any) => o.name === 'Color' && o.value === state.selectedColor),
        )
        if (match) setSelectedVariant(match.node)
      }
      if (state.printMethod) setPrintMethod(state.printMethod)
      // jsonb hands keys back sorted by length then bytes ("L, M, S, XL, XS, 2XL") — restore Shopify order (D-45).
      if (state.quantities) setQuantities(reorderQuantities(state.quantities, productSizesRef.current))
      if (Array.isArray(state.uploadedFiles)) uploadedFilesRef.current = state.uploadedFiles
      if (Array.isArray(state.roster)) setRoster(state.roster)
      // Land on the side that actually has content. After loadFromJSON the FRONT is on the live canvas
      // and the BACK is in backObjectsRef. If the front is empty but the back has work, swap Back onto
      // the canvas and land there — otherwise a restored BACK-ONLY design opens as a blank Front and
      // looks lost until the customer discovers the Back toggle. (backRefitPendingRef is null on this
      // saved-design restore path — refit is only pending on the separate D2 port flow — so there's no
      // double-refit risk here; this is a plain side swap.)
      if (canvas.getObjects().length === 0 && backObjectsRef.current.length > 0) {
        frontObjectsRef.current = [] // front is genuinely empty
        canvas.clear()
        backObjectsRef.current.forEach((o: any) => canvas.add(o))
        canvas.renderAll()
        const pa = printAreaDataRef.current?.back
        if (pa) { setPrintArea(pa); window.dispatchEvent(new Event('printAreaChanged')) }
        setShirtView('back') // the garment image follows via the shirtView/color sync effect
      } else {
        setShirtView('front')
      }
    } finally {
      isRestoringRef.current = false
      // leave-page guard: what was just restored is the saved state, not unsaved work — baseline it
      baselinePendingRef.current = true; setBaselineTick(t => t + 1)
    }
  }, [product, colorImageMap])

  // Restore a design snapshotted before a Shopify login round-trip. Runs once,
  // only after BOTH the fabric canvas and the product have loaded (so the draft
  // values win over the color/quantity defaults the product fetch sets), then
  // strips ?restore= from the URL so a refresh doesn't re-restore.
  const restoredRef = useRef(false)
  useEffect(() => {
    if (!restoreId || restoredRef.current) return
    if (!fabricCanvas || !product) return
    restoredRef.current = true
    // Remember which design we're editing so "Save design" updates it in place
    // rather than forking a copy. Safe for BOTH kinds of restore: the server
    // only updates in place if the caller owns a library entry for this id, so
    // an auto-draft (login snapshot) simply saves as a new design instead.
    currentDesignIdRef.current = restoreId

    const cleanUrl = () => {
      try {
        const url = new URL(window.location.href)
        url.searchParams.delete('restore')
        window.history.replaceState({}, '', url.pathname + url.search)
      } catch { /* ignore */ }
    }

    ;(async () => {
      try {
        const res = await fetch(`/api/designs/draft?id=${restoreId}`, { cache: 'no-store' })
        if (!res.ok) return
        const { state } = await res.json()
        if (!state) return

        await applyDesignState(state)
      } catch (err) {
        console.error('[designer] restore failed:', err)
      } finally {
        cleanUrl()
      }
    })()
  }, [restoreId, fabricCanvas, product, colorImageMap, applyDesignState])

  // Auto-draft restore: bring back an UNSAVED design after an accidental refresh / pull-to-refresh.
  // ONLY on a genuine reload of the SAME product, and ONLY when no explicit server restore (login
  // ?restore= or Edit-design ?design_id=) is in play — those authoritative paths take precedence.
  // The reload gate is the anti-hijack rule: a fresh navigation to a product you designed earlier
  // this session must NOT resurrect that snapshot onto a blank canvas.
  const autodraftRestoredRef = useRef(false)
  // Set the instant this effect claims a reload (uses the LIVE product), so the port effect's poll stands
  // down instead of re-porting over the restored edits (P3 backup — see the design_id effect).
  const autodraftWonRef = useRef(false)
  useEffect(() => {
    if (autodraftRestoredRef.current || !fabricCanvas || !product) return
    if (restoreId) return // login-snapshot restore path owns this
    if (typeof window === 'undefined') return
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    const isReload = nav?.type === 'reload'
    let env = null
    try { env = parseEnvelope(sessionStorage.getItem(AUTODRAFT_KEY)) } catch { /* storage disabled */ }
    // A port-RELOAD: the design_id effect defers to us on EXACTLY `refit && isReload && a valid envelope`
    // (no product-match — the fresh port nav cleared any stale same-tab snapshot, so on a reload the only
    // snapshot is this port's own). Use the SAME condition here so the two effects never disagree — the
    // asymmetry (defer here but restore product-matched there) is what produced the re-port + restore
    // DUPLICATE / could otherwise strand a blank canvas.
    const isPortReload = !!designId && refit && isReload && !!env
    // For a plain fresh-design reload (no design_id) keep the product-matched anti-hijack gate.
    const canRestoreFresh = shouldRestore(env, { isReload, currentProductId: product.id || productId })
    if (designId && !isPortReload) return // design_id restore (Edit / fresh port) is authoritative otherwise
    autodraftRestoredRef.current = true
    if (!isPortReload && !canRestoreFresh) {
      // Fresh (non-reload) navigation into a blank designer: drop any leftover same-product snapshot
      // so a later accidental reload can't resurrect an abandoned design onto THIS new session. As
      // the customer designs, the writer re-persists this session's own work.
      if (!isReload) clearAutodraft()
      return
    }
    if (designId) autodraftWonRef.current = true // port-reload: tell the design_id poll to stand down (backup)
    applyDesignState((env as { state: unknown }).state)
  }, [fabricCanvas, product, restoreId, designId, productId, refit, applyDesignState, clearAutodraft])

  // Flush the pending debounced snapshot before the page unloads/hides, so the last <=1s of work
  // (including the FIRST edit of a fresh design, which has no prior snapshot to fall back to) survives
  // a reload. pagehide covers reload/close/nav-away; visibilitychange->hidden is the mobile-reliable
  // backup. The writer's own ready/restoring guard makes an early flush a safe no-op.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const flush = () => {
      if (autodraftTimer.current) { clearTimeout(autodraftTimer.current); autodraftTimer.current = null }
      autodraftWriteRef.current()
    }
    const onVis = () => { if (document.visibilityState === 'hidden') flush() }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  // Leave-page guard (Denise, 2026-11-30): the browser's own "Leave site?" prompt whenever a FULL navigation would
  // lose unsaved work — the header logo (store home), the address bar, closing the tab, Back to the Grab 'n Go page,
  // Log out. Attached ONLY while there are unsaved changes, so a clean designer stays eligible for the back-forward
  // cache (Safari drops any page with a beforeunload listener from it). Flows that save first and then navigate —
  // Next Step, Log in (draft snapshot), the Products-rail switch — call allowNextLeave() right before they go.
  // In-app client-side navigations never unload, so they're unaffected. iOS Safari ignores beforeunload (no prompt
  // there; the phone header has no logo anyway). The wording is the browser's and can't be customised.
  // hasContentRef mirrors "some zone has content" (synced after zoneHasContent is defined) so a cleared canvas
  // never prompts. "Unsaved" is judged by CONTENT: the zones' objects compared with a baseline captured after
  // every restore / save (restores fire the same style effects as edits, which would otherwise mark a
  // just-opened saved design dirty — caught by the behaviour test). The restore/save paths REQUEST the baseline
  // (baselinePendingRef + a tick that forces a render); the every-render effect after snapshotDesignState
  // captures it once the restore has settled.
  const hasContentRef = useRef(false)
  const contentBaselineRef = useRef<string | null>(null)
  const baselinePendingRef = useRef(false)
  const fingerprintRef = useRef<() => string>(() => '')
  const [, setBaselineTick] = useState(0)
  useEffect(() => {
    if (!isDirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const unchanged = contentBaselineRef.current != null && fingerprintRef.current() === contentBaselineRef.current
      if (!shouldPromptBeforeLeave({ dirty: true, hasContent: hasContentRef.current, unchanged })) return
      e.preventDefault()
      e.returnValue = true // legacy browsers need returnValue set for the prompt
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isDirty])

  useEffect(() => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    if (reflectingRef.current) return  // mirror-on-select must not reset scale
    // Update active object - re-wrap text at new font size
    const active = canvas.getActiveObject()
    if (active && (active.type === 'i-text' || active.type === 'textbox')) {
      // Re-wrap from _originalText (the clean source — only the customer's typed
      // Enter breaks), NOT active.text, which also carries the auto-inserted WRAP
      // newlines from when the text grew. reWrapText preserves every \n as a
      // paragraph, so feeding it active.text promoted auto-wraps to permanent
      // breaks and the text never re-flowed to one line when shrunk. Mirrors the
      // style effect + fitAndConstrain (fixes one-way wrap, pre-existing Day 9.1).
      if (!(active as any)._originalText) {
        (active as any)._originalText = ((active as any).text || '').replace(/\n/g, ' ').trim()
      }
      const baseText = isUppercase
        ? (active as any)._originalText.toUpperCase()
        : (active as any)._originalText
      const { text: rewrapped, fontSize: newSize } = reWrapText(
        baseText, fontSize, selectedFont, isBold, isItalic, letterSpacing * 10, lineHeight, undefined, textDirection === 'vertical'
      )
      active.set({
        text: rewrapped,
        fontSize: newSize,
        fontFamily: selectedFont,
        fill: textColor,
        fontWeight: isBold ? 'bold' : 'normal',
        fontStyle: isItalic ? 'italic' : 'normal',
        textAlign: textAlign,
        charSpacing: letterSpacing * 10,
        lineHeight: lineHeight,
        scaleX: 1,
        scaleY: 1,
      })
      canvas.renderAll()
    }
    setTimeout(() => {
      // Constrain ONLY the text being resized. A size change moves just that
      // object, so re-clamping EVERY object was a pure side-effect — it nudged
      // unselected images underneath (uploads especially, placed larger than
      // clipart). Matches the style effect, which already constrains active-only.
      const bounds = getPrintAreaBounds()
      if (active && bounds) constrainObject(active, bounds)
      canvas.renderAll()
    }, 50)
  }, [fontSize])

  useEffect(() => {
    if (!productId) return
    setProductUnavailable(false)
    fetch(`/api/product?id=${productId}`)
      .then(res => res.json())
      .then(data => {
        // Product unpublished/unavailable/not-found → /api/product returns { error } (or a network failure
        // lands in .catch). Show the graceful "unavailable" screen instead of a blank, broken canvas.
        if (!data || data.error) { setProductUnavailable(true); return }
        if (data && !data.error) {
          setProduct(data)
          const allImages = data.images?.edges?.map(
            ({ node }: any) => ({ url: node.url, altText: node.altText })
          ) || []
          firstImageUrlRef.current = allImages[0]?.url || ''
          const colorNames = data.options?.find((o: any) => o.name === 'Color')?.values || []
          const imgMap = buildColorImageMap(allImages, colorNames)
          setColorImageMap(imgMap)
          // Real per-product sizes in Shopify's variant order — never a
          // hardcoded adult list. Preserve any quantities already picked
          // (draft restore) while dropping stale keys.
          const sizeValues: string[] = data.options?.find((o: any) => o.name === 'Size')?.values || []
          const resolvedSizes = sizeValues.length ? sizeValues : SIZES
          setProductSizes(resolvedSizes)
          productSizesRef.current = resolvedSizes
          setQuantities(prev => resolvedSizes.reduce(
            (acc: Record<string, number>, s: string) => ({ ...acc, [s]: prev[s] ?? 0 }), {}))
          // Check raw image URLs for actual _back files
          const anyBack = allImages.some(({ url }: { url: string }) =>
            url.split('/').pop()?.toLowerCase().includes('_back')
          )
          setHasBackImages(anyBack)
          hasBackImagesRef.current = anyBack
          // Parse print method
          // Initial print method from the metafield (default screen_print); the template can override it
          // below. setPrintMethod drives the fetchDesignerConfig effect, which loads fonts/colors/pricing
          // for the method AND tags configMethod — so there's no separate inline fetch to keep in sync
          // (removing it also kills the old double-fetch race when template method ≠ metafield method).
          const method = data.printMethod?.value || 'screen_print'
          // Guard against clobbering a method the Edit-restore already set (an embroidery design must
          // keep embroidery). userToggled starts false on a normal open, so this still sets the method
          // then; it only yields when a restore raced ahead and set userToggled=true. (The template
          // resolution below is guarded the same way.)
          if (!userToggledMethodRef.current) setPrintMethod(method)

          // Print area: prefer admin-managed product_templates; fall back to the
          // legacy Shopify metafield for products without a template row.
          ;(async () => {
            try {
              // Start the mockup natural-size probe NOW, in parallel with the template round-trip, so the print
              // box isn't gated on a download that only began after the DB answered (D-2).
              const naturalProbe = (async () => {
                for (const img of allImages) { const n = await getImageNaturalSize(img.url); if (n) return n }
                return null
              })()
              const { supabase } = await import('../lib/supabase')
              const { data: tpl } = await supabase
                .from('product_templates')
                .select('id, category, default_print_method, supported_print_methods, supports_names_numbers, product_template_print_areas(*), product_template_colors(*), product_template_mockups(*)')
                .eq('shopify_product_id', data.id)
                .eq('is_active', true)
                .maybeSingle()

              // Template garment colors (independent of print areas) → swatch
              // rendering + selected_color_hex capture.
              const tplColors = (tpl?.product_template_colors || []) as any[]
              if (tplColors.length) {
                const cmap: Record<string, { hex: string; swatch_image_url: string | null }> = {}
                tplColors.forEach((c: any) => { cmap[c.color_name] = { hex: c.hex, swatch_image_url: c.swatch_image_url } })
                setTemplateColors(cmap)
              }

              // Per-zone mockup images (Z2b): normalized color → zone → url. Feeds the extra zones'
              // garment image (sleeves/hat) when a customer switches to them. Normalized color key so a
              // mockup saved under any spelling lines up with the selected Shopify color.
              const tplMockups = (tpl?.product_template_mockups || []) as any[]
              const zmap: Record<string, Record<string, string>> = {}
              const zoverlay: Record<string, Record<string, string>> = {}
              tplMockups.forEach((mk: any) => {
                (zmap[normalizeColorKey(mk.color_name)] ??= {})[mk.zone] = mk.image_url
                // Layered mockups: stash the foreground overlay (if any) under the same color×zone key.
                if (mk.overlay_url) (zoverlay[normalizeColorKey(mk.color_name)] ??= {})[mk.zone] = mk.overlay_url
              })
              zoneMockupMapRef.current = zmap
              zoneOverlayMapRef.current = zoverlay

              const areas = (tpl?.product_template_print_areas || []) as any[]
              // Print Zones Z2b: derive this product's zones (front, back, sleeves, hat_back) from its
              // print-area sides. A secondary front row (Chest) collapses into 'front' — not a zone.
              // Method-aware initial zones (the method-reactive effect re-derives on every toggle). Use the
              // method the product opens on, scoped to that method's areas, so a front-only embroidery
              // product doesn't flash a Back pill before the effect settles.
              setZones(deriveProductZones({
                areaSides: areas.filter((a: any) => a.print_method === method).map((a: any) => a.side),
                hasBackImages: anyBack,
                isTemplated: areas.length > 0,
              }))
              if (tpl) {
                // The TEMPLATE is the source of truth for the print method (embroidery mode). Keep the
                // metafield method when the template supports it, else fall to the template default;
                // expose the supported set so the designer shows a Print/Embroidery toggle when >1.
                loadedTemplateRef.current = tpl
                const supported = (tpl.supported_print_methods as string[] | null) || []
                setSupportedMethods(supported)
                setNamesNumbersEnabled(tpl.supports_names_numbers !== false) // default ON unless explicitly off
                // The TEMPLATE's default_print_method is the source of truth for what a product opens on
                // — NOT the legacy Shopify `designer.printMethod` metafield (a leftover 'embroidery'
                // metafield must not override a template set to open on Print). Metafield is only the
                // fallback for products with no template at all.
                const resolved = tpl.default_print_method || method
                if (areas.length > 0) {
                  // Derive the mockup's natural size from the FIRST image that actually loads (not just
                  // allImages[0] — the onesie's renamed URLs could be broken) and CACHE it so a toggle
                  // can re-pick the per-method area without a refetch.
                  mockupNaturalRef.current = await naturalProbe
                }
                // Set the resolved method UNLESS the customer already toggled during this async load (don't
                // clobber their choice). React dedupes a same-value set; the templateReadyTick bump below
                // fires the print-area effect either way, so the area is applied for the LIVE method — a
                // toggle-during-load can't strand an embroidery method on the print box.
                if (!userToggledMethodRef.current) setPrintMethod(resolved)
                setTemplateReadyTick(t => t + 1)
                return // templated products use the template area (via the effect), never the metafield
              } else {
                setSupportedMethods([])
                setNamesNumbersEnabled(true) // non-templated products keep N&N
              }
            } catch (e) {
              console.error('Template print-area read failed, falling back to metafield:', e)
            }
            // Fallback: legacy Shopify metafield (already stored as percentages).
            if (data.printArea?.value) {
              try {
                const pa = JSON.parse(data.printArea.value)
                setPrintArea(shirtViewRef.current === 'back' ? (pa.back || pa.front) : pa.front)
                printAreaDataRef.current = pa
              } catch (e) { console.error('Print area parse error', e) }
            } else if (data.metafield?.value) {
              try {
                const pa = JSON.parse(data.metafield.value)
                setPrintArea(shirtViewRef.current === 'back' ? (pa.back || pa.front) : pa.front)
                printAreaDataRef.current = pa
              } catch (e) { console.error('Print area parse error', e) }
            }
          })()
          const colorOption = data.options?.find((o: any) => o.name === 'Color')
          if (colorOption?.values?.length > 0) {
            const firstColor = colorOption.values[0]

            // Match the URL's variant_id (bare numeric) against the variant GID
            // by EXACT id, not substring. String.includes('') is always true, so
            // an empty/missing variantId used to silently match the FIRST variant
            // (e.g. gold/L landing on Columbia Blue/S). Guard on a non-empty
            // variantId and compare the trailing numeric of the GID exactly.
            const matchedVariant = variantId
              ? data.variants?.edges?.find(
                  (e: any) => e.node.id.split('/').pop() === variantId
                )?.node
              : undefined
            const matchedColor = matchedVariant?.selectedOptions.find(
              (o: any) => o.name === 'Color'
            )?.value
            const matchedSize = matchedVariant?.selectedOptions.find(
              (o: any) => o.name === 'Size'
            )?.value

            // Resolve the color to actually use, then drive EVERY downstream
            // piece of state from it. Previously hex, the shirt image, and
            // selectedVariant were hardcoded to firstColor even when a different
            // variant matched — so the picker could say "Gold" while the shirt,
            // price, and saved variant were all the first color.
            // D2 color reconcile: with no variant pinning a color, prefer the carried ?color= when the
            // target actually offers it by exact name (a ported design keeps its color), else firstColor.
            const carriedColor = initialColor && colorOption.values.includes(initialColor) ? initialColor : null
            const resolvedColor = matchedColor || carriedColor || firstColor
            setSelectedColor(resolvedColor)
            setShirtHex(COLOR_HEX_MAP[resolvedColor] || '#888')
            const loadSrc = zoneGarmentUrl('front', resolvedColor, imgMap)
            if (loadSrc && shirtImgRef.current) shirtImgRef.current.src = loadSrc

            // Pre-select the matched size with the quantity carried from the
            // product page (?quantity=), defaulting to 1.
            if (matchedSize) {
              const qty = Math.max(1, parseInt(initialQuantity || '', 10) || 1)
              setQuantities((prev: Record<string, number>) => ({ ...prev, [matchedSize]: qty }))
            }

            // selectedVariant must reflect the resolved color — it's saved as
            // shopify_variant_id and drives unit price + cart-add (a wrong/empty
            // one is the "Cannot find variant" cart error). Prefer the exact
            // matched variant, else the first variant of the resolved color.
            const chosenVariant = matchedVariant
              || data.variants?.edges?.find(({ node }: any) =>
                   node.selectedOptions.some(
                     (o: any) => o.name === 'Color' && o.value === resolvedColor
                   )
                 )?.node
            if (chosenVariant) setSelectedVariant(chosenVariant)
          }
        }
      })
      .catch(err => { console.error('Failed to fetch product:', err); setProductUnavailable(true) })
  }, [productId])

  // D0 step 2: canvas CREATION + disposal now live in CanvasStage (it owns the
  // Fabric lifecycle). This runs as CanvasStage's onReady(canvas) callback —
  // every handler/control/geometry below is wired in the parent's scope exactly
  // as before, in the same create-then-attach order. 1b: the canvas is published
  // to fabricCanvasRef here (not the old window._fabricCanvas global), and the
  // align helper is now the component-scope alignObject() — no window bridges.
  const handleCanvasReady = (canvas: any) => {
      const getLiveBounds = () => {
        const canvasEl = canvasRef.current
        if (!canvasEl) return null
        const overlay = document.querySelector('[data-print-area]') as HTMLElement
        if (!overlay) return null
        const canvasRect = canvasEl.getBoundingClientRect()
        const overlayRect = overlay.getBoundingClientRect()
        const scaleX = CANVAS_W  / canvasRect.width
        const scaleY = CANVAS_H / canvasRect.height
        return {
          left:   (overlayRect.left   - canvasRect.left)   * scaleX,
          top:    (overlayRect.top    - canvasRect.top)    * scaleY,
          right:  (overlayRect.right  - canvasRect.left)   * scaleX,
          bottom: (overlayRect.bottom - canvasRect.top)    * scaleY,
        }
      }

      canvas.on('object:moving', (e: any) => {
        const obj = e.target
        if (!obj) return
        beginInteract() // guides show while something is being placed
        const bounds = getLiveBounds()
        if (bounds) constrainObject(obj, bounds)
        // Type-on-path text (Denise, 2026-12-02: "attached to the arch, but nudgeable"): the dotted guide rides
        // along DURING the drag — shift its <g> (viewBox units) by (live nudge − the nudge React last rendered).
        // No React render per mouse-move; the post-drag render bakes the new nudge into the path itself and the
        // layout effect next to arcGuideRenderedNudgeRef clears this attribute.
        if (obj._curvePath && obj._curveAnchor) {
          const g = document.querySelector('[data-arc-shift]')
          if (g) {
            const n = curveNudge(obj.getCenterPoint(), obj._curveAnchor), r = arcGuideRenderedNudgeRef.current
            g.setAttribute('transform', `translate(${n.x - r.x} ${n.y - r.y})`)
          }
        }
      })

      canvas.on('object:scaling', (e: any) => {
        const obj = e.target
        if (!obj) return
        beginInteract()
        // Remember a curved text is being SCALE-dragged, so object:modified re-bakes it (and only it).
        if (obj._isCurvedText) curvedScaleGestureRef.current = obj
        // Live low-res: scaling a raster upload UP lowers its effective DPI — refresh the warning as
        // the customer drags so it appears/disappears in real time (no-op for non-raster objects).
        refreshLowRes(obj)
        const bounds = getLiveBounds()
        if (!bounds) return

        const boundsW = bounds.right  - bounds.left
        const boundsH = bounds.bottom - bounds.top

        // Clamp scale so the object's ROTATED footprint never exceeds the print area (at angle 0 this is
        // the plain box/size fit). Keeps a tilted object fully inside so it can't poke out — which the
        // cut/layout engine would crop. Both scale axes clamp to the same uniform cap (image handles
        // scale equally; text/clipart at normal sizes are already under the cap so this never bites them).
        const maxScale = maxScaleForRotation(obj.width || 1, obj.height || 1, obj.angle || 0, boundsW, boundsH)

        if (obj.scaleX > maxScale) obj.set({ scaleX: maxScale })
        if (obj.scaleY > maxScale) obj.set({ scaleY: maxScale })

        // Then constrain position
        constrainObject(obj, bounds)
      })

      // Rotating grows the axis-aligned footprint, so a box-filling object would poke out as it tilts.
      // Auto-shrink it to the rotated-fit cap (Denise 2026-08-06) so it stays fully inside — normal-sized
      // art is already under the cap and never shrinks — then re-clamp position.
      canvas.on('object:rotating', (e: any) => {
        const obj = e.target
        if (!obj) return
        const bounds = getLiveBounds()
        if (!bounds) return
        const maxScale = maxScaleForRotation(obj.width || 1, obj.height || 1, obj.angle || 0, bounds.right - bounds.left, bounds.bottom - bounds.top)
        if (obj.scaleX > maxScale) obj.set({ scaleX: maxScale })
        if (obj.scaleY > maxScale) obj.set({ scaleY: maxScale })
        constrainObject(obj, bounds)
      })

      // Track selected object text for font preview
      canvas.on('selection:created', (e: any) => {
        const obj = e.selected?.[0]
        if (obj) { lastActiveObjectRef.current = obj; _activeObj = obj }
        // A curve re-bake swaps the object under us — keep the refs, but don't
        // re-run the tab-switch/reflect on every frame (that was the "shake").
        if (curveBakingRef.current) return
        // Selecting via a Layers row must NOT navigate away from the Layers tab (that's where the
        // customer is reordering) — the guard skips only the tab-switch; everything else reflects.
        if (obj) { if (!selectingFromLayersRef.current) setActiveTab(sectionForObject(obj)); setSelectedNnRole(obj[NN_ROLE_PROP] ?? null); refreshLowRes(obj) }
        setLayersTick(t => t + 1) // keep the Layers row highlight in sync with the canvas selection
        if (obj && (obj.type === 'i-text' || obj.type === 'textbox' || (obj as any)._isCurvedText)) {
          // Keep the customer's INTENTIONAL newlines when refilling the box from _originalText — else
          // re-selecting a multi-line text flattens it and the next keystroke destroys the breaks.
          // (Only the obj.text FALLBACK carries wrap newlines, which do flatten.) (broken)
          const orig = (obj as any)._originalText
          const raw = orig != null ? String(orig) : String(obj.text || '').replace(/\n/g, ' ')
          setSelectedTextPreview(raw.replace(/\n/g, ' ').trim())
          setSelectedObjectType('text')
          // The panel's "Your Text" box is bound to the selection — selecting
          // text on the shirt fills it in, ready to edit.
          setTextInput(raw)
          // ...and the knobs mirror the object (font/size/color/spacing/etc.),
          // so the panel reflects THIS text — guarded from the push effects.
          reflectTextObject(obj)
        } else if (obj) {
          setSelectedObjectType((obj as any)._isSvg ? 'svg' : 'image')
          if ((obj as any)._isSvg && (obj as any)._currentColor) {
            setSelectedSvgColor((obj as any)._currentColor)
          } else if ((obj as any)._isSvg) {
            setSelectedSvgColor('')
          }
          setSelectedTextPreview('')
          setTextInput('')
        }
      })
      canvas.on('selection:updated', (e: any) => {
        const obj = e.selected?.[0]
        if (obj) { lastActiveObjectRef.current = obj; _activeObj = obj }
        // A curve re-bake swaps the object under us — keep the refs, but don't
        // re-run the tab-switch/reflect on every frame (that was the "shake").
        if (curveBakingRef.current) return
        // Selecting via a Layers row must NOT navigate away from the Layers tab (that's where the
        // customer is reordering) — the guard skips only the tab-switch; everything else reflects.
        if (obj) { if (!selectingFromLayersRef.current) setActiveTab(sectionForObject(obj)); setSelectedNnRole(obj[NN_ROLE_PROP] ?? null); refreshLowRes(obj) }
        setLayersTick(t => t + 1) // keep the Layers row highlight in sync with the canvas selection
        if (obj && (obj.type === 'i-text' || obj.type === 'textbox' || (obj as any)._isCurvedText)) {
          // Keep the customer's INTENTIONAL newlines when refilling the box from _originalText — else
          // re-selecting a multi-line text flattens it and the next keystroke destroys the breaks.
          // (Only the obj.text FALLBACK carries wrap newlines, which do flatten.) (broken)
          const orig = (obj as any)._originalText
          const raw = orig != null ? String(orig) : String(obj.text || '').replace(/\n/g, ' ')
          setSelectedTextPreview(raw.replace(/\n/g, ' ').trim())
          setSelectedObjectType('text')
          // The panel's "Your Text" box is bound to the selection — selecting
          // text on the shirt fills it in, ready to edit.
          setTextInput(raw)
          // ...and the knobs mirror the object (font/size/color/spacing/etc.),
          // so the panel reflects THIS text — guarded from the push effects.
          reflectTextObject(obj)
        } else if (obj) {
          setSelectedObjectType((obj as any)._isSvg ? 'svg' : 'image')
          if ((obj as any)._isSvg && (obj as any)._currentColor) {
            setSelectedSvgColor((obj as any)._currentColor)
          } else if ((obj as any)._isSvg) {
            setSelectedSvgColor('')
          }
          setSelectedTextPreview('')
          setTextInput('')
        } else {
          setSelectedTextPreview('')
          setSelectedObjectType(null); refreshLowRes(null)
          setTextInput('')
        }
      })
      canvas.on('selection:cleared', () => {
        setSelectedTextPreview('')
        setSelectedObjectType(null); refreshLowRes(null)
        setSelectedNnRole(null)
        setTextInput('')
        // Tapping empty shirt space (deselect) = "I'm done with tools" → collapse the
        // mobile band so the shirt returns to full size. BUT only when the text box
        // isn't focused: creating a text on the first keystroke fires selection:cleared
        // (the old object is discarded before the new one selects) while the box IS
        // focused — closing then would unmount the docked box mid-type. So gate on the
        // textarea NOT being the active element. Harmless on desktop (no band).
        if (document.activeElement !== textInputRef.current) setBandOpen(false)
      })

      // ONE editing surface: the box.
      //
      // Fabric's in-canvas edit mode is deliberately off (editable:false below).
      // With intentional breaks preserved, obj.text mixes two kinds of newline —
      // the customer's and the wrapper's — and they're the same character, so
      // _originalText could not be re-derived from it without flattening the
      // customer's stacked lines. Double-click therefore selects the text and
      // hands the caret to the box, which is the single source of truth.
      canvas.on('mouse:dblclick', (e: any) => {
        const obj = e.target
        if (!obj || (obj.type !== 'i-text' && obj.type !== 'textbox')) return
        textInputRef.current?.focus()
        textInputRef.current?.select()
      })

      // Fires once a drag/scale/rotate COMPLETES, and only from real user
      // interaction — programmatic obj.set() (fitAndConstrain, restore) doesn't
      // trigger it, which is exactly why it's safe as a dirty signal.
      // Catch-all re-clamp when any interaction settles (move/scale/rotate), so
      // nothing is left sitting outside the print area at release.
      canvas.on('object:rotating', () => beginInteract())
      canvas.on('mouse:up', () => endInteract()) // every gesture ends here, modified or not
      // Downsampled rasters (the hi-res clipart raster, a recolored copy, PNG art, curved-text bakes) are
      // drawn smaller than their pixels; the browser's default 'low' smoothing point-samples them, which
      // reads as jagged edges. 'high' box-filters/bicubic. The flag is context state and resets whenever
      // the backing store is re-sized, so it is re-asserted on every render rather than set once.
      canvas.on('before:render', (e: any) => { if (e?.ctx) e.ctx.imageSmoothingQuality = 'high' })
      canvas.on('object:modified', (e: any) => {
        const obj = e?.target
        endInteract()
        // Curved text baked to a raster: a scale gesture pixelates the bitmap. Re-bake the arc at the
        // settled size instead of leaving it scaled (rebakeCurvedOnResize does its own fit/constrain).
        // Gate on the scale-gesture flag (set in object:scaling), NOT on scaleX≠1 — a clamped/restored
        // curved text carries scale<1 permanently, so a bare scale test would re-bake on plain moves.
        const wasScaled = curvedScaleGestureRef.current === obj
        curvedScaleGestureRef.current = null
        if (obj?._isCurvedText && wasScaled) {
          void rebakeCurvedOnResize(obj)
          return
        }
        const bounds = getLiveBounds()
        if (obj && bounds) constrainObject(obj, bounds)
        refreshLowRes(obj) // reflect the settled size (a clamp may have shrunk it back under the box)
        markDirty()
      })

      // Keep the reactive object count in sync so the blank-shirt empty-state
      // overlay appears when the current side is empty and hides the moment
      // anything is placed (also fires during side-switch/restore rebuilds — the
      // count just reflects whatever's actually on the canvas).
      const syncObjectCount = () => setCanvasObjectCount(canvas.getObjects().length)
      canvas.on('object:added', syncObjectCount)
      canvas.on('object:removed', syncObjectCount)

      setFabricCanvas(canvas)
      fabricCanvasRef.current = canvas

      // (Order restore for the designId "Edit design" flow is handled by the
      // consolidated effect above, which restores BOTH front and back.)

      // Custom selection handles (#20) — the SAME disc set on desktop + mobile: a
      // white disc with a colour-differentiated icon — RED delete (top-left), BLUE
      // rotate (top-right), BLUE resize (bottom-right). Uniform scale only; the old
      // 6 red handles (middle stretch + extra scale corners) are gone. No duplicate.
      // Mobile applies its own inverse-scaled set below; desktop uses fixed px.
      import('fabric').then(({ controlsUtils, Control }) => {
        const sizeOf = () => 26
        const del = new Control({
          x: -0.5, y: -0.5, offsetX: -13, offsetY: -13, cursorStyle: 'pointer',
          mouseUpHandler: (_: any, transform: any) => {
            const target = transform.target
            canvas.remove(target)
            markDirty() // ✕-handle delete must mark unsaved + refresh the auto-draft (parity with keyboard Delete / mobile ✕) — else Save reads "Saved" and a reload can resurrect the object
            canvas.requestRenderAll?.() || canvas.renderAll()
            return true
          },
          render: makeHandleRender(drawDeleteIcon, sizeOf),
          sizeX: 34, sizeY: 34,
        })
        const rot = new Control({
          x: 0.5, y: -0.5, offsetX: 13, offsetY: -13, cursorStyle: 'crosshair',
          actionHandler: controlsUtils.rotationWithSnapping, actionName: 'rotate',
          render: makeHandleRender(drawRotateIcon, sizeOf),
          sizeX: 34, sizeY: 34, withConnection: false,
        })
        const resize = new Control({
          x: 0.5, y: 0.5, offsetX: 13, offsetY: 13, cursorStyle: 'nwse-resize',
          actionHandler: controlsUtils.scalingEqually, actionName: 'scale',
          render: makeHandleRender(drawResizeIcon, sizeOf),
          sizeX: 34, sizeY: 34,
        })

        const applyControls = (obj: any) => {
          if (obj._isCropRect) return // the crop frame keeps its own edge-only handles — no delete/rotate
          // Locked jersey placeholder: DELETE only — no move/resize/rotate handles (the locks also
          // enforce it functionally). Applies on both platforms.
          if (obj[NN_ROLE_PROP]) { obj.controls = { del }; obj.set({ transparentCorners: false, borderColor: '#111827' }); obj.setCoords(); return }
          // MOBILE uses its own inverse-scaled disc set (applied by the mobile effect, which
          // also hooks object:added). Skip the desktop set here so the two systems don't fight
          // (the desktop set was overriding the mobile discs on re-add/restore).
          if (isMobileRef.current) return
          obj.controls = { del, rot, resize }
          // lockScalingFlip: dragging a corner past the opposite edge no longer flips/mirrors the
          // object upside-down (#6) — it just clamps toward zero size, the standard Fabric behavior.
          obj.set({ transparentCorners: false, borderColor: '#111827', lockScalingFlip: true })
          obj.setCoords()
        }

        canvas.on('object:added', (e: any) => {
          if (e.target) applyControls(e.target)
          // Text is edited in the box, never in-canvas — see the mouse:dblclick
          // handler. Applied here so RESTORED designs (loaded from canvas JSON,
          // where editable defaults back to true) are covered too, not just the
          // ones we create.
          if (e.target && (e.target.type === 'i-text' || e.target.type === 'textbox')) {
            e.target.editable = false
          }
        })
        // Multi-select: lockScalingFlip lives on each member, but a group corner-drag scales
        // the ActiveSelection WRAPPER — assert the flag on it too (#6 group case), else a
        // rubber-band selection can still be mirrored and the flip persists into the print output.
        const lockGroupFlip = () => {
          const grp = canvas.getActiveObject()
          if (grp && grp.type === 'activeselection') grp.set({ lockScalingFlip: true })
        }
        canvas.on('selection:created', (e: any) => {
          if (e.selected) e.selected.forEach(applyControls)
          lockGroupFlip()
        })
        canvas.on('selection:updated', (e: any) => {
          if (e.selected) e.selected.forEach(applyControls)
          lockGroupFlip()
        })
        // Apply to existing objects
        canvas.getObjects().forEach(applyControls)
        canvas.renderAll()
      })
      setIsLoading(false)
  }

  // Desktop magnify — reuses the coordinate-safe `view` transform the mobile pinch already uses (centered
  // zoom, x/y = 0). Fabric re-reads the live bounding rect per pointer event, so selecting/dragging stays
  // correct at any zoom. Controls live in the desktop Align bar (magnify glass +/−, click % to reset).
  const ZOOM_MIN = 1, ZOOM_MAX = 3, ZOOM_STEP = 0.25
  const zoomTo = (z: number) => {
    const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 4) / 4)) // snap to 0.25 steps
    setView(zoom <= 1 ? { zoom: 1, x: 0, y: 0 } : { zoom, x: 0, y: 0 })
  }

  // ── Render scale: desktop supersampling + a sharp magnifier (2026-10-23) ───────────────────────────
  // Fabric sizes its backing store by window.devicePixelRatio, read ONCE at load. Two ways that goes soft
  // on a desktop: (1) a NON-retina monitor (DPR 1 — Denise's 1440p ultrawide) renders one pixel per CSS
  // pixel, so every edge on the shirt is jagged (her "soft SVG" screenshot: the print box measured 265 px
  // = 1× — the T1801 file and the hi-res clipart path were fine); (2) the magnifier (view.zoom) and a
  // window dragged onto a retina display both ENLARGE pixels already drawn. Desktop now renders at
  // max(DPR, 2) × zoom, capped at 4× (2720×3400 backing), re-rendering the design sharper rather than
  // scaling the bitmap, and follows DPR changes live. Object coordinates are untouched: Fabric divides
  // the factor back out of pointer math, and every export passes enableRetinaScaling=false (so the
  // preview PNG, staff downloads and the parity harness are byte-identical). Mobile keeps the device
  // ratio (memory; the pinch zoom stays a bitmap magnify).
  const DESKTOP_MIN_RENDER_SCALE = 2, DESKTOP_MAX_RENDER_SCALE = 4
  const renderScaleRef = useRef(0) // 0 = Fabric's own (nothing installed yet)
  useEffect(() => {
    const canvas = fabricCanvasRef.current
    if (!canvas || typeof window === 'undefined') return
    const apply = () => {
      const dpr = window.devicePixelRatio || 1
      if (isMobile && !renderScaleRef.current) return // never installed → leave Fabric's default alone
      const target = isMobile ? dpr : Math.min(DESKTOP_MAX_RENDER_SCALE, Math.max(dpr, DESKTOP_MIN_RENDER_SCALE) * view.zoom)
      if (Math.abs(target - renderScaleRef.current) < 0.01) return
      renderScaleRef.current = target
      canvas.getRetinaScaling = () => target // every Fabric path reads this: backing stores, pointer math, caches, hit-testing
      canvas.setDimensions({ width: CANVAS_W, height: CANVAS_H }) // re-allocates lower + upper at the new scale; re-renders
      if (typeof canvas.setTargetFindTolerance === 'function') canvas.setTargetFindTolerance(canvas.targetFindTolerance) // its pixel-probe canvas is scaled too
    }
    apply()
    // The device ratio changes when the window moves between a retina and a non-retina display. Each
    // media query is pinned to the CURRENT ratio and fires once when it stops matching; re-arm after each.
    let mq: MediaQueryList | null = null
    const onChange = () => { apply(); watch() }
    const watch = () => {
      mq?.removeEventListener('change', onChange)
      try { mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`); mq.addEventListener('change', onChange) } catch { mq = null }
    }
    watch()
    return () => mq?.removeEventListener('change', onChange)
  }, [fabricCanvas, isMobile, view.zoom])

  // 1b: replaces the window._alignObject bridge — align the active object to the
  // print-area edges/center. Reads the live canvas from fabricCanvasRef.
  const alignObject = (fn: string) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const active = canvas.getActiveObject() || _activeObj || lastActiveObjectRef.current || canvas.getObjects()[canvas.getObjects().length - 1]
    if (!active) return
    if (active.lockMovementX && active.lockMovementY) return // a fully movement-locked object has nothing to align
    const canvasEl = canvasRef.current
    const overlay = document.querySelector('[data-print-area]') as HTMLElement
    if (!overlay || !canvasEl) return
    const cr = canvasEl.getBoundingClientRect()
    const or = overlay.getBoundingClientRect()
    const sx = CANVAS_W / cr.width
    const sy = CANVAS_H / cr.height
    const oL = (or.left - cr.left) * sx
    const oR = (or.right - cr.left) * sx
    const oT = (or.top - cr.top) * sy
    const oB = (or.bottom - cr.top) * sy
    const w = active.getScaledWidth()
    const h = active.getScaledHeight()
    if (fn === 'left')   active.set({ left: oL + w / 2, originX: 'center' })
    if (fn === 'center') active.set({ left: (oL + oR) / 2, originX: 'center' })
    if (fn === 'right')  active.set({ left: oR - w / 2, originX: 'center' })
    if (fn === 'top')    active.set({ top: oT + h / 2, originY: 'center' })
    if (fn === 'middle') active.set({ top: (oT + oB) / 2, originY: 'center' })
    if (fn === 'bottom') active.set({ top: oB - h / 2, originY: 'center' })
    active.setCoords()
    canvas.renderAll()
    if (active._curvePath) setArcGuideTick(t => t + 1) // the arc guide follows a type-on-path text's new nudge
  }

  // Garment image shown for a given zone + color. The managed mockup (product_template_mockups) wins for
  // EVERY zone — front/back included — so the customer sees the managed image AND the print box, which was
  // drawn on that same mockup, lands exactly on it (display frame == the frame the box was drawn on). Front/
  // back fall back to the Shopify product photo (then the other side, then the featured image); extra zones
  // (sleeves/hat) are managed-only. Mirrors PrintAreaEditor's managed-first rule. NOTE: drives only the
  // background <img> + the preview composite — never the cut file (vector artwork), so it can't move a print.
  const zoneGarmentUrl = (zone: string, color: string, colorMap: Record<string, { front: string; back: string }>): string => {
    const managed = zoneMockupMapRef.current[normalizeColorKey(color)]?.[zone]
    // Display-size WebP via Supabase's transform endpoint (≈60–105 KB instead of the 1.2 MB 2000-px PNG) — the
    // stage shows it at ≤ 850 px, and the preview composite is 680×850, so nothing needs the full-res file (D-3).
    if (managed) return displayMockupUrl(managed)
    const imgs = getColorImages(color, colorMap)
    if (zone === 'front') return imgs?.front || imgs?.back || firstImageUrlRef.current || ''
    if (zone === 'back') return imgs?.back || imgs?.front || firstImageUrlRef.current || ''
    return firstImageUrlRef.current || ''
  }

  // Foreground overlay (layered mockups) for a zone×color, or '' if none. Admin-managed only — no fallback.
  const zoneOverlayUrl = (zone: string, color: string): string =>
    displayMockupUrl(zoneOverlayMapRef.current[normalizeColorKey(color)]?.[zone] || '')

  // ── Default ink follows the garment (pre-launch review D-25/D-26, Denise 2026-11-30) ─────────────────
  // New text / thread / N&N placeholders default to the palette's White on a dark garment and its Black
  // otherwise — until the customer picks a color themselves (then their pick sticks for the session).
  // Placed objects are never recolored retroactively: this only moves the DEFAULT for the next thing added.
  // Garment hex: the template color, else the legacy map, else the swatch — same chain as the cut-lens hint.
  const garmentHexFor = (color: string) => templateColors[color]?.hex || COLOR_HEX_MAP[color] || shirtHex
  const garmentIsDark = (color: string = selectedColor) => isDarkHex(garmentHexFor(color))
  const textColorTouchedRef = useRef(false)
  const pickTextColor = useCallback((v: Parameters<typeof setTextColor>[0]) => { textColorTouchedRef.current = true; setTextColor(v) }, [])
  useEffect(() => {
    if (textColorTouchedRef.current || !dbColors.length) return
    if (fabricCanvasRef.current?.getActiveObject()) return // a selected object's own fill is mirrored into textColor — leave it
    const hex = defaultInk(dbColors, garmentIsDark())
    if (hex) setTextColor(hex)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedColor, dbColors, templateColors, shirtHex])

  const handleColorSelect = useCallback((color: string) => {
    markDirty()
    setSelectedColor(color)
    setShirtHex(COLOR_HEX_MAP[color] || '#888')
    setQuantities((productSizes.length ? productSizes : SIZES).reduce((acc, s) => ({ ...acc, [s]: 0 }), {}))
    // Managed mockup wins for every zone (front/back too), reading the NEW color directly from the map;
    // the reactive sync backstops if the mockup map is still mid-load. See zoneGarmentUrl.
    const url = zoneGarmentUrl(shirtView, color, colorImageMap)
    if (url && shirtImgRef.current) shirtImgRef.current.src = url
    if (product) {
      const match = product.variants.edges.find(({ node }) =>
        node.selectedOptions.some(o => o.name === 'Color' && o.value === color)
      )
      if (match) setSelectedVariant(match.node)
    }
  }, [product, colorImageMap, shirtView])

  const isSizeAvailable = useCallback((size: string) => {
    if (!product || !selectedColor) return false
    return product.variants.edges.some(({ node }) =>
      node.availableForSale &&
      node.selectedOptions.some(o => o.name === 'Color' && o.value === selectedColor) &&
      node.selectedOptions.some(o => o.name === 'Size' && o.value === size)
    )
  }, [product, selectedColor])

  const colors = product?.options.find(o => o.name === 'Color')?.values || []

  // Headless curved-text bake: rasterize the arc (renderCurvedArc — the SAME pixel code the slider
  // path uses, now shared) then wrap it in a stamped, placed, print-area-constrained FabricImage. No
  // active-object / React-state reads — the curve slider effect calls it for the selected object; the
  // D2 re-fit path calls it per _isCurvedText object to re-curve onto the target garment.
  const bakeCurvedArc = async (
    rawText: string,
    p: { curveAmount: number; fontSize: number; fontFamily: string; fill: string; bold: boolean; italic: boolean; charSpacing?: number; path?: { p0: Pt; control: Pt; p2: Pt }; uppercase?: boolean; nudge?: Pt },
    left: number, top: number,
    bounds: { left: number; top: number; right: number; bottom: number } | null,
    angle: number = 0, // carry the source object's rotation through the re-bake (E2 / D2 re-fit) — else a rotated curved text snaps back to horizontal
  ): Promise<any> => {
    // Uppercase is a DISPLAY transform (like plain text): bake the upper-cased glyphs but keep _originalText
    // RAW so the words can still be re-typed / toggled back. _curveUppercase persists the toggle state.
    // Baked at CURVE_BAKE_DENSITY× (crisp on Retina) and shown at 1/density, so the on-canvas size is the
    // same as a 1× bake. _curveDensity rides with the object so the resize re-bake + the cut engine can
    // tell "customer size" from "bake scale".
    const D = CURVE_BAKE_DENSITY
    const { dataUrl, width: bmpW, height: bmpH, offsetX, offsetY } = renderCurvedArc(p.uppercase ? rawText.toUpperCase() : rawText, p, undefined, D) // p.path (Z-hp) → glyphs follow the drawn path; else the degrees arc
    const { FabricImage } = await import('fabric')
    const img: any = await FabricImage.fromURL(dataUrl)
    // PATH model: the raster reports its crop origin in canvas px, so the image is placed EXACTLY where the
    // glyphs were rendered — every baseline on the arc, which is also the dotted guide (Denise, 2026-12-02:
    // "make the text sit on the guide line"). That spot is stamped as _curveAnchor; the caller's left/top (a drop
    // center for the degrees model) and any rotation are ignored. A re-bake passes the object's current NUDGE
    // (center − anchor, see nudgeOf) so re-wording / recoloring keeps where the customer dragged it.
    // DEGREES model: centered at left/top as before.
    const onPath = !!p.path
    const anchor = onPath ? { x: offsetX + bmpW / (2 * D), y: offsetY + bmpH / (2 * D) } : null
    const nudge = anchor && p.nudge ? p.nudge : { x: 0, y: 0 }
    img.set({
      left: anchor ? anchor.x + nudge.x : left, top: anchor ? anchor.y + nudge.y : top,
      originX: 'center', originY: 'center', scaleX: 1 / D, scaleY: 1 / D,
    })
    if (anchor) img._curveAnchor = anchor
    img._curveDensity = D
    if (angle && !onPath) { img.set({ angle }); img.setCoords() }
    img._isCurvedText = true
    img._originalText = rawText
    // Stamp the exact params this was baked with, so selecting the curved text reflects them and
    // adjusting re-bakes from its OWN font/size/color.
    img._curveAmount = p.curveAmount
    img._curveFontFamily = p.fontFamily
    img._curveFontSize = p.fontSize
    img._curveFill = p.fill
    img._curveBold = p.bold
    img._curveItalic = p.italic
    img._curveCharSpacing = p.charSpacing ?? 0
    img._curveUppercase = !!p.uppercase
    // Stamp the drawn path (Z-hp) so re-bakes AND the cut file follow the SAME curve. Absent for the
    // degrees model — left unset so nothing changes for today's hat-back / degrees curved text.
    if (p.path) img._curvePath = p.path
    // Keep the baked curved text inside the print area (Issue-2). Path text keeps its locked size (no fit-clamp)
    // but is still kept inside the box — the shift simply becomes part of its derived nudge, so the guide follows.
    if (bounds) {
      if (!onPath) {
        // Fit-clamp in CANVAS units (bitmap px ÷ density), then express the clamp on top of the bake scale.
        const maxScale = Math.min(
          (bounds.right - bounds.left) / ((img.width || 1) / D),
          (bounds.bottom - bounds.top) / ((img.height || 1) / D),
        )
        if (maxScale < 1) img.set({ scaleX: maxScale / D, scaleY: maxScale / D })
      }
      constrainObject(img, bounds)
    }
    return img
  }

  // ── Arc zones (was "Hat-Back Auto-Curve", Z-hat-2) ──────────────────────────────────────────────
  // Text in an ARC ZONE (a zone whose active-method print area has a drawn arc or a non-zero degrees value —
  // see arcZonesRef) is ALWAYS a curved image on the template's arc; font + thread color stay the customer's.
  // Since 2026-12-02 every arc-zone text is TYPE-ON-PATH — the drawn arc, or a path computed from the degrees
  // value (arcPathFor) — with its BASELINE on that path, so the letters and the dotted guide are one curve
  // (Denise: "make the text sit on the guide line"). The customer may NUDGE it: the guide and the cut follow
  // (nudge = image center − _curveAnchor, derived — see nudgeOf / arcGuideFor; "attached to the arch, but nudgeable"). A zone WITHOUT an arc configured
  // (e.g. a Print hat back) is a normal rectangular area: straight text, free size, box shown (2026-12-02).
  // POSITIVE = frown ∩ over the cap opening (verified on a real cap — the engine's "curve-up" is a frown).
  const HAT_BACK_DEFAULT_CURVE = 45 // safety fallback only: an arc zone always has degrees or a drawn path.
  // Type-on-path text renders at ONE fixed height (the arc controls placement/curvature, not size), so it
  // reads consistently regardless of the size slider (which is locked in arc zones). Long text shrinks to
  // fit the path; short text sits centered at this size. Tunable; per-zone override is a small follow-up.
  const HAT_ARC_FONT_PX = 40
  // The active-method print-area ROW for a zone (front/back keep their own snap refs; other zones share a map).
  const arcSnap = (zone: string): any =>
    zone === 'front' ? printAreaFrontSnapRef.current : zone === 'back' ? printAreaBackSnapRef.current : extraZonePrintAreaSnapRef.current[zone]
  const arcCurve = (zone: string = shirtViewRef.current): number => {
    const c = (arcSnap(zone) as { curve_degrees?: number | null } | null | undefined)?.curve_degrees
    return c == null || c === 0 ? HAT_BACK_DEFAULT_CURVE : c
  }
  const isArcZone = (zone: string = shirtViewRef.current) => arcZonesRef.current.has(zone)
  // Type-on-path (Z-hp-5): the zone's ADMIN-DRAWN arc, converted from mockup natural-px into the
  // 680×850 canvas via the SAME objectFit:contain transform the print box uses (mockupPxToCanvas), returned
  // as {p0,control,p2}. Null when no arc was drawn → the caller falls back to the arcCurve() degrees model.
  const arcPath = (zone: string = shirtViewRef.current): { p0: Pt; control: Pt; p2: Pt } | null => {
    const snap = arcSnap(zone) as
      { curve_path?: { p0?: Pt; peak?: Pt; p2?: Pt } | null; mockup_natural_w?: number | null; mockup_natural_h?: number | null } | undefined
    if (!hasDrawnArc(snap)) return null
    const cp = snap!.curve_path as { p0: Pt; peak: Pt; p2: Pt }
    const nat = mockupNaturalRef.current
    const nw = snap?.mockup_natural_w || nat?.w || 0
    const nh = snap?.mockup_natural_h || nat?.h || 0
    if (!nw || !nh) return null
    const p0 = mockupPxToCanvas(cp.p0, nw, nh)
    const p2 = mockupPxToCanvas(cp.p2, nw, nh)
    const peak = mockupPxToCanvas(cp.peak, nw, nh)
    return { p0, control: bezierControlFromPeak(p0, peak, p2), p2 }
  }
  // The zone's print box (%): front/back from the pair ref, every other zone from the extra map.
  const zoneBoxPct = (zone: string): PrintAreaPct | null | undefined =>
    zone === 'front' ? printAreaDataRef.current?.front : zone === 'back' ? printAreaDataRef.current?.back : extraZonePrintAreaRef.current[zone]
  // The PATH an arc zone's text follows: the admin-drawn arc, else a quadratic computed from the degrees value
  // (centered in the box, ~80% of its width — degreesArcGuide). Degrees-only zones used to bake on the circular
  // degrees model with a separately fitted guide; now BOTH kinds are type-on-path, so the dotted guide and the
  // letters' baseline are the same curve by construction (Denise, 2026-12-02). Null off arc zones, or before the
  // box is known (the degrees model stays the spawn fallback for that instant).
  const arcPathFor = (zone: string = shirtViewRef.current): { p0: Pt; control: Pt; p2: Pt } | null => {
    if (!arcZonesRef.current.has(zone)) return null
    const drawn = arcPath(zone)
    if (drawn) return drawn
    const pct = zoneBoxPct(zone)
    return pct ? degreesArcGuide(boxFromPct(pct), arcCurve(zone), 0.8) : null
  }
  // A type-on-path text's nudge: how far the customer dragged it off the spot where the bake sits ON the arc.
  // Derived from the object (center − _curveAnchor), never stored, so a clamp or a re-bake can't leave it stale.
  // Legacy objects without an anchor read as un-nudged.
  const nudgeOf = (o: any): Pt => curveNudge(o?.getCenterPoint?.(), o?._curveAnchor)
  // The dotted guide = the path the zone's text is baked along, shifted by that text's nudge, so the line travels
  // with the letters (mid-drag it is shifted imperatively — see object:moving). It is a DOM overlay on the stage
  // (CanvasStage), never a canvas object, so no export / preview / cart image carries it.
  const arcGuideFor = (zone: string): { p0: Pt; control: Pt; p2: Pt } | null => {
    const base = arcPathFor(zone)
    if (!base) return null
    const live = zone === shirtViewRef.current ? fabricCanvasRef.current : null
    const o = live?.getObjects().find((x: any) => x._isCurvedText && x._curvePath) as any
    const n = o ? nudgeOf(o) : { x: 0, y: 0 }
    arcGuideRenderedNudgeRef.current = n
    return shiftPath(base, n)
  }
  // Lock an arc-zone curved image's SIZE + rotation (auto-fit owns those). #3: the text is locked to the arc, so
  // the bold default selection box misreads as "free-transform" — minimize it (no handles, faint dashed border)
  // so the dotted guide + the text are the visual story.
  const HAT_BACK_LOCK = {
    lockScalingX: true, lockScalingY: true, lockRotation: true, hasControls: false,
    borderColor: 'rgba(0,0,0,0.35)', borderDashArray: [3, 3], borderScaleFactor: 1,
  }
  // Movement stays FREE (Denise, 2026-12-02: "attached to the arch … but nudgeable"): the guide and the cut follow
  // the nudge (nudgeOf), so the letters never leave their line even when the customer moves the line.
  const applyHatBackLock = (img: any) => { img.set(HAT_BACK_LOCK); img.setCoords?.() }

  // Re-bake any CURVED text whose baked font isn't in `valid` to `fallback`, on the current canvas AND the
  // non-current front/back ref (with mid-bake view-change guards). Shared by BOTH method-convert directions:
  // a baked font lives in the PIXELS, so unlike plain text it can't reflow — it must be re-baked. E2 fixed
  // this for embroidery→print; this shared helper also drives print→embroidery (arc text on a hat kept its
  // print font on convert — Denise). Re-locks a hat-back re-bake (size/position preserved).
  const recurveCurvedToValidFont = async (valid: Set<string>, fallback: string) => {
    const canvas = fabricCanvasRef.current
    if (!canvas || !fallback) return
    const needsRecurve = (o: any) => o?._isCurvedText && o._curveFontFamily && !valid.has(String(o._curveFontFamily))
    const recurveWithFont = (o: any, bounds: { left: number; top: number; right: number; bottom: number } | null) =>
      bakeCurvedArc(
        String(o._originalText || ''),
        { curveAmount: Number(o._curveAmount) || 0, fontSize: Number(o._curveFontSize) || 36, fontFamily: fallback, fill: String(o._curveFill || '#000000'), bold: !!o._curveBold, italic: !!o._curveItalic, charSpacing: Number(o._curveCharSpacing) || 0, path: o._curvePath, nudge: nudgeOf(o), uppercase: !!o._curveUppercase },
        o.left, o.top, bounds, Number(o.angle) || 0,
      )
    const view0 = shirtViewRef.current
    const curLTRB = getPrintAreaBounds()
    const otherIsBack = view0 !== 'back'
    const otherRef = otherIsBack ? backObjectsRef : frontObjectsRef
    const otherPct = otherIsBack ? printAreaDataRef.current?.back : printAreaDataRef.current?.front
    const otherLTRB = otherPct ? (() => { const bx = boxFromPct(otherPct); return { left: bx.left, top: bx.top, right: bx.left + bx.width, bottom: bx.top + bx.height } })() : null
    for (const o of [...canvas.getObjects()]) {
      if (!needsRecurve(o)) continue
      const rebaked = await recurveWithFont(o, curLTRB)
      if (shirtViewRef.current !== view0 || !canvas.contains(o)) continue
      canvas.remove(o); canvas.add(rebaked)
      if (isArcZone()) applyHatBackLock(rebaked)
    }
    if (shirtViewRef.current !== view0) return
    const arr = otherRef.current
    for (let i = 0; i < arr.length; i++) {
      if (!needsRecurve(arr[i])) continue
      const rebaked = await recurveWithFont(arr[i], otherLTRB)
      if (shirtViewRef.current !== view0) return
      arr[i] = rebaked
    }
  }

  // D2 port follow-ups: after refitSide has re-projected a side's geometry onto the target box, run the
  // DOM-coupled refinements per object (the pure engine can't): curved text re-curves at the scaled
  // size, plain text re-wraps to the new box width from _originalText (re-applying uppercase) and
  // constrains, images/clipart just constrain. N&N placeholders are skipped — applyStackLayout
  // regenerates their geometry from the target print box on its own. Front side only (live canvas).
  const refitFollowups = async (objs: any[], scale: number, targetLTRB: { left: number; top: number; right: number; bottom: number } | null) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
    for (const obj of objs) {
      if (obj[NN_ROLE_PROP]) continue // applyStackLayout owns N&N geometry on the target box
      if (obj._isCurvedText) {
        const p = rebakeCurveParams(Number(obj._curveFontSize) || 36, Number(obj._curveAmount) || 0, scale)
        const rebaked = await bakeCurvedArc(
          String(obj._originalText || ''),
          { curveAmount: p.curveAmount, fontSize: p.curveFontSize, fontFamily: String(obj._curveFontFamily || 'Impact'), fill: String(obj._curveFill || '#000000'), bold: !!obj._curveBold, italic: !!obj._curveItalic, charSpacing: Number(obj._curveCharSpacing) || 0, path: obj._curvePath, nudge: nudgeOf(obj), uppercase: !!obj._curveUppercase },
          obj.left, obj.top, targetLTRB, Number(obj.angle) || 0,
        )
        canvas.remove(obj); canvas.add(rebaked)
      } else if (obj.type === 'i-text' || obj.type === 'textbox') {
        const raw = String(obj._originalText || obj.text || '')
        const { text, fontSize } = reWrapText(raw, Number(obj.fontSize) || 36, obj.fontFamily, obj.fontWeight === 'bold', obj.fontStyle === 'italic', Number(obj.charSpacing) || 0, typeof obj.lineHeight === 'number' ? obj.lineHeight : 1.2, undefined, Math.round(Number(obj.angle) || 0) === 90)
        const wasUpper = raw !== '' && norm(String(obj.text || '')) === norm(raw.toUpperCase()) && norm(String(obj.text || '')) !== norm(raw)
        obj.set({ text: wasUpper ? text.toUpperCase() : text, fontSize })
        if (targetLTRB) constrainObject(obj, targetLTRB)
      } else if (targetLTRB) {
        constrainObject(obj, targetLTRB)
      }
    }
    canvas.renderAll()
  }

  // Headless variant of refitFollowups for the BACK during a D2 port: the SAME per-object refinements
  // (curved re-bake, plain-text re-wrap, image constrain) but against the OFF-canvas back ref array using
  // the back box from printAreaDataRef % (no DOM overlay). So a ported design's back is fully re-fit for
  // the preview / order / auto-draft even if the customer never flips to it (P2/P3). Curved re-bake
  // REPLACES the object → returns the new array; N&N is re-stacked by the caller (layoutStackInto).
  const refitBackFollowups = async (objs: any[], scale: number, backLTRB: { left: number; top: number; right: number; bottom: number } | null): Promise<any[]> => {
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
    const box = backLTRB ? { maxWidth: (backLTRB.right - backLTRB.left) * 0.92, maxHeight: (backLTRB.bottom - backLTRB.top) * 0.92 } : undefined
    const out: any[] = []
    for (const obj of objs) {
      if (obj[NN_ROLE_PROP]) { out.push(obj); continue } // caller re-stacks N&N
      if (obj._isCurvedText) {
        const p = rebakeCurveParams(Number(obj._curveFontSize) || 36, Number(obj._curveAmount) || 0, scale)
        const rebaked = await bakeCurvedArc(
          String(obj._originalText || ''),
          { curveAmount: p.curveAmount, fontSize: p.curveFontSize, fontFamily: String(obj._curveFontFamily || 'Impact'), fill: String(obj._curveFill || '#000000'), bold: !!obj._curveBold, italic: !!obj._curveItalic, charSpacing: Number(obj._curveCharSpacing) || 0, path: obj._curvePath, nudge: nudgeOf(obj), uppercase: !!obj._curveUppercase },
          obj.left, obj.top, backLTRB, Number(obj.angle) || 0,
        )
        out.push(rebaked)
      } else if (obj.type === 'i-text' || obj.type === 'textbox') {
        const raw = String(obj._originalText || obj.text || '')
        const { text, fontSize } = reWrapText(raw, Number(obj.fontSize) || 36, obj.fontFamily, obj.fontWeight === 'bold', obj.fontStyle === 'italic', Number(obj.charSpacing) || 0, typeof obj.lineHeight === 'number' ? obj.lineHeight : 1.2, box, Math.round(Number(obj.angle) || 0) === 90)
        const wasUpper = raw !== '' && norm(String(obj.text || '')) === norm(raw.toUpperCase()) && norm(String(obj.text || '')) !== norm(raw)
        obj.set({ text: wasUpper ? text.toUpperCase() : text, fontSize })
        if (backLTRB) constrainObject(obj, backLTRB)
        out.push(obj)
      } else {
        if (backLTRB) constrainObject(obj, backLTRB)
        out.push(obj)
      }
    }
    return out
  }

  // Curved text is a baked raster, so a manual corner-drag scales the BITMAP → pixelation. When a
  // resize gesture settles (object:modified), re-render the arc at the new size so it stays crisp —
  // the same rebakeCurveParams + bakeCurvedArc the curve slider and the D2 port already use. Reuses
  // the slider's swap guards (curveTokenRef drops a stale re-bake from rapid resizes; curveBakingRef
  // suppresses the panel churn on re-select). Rotation is carried across (bakeCurvedArc omits angle);
  // a non-uniform side-handle drag collapses to scaleX — curved arcs are always fixed-aspect anyway.
  const rebakeCurvedOnResize = async (obj: any) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    // Corner drags keep aspect (scaleX==scaleY); a side-handle drag distorts one axis. Either way an
    // arc is fixed-aspect, so re-bake at the LARGER extent and reset to uniform scale.
    // The object's Fabric scale includes 1/_curveDensity; the customer's size change is scale × density.
    const k = effectiveCurvedScale(Math.max(obj.scaleX || 1, obj.scaleY || 1), Number(obj._curveDensity) || 1)
    const p = rebakeCurveParams(Number(obj._curveFontSize) || 36, Number(obj._curveAmount) || 0, k)
    const myToken = ++curveTokenRef.current
    const rebaked = await bakeCurvedArc(
      String(obj._originalText || ''),
      { curveAmount: p.curveAmount, fontSize: p.curveFontSize, fontFamily: String(obj._curveFontFamily || 'Impact'), fill: String(obj._curveFill || '#000000'), bold: !!obj._curveBold, italic: !!obj._curveItalic, charSpacing: Number(obj._curveCharSpacing) || 0, path: obj._curvePath, nudge: nudgeOf(obj) },
      obj.left, obj.top, getPrintAreaBounds(),
    )
    if (myToken !== curveTokenRef.current) return // superseded by a newer bake (rapid resize/slider)
    if (obj.angle) { rebaked.set({ angle: obj.angle }); rebaked.setCoords() }
    curveBakingRef.current = true
    canvas.add(rebaked)
    canvas.setActiveObject(rebaked)
    curveBakingRef.current = false
    if (obj !== rebaked) canvas.remove(obj)
    lastActiveObjectRef.current = rebaked
    _activeObj = rebaked
    canvas.renderAll()
    void refreshEmbLookRef.current() // re-apply the embroidery look to the re-baked curved image
    markDirty()
  }

  // Re-render curved text when curveAmount (or the baked font/size/color) changes.
  // Bug #1 fix: this used to rasterize + remove/add + re-select on EVERY slider
  // tick, so dragging shook the tool. Now the bake is COALESCED to one per
  // animation frame (still live — the curve follows the slider ~60fps), a token
  // DROPS any bake superseded before its async decode finishes, the old object is
  // kept until the new one is ready then SWAPPED (no remove→gap→add flash), and
  // the re-bake's re-selection is flagged so the panel doesn't reflect every frame.
  useEffect(() => {
    if (reflectingRef.current) return  // mirror-on-select sets curve=0; don't re-curve
    const canvas = fabricCanvasRef.current
    if (!canvas) return

    // Snapshot the values THIS bake uses (closure over this render's state).
    // Hat-back is curved-only: a 0 here (e.g. from a stray reflect) must never straighten it — force the
    // template arc. Everywhere else uses the real curveAmount.
    const cAmount = (isArcZone() && curveAmount === 0) ? arcCurve() : curveAmount
    const cFont = selectedFont, cSize = fontSize
    const cFill = textColor, cBold = isBold, cItalic = isItalic

    const doBake = async () => {
      const active = canvas.getActiveObject()
      if (!active) return
      const rawText = (active as any)._originalText || (active as any).text || ''
      if (!rawText) return
      // The arc renderer lays every character along a single arc, so a newline
      // would collapse — the slider is disabled for multi-line text; this backstops.
      if (cAmount !== 0 && rawText.includes('\n')) return

      const spawnX = (active as any).left || 280
      const spawnY = (active as any).top || 350
      const myToken = ++curveTokenRef.current
      const old = active

      // Swap `old` → `next` in place: add the new object, re-select it (flagged so
      // the panel doesn't churn), THEN remove the old one — no empty frame.
      const swap = (next: any) => {
        curveBakingRef.current = true
        canvas.add(next)
        canvas.setActiveObject(next)
        curveBakingRef.current = false
        if (old && old !== next) canvas.remove(old)
        lastActiveObjectRef.current = next
        _activeObj = next
        canvas.renderAll()
        void refreshEmbLookRef.current() // re-apply the embroidery look to the swapped-in curved image / IText
      }

      // curve === 0 → back to an editable IText. A type-on-path text (Z-hp) is NOT straightened by the
      // degrees slider — its curvature is the drawn path, so it stays curved and re-bakes along that path
      // below. (Every arc-zone text carries one since 2026-12-02: drawn, or computed from the degrees value.)
      if (cAmount === 0 && !(active as any)._curvePath) {
        if (!(active as any)._isCurvedText) return  // already plain — nothing to do
        const { IText } = await import('fabric')
        if (myToken !== curveTokenRef.current) return  // superseded by a newer bake
        const { text: wrappedText, fontSize: autoFontSize } = reWrapText(rawText, cSize, cFont, cBold, cItalic, letterSpacing * 10)
        const textObj = new IText(isUppercase ? wrappedText.toUpperCase() : wrappedText, {
          left: spawnX, top: spawnY,
          fontFamily: cFont, fontSize: autoFontSize,
          fill: cFill, fontWeight: cBold ? 'bold' : 'normal',
          fontStyle: cItalic ? 'italic' : 'normal',
          textAlign: textAlign, charSpacing: letterSpacing * 10, lineHeight: lineHeight,
          originX: 'center', originY: 'center',
        })
        ;(textObj as any)._originalText = rawText
        swap(textObj)
        return
      }

      // curve !== 0 → bake the arc to a stamped image via the shared headless renderer (renderCurvedArc
      // inside bakeCurvedArc is the exact pixel code that used to live here).
      const img = await bakeCurvedArc(
        rawText,
        { curveAmount: cAmount, fontSize: (active as any)._curvePath ? HAT_ARC_FONT_PX : cSize, fontFamily: cFont, fill: cFill, bold: cBold, italic: cItalic, charSpacing: letterSpacing * 10, path: (active as any)._curvePath, nudge: nudgeOf(active), uppercase: isUppercase },
        spawnX, spawnY, getPrintAreaBounds(),
      )
      if (myToken !== curveTokenRef.current) return  // superseded while baking/decoding
      swap(img)
      if (isArcZone()) applyHatBackLock(img) // re-lock after a hat-back re-bake — position preserved (no re-center)
    }

    // Coalesce to one bake per animation frame; the cleanup cancels a not-yet-fired
    // frame, so rapid slider ticks collapse to a single bake of the latest value.
    if (curveRafRef.current != null) cancelAnimationFrame(curveRafRef.current)
    curveRafRef.current = requestAnimationFrame(() => { curveRafRef.current = null; void doBake() })
    return () => {
      if (curveRafRef.current != null) { cancelAnimationFrame(curveRafRef.current); curveRafRef.current = null }
    }
  }, [curveAmount, fontSize, selectedFont, textColor, isBold, isItalic, isUppercase, letterSpacing, curveTextTick])

  // Clears the pull-on-select guard. Declared AFTER every push/dirty/curve
  // effect above, so on the batched mirror commit it flushes last — the guarded
  // effects have already bailed, and the next real knob change (guard false)
  // pushes normally. Runs every commit; idempotent when the guard is already off.
  useEffect(() => { reflectingRef.current = false })

  // `boxOverride` (canvas-px maxWidth/maxHeight) lets this run HEADLESS — used to re-wrap the BACK side
  // during a D2 port before its overlay is mounted (P2/P3). Without it, it measures the live DOM overlay.
  const reWrapText = (text: string, targetFontSize: number, fontFamily: string, bold: boolean, italic: boolean, charSpacing: number = 0, lineHeightFactor: number = 1.2, boxOverride?: { maxWidth: number; maxHeight: number }, vertical: boolean = false): { text: string; fontSize: number } => {
    let maxWidth: number, maxHeight: number
    if (boxOverride) {
      maxWidth = boxOverride.maxWidth
      maxHeight = boxOverride.maxHeight
    } else {
      const canvasEl = canvasRef.current
      const overlay = document.querySelector('[data-print-area]') as HTMLElement
      if (!overlay || !canvasEl) return { text, fontSize: targetFontSize }
      const canvasRect = canvasEl.getBoundingClientRect()
      const overlayRect = overlay.getBoundingClientRect()
      const scaleX = CANVAS_W / canvasRect.width
      maxWidth = overlayRect.width * scaleX * 0.92
      maxHeight = overlayRect.height * (CANVAS_H / canvasRect.height) * 0.92
    }
    // Vertical text is the SAME wrap rotated 90°: a line runs along the box's HEIGHT and the lines stack
    // across its WIDTH. Swap the limits so wrapping/shrinking use the right axis — otherwise a tall-narrow
    // sleeve box wraps to its NARROW width, shattering into many lines that then overflow when rotated.
    if (vertical) { const tmp = maxWidth; maxWidth = maxHeight; maxHeight = tmp }

    const tmpCanvas = document.createElement('canvas')
    const tmpCtx = tmpCanvas.getContext('2d')!
    const fontWeight = bold ? 'bold' : 'normal'
    const fontStyle = italic ? 'italic' : 'normal'

    const measureWidth = (t: string, size: number) => {
      tmpCtx.font = `${fontStyle} ${fontWeight} ${size}px ${fontFamily}`
      // Add letter-spacing (Fabric charSpacing is 1/1000 em) so the shrink-to-fit
      // shrinks the font for wide spacing instead of letting it overflow the box.
      return tmpCtx.measureText(t).width + (charSpacing / 1000) * size * t.length
    }

    // A newline here is an INTENTIONAL break the customer typed (Enter in the
    // box) and must survive: each break starts a paragraph, and each paragraph
    // wraps within itself. Collapsing them was the old behaviour, and it's why
    // Enter used to lay a doomed break that vanished on the next re-wrap.
    const paragraphs = text.split('\n').map(p => p.replace(/\s+/g, ' ').trim())
    const words = paragraphs.flatMap(p => p.split(' ')).filter(Boolean)

    // VERTICAL: don't auto-wrap — each paragraph is ONE column reading down the box; SHRINK the font to
    // fit rather than shattering into extra columns (Denise). maxWidth is the box HEIGHT (swapped above)
    // = a line's length down the box; maxHeight is the box WIDTH = the column stack. Intentional Enter
    // breaks still make separate columns. Same "shrink cleanly, don't shatter" philosophy as horizontal.
    if (vertical) {
      let size = targetFontSize
      const longestLine = (s: number) => paragraphs.reduce((m, p) => Math.max(m, measureWidth(p, s)), 0)
      while (size > 8 && (longestLine(size) > maxWidth || paragraphs.length * size * lineHeightFactor > maxHeight)) size -= 1
      return { text: paragraphs.join('\n'), fontSize: size }
    }

    let autoFontSize = targetFontSize

    // Reduce font size until the longest single word fits (a word can't break)
    while (autoFontSize > 8 && words.length) {
      const longestWord = words.reduce((a, b) =>
        measureWidth(a, autoFontSize) > measureWidth(b, autoFontSize) ? a : b
      )
      if (measureWidth(longestWord, autoFontSize) <= maxWidth) break
      autoFontSize -= 1
    }

    // Build wrapped lines, paragraph by paragraph
    const buildLines = (size: number) => {
      const lines: string[] = []
      paragraphs.forEach(paragraph => {
        if (!paragraph) {
          lines.push('') // a deliberate blank line
          return
        }
        let currentLine = ''
        paragraph.split(' ').forEach(word => {
          const testLine = currentLine ? currentLine + ' ' + word : word
          if (measureWidth(testLine, size) > maxWidth && currentLine) {
            lines.push(currentLine)
            currentLine = word
          } else {
            currentLine = testLine
          }
        })
        if (currentLine) lines.push(currentLine)
      })
      return lines
    }

    // Reduce font size until all lines fit vertically
    let lines = buildLines(autoFontSize)
    while (autoFontSize > 8 && lines.length * autoFontSize * lineHeightFactor > maxHeight) {
      autoFontSize -= 1
      lines = buildLines(autoFontSize)
    }

    return { text: lines.join('\n'), fontSize: autoFontSize }
  }

  const getPrintAreaBounds = () => {
    const canvasEl = canvasRef.current
    const overlay = document.querySelector('[data-print-area]') as HTMLElement
    if (!overlay || !canvasEl) return null
    const canvasRect = canvasEl.getBoundingClientRect()
    const overlayRect = overlay.getBoundingClientRect()
    const scaleX = CANVAS_W / canvasRect.width
    const scaleY = CANVAS_H / canvasRect.height
    return {
      left: (overlayRect.left - canvasRect.left) * scaleX,
      top: (overlayRect.top - canvasRect.top) * scaleY,
      right: (overlayRect.right - canvasRect.left) * scaleX,
      bottom: (overlayRect.bottom - canvasRect.top) * scaleY,
    }
  }

  // Low-resolution check for a RASTER upload. Tier 1: the file itself is tiny (longest side < 300px).
  // Tier 2: effective DPI at the PLACED size = source px ÷ placed inches, where placed inches come from
  // the same canvas-px→inch mapping the cut engine uses (placed px / print-box px × print-area inches;
  // inches from product_template_print_areas.width_in/height_in, side-specific). Returns the tailored
  // message or null. Skips vector clipart, curved-text bakes, and N&N placeholders. Never blocks — this
  // only drives a panel nudge. `obj.width` is the CURRENT element's natural px (post crop / bg-removal,
  // which correctly lowers the DPI).
  const lowResMessageFor = (obj: any): string | null => {
    if (!obj || obj.type !== 'image') return null
    // Uploads ONLY (N2). The low-res warning judges CUSTOMER-supplied art; library art — clipart AND
    // decals, whether SVG or RASTER — is curated and print-ready, so it must never trip it. Requiring
    // `_uploadSrc` (an inclusion guard) is airtight: raster clipart is `type:image`, `_isSvg:false`, no
    // `_uploadSrc`, and the old exclusion-only guard let it through.
    if (!obj._uploadSrc) return null
    if (obj._isSvg || obj._isVectorUpload || obj._isCurvedText || obj[NN_ROLE_PROP]) return null
    const srcW = Number(obj.width) || 0, srcH = Number(obj.height) || 0
    // Placed inches from the live print box (px) + its physical inches. If the box/inches aren't
    // available the placed-DPI check is skipped, but the tiny-FILE (Tier 1) check still fires. Read the
    // side from the REF — this runs from mount-time canvas handlers where `shirtView` state is stale.
    const bounds = getPrintAreaBounds()
    const snap = shirtViewRef.current === 'back' ? printAreaBackSnapRef.current : printAreaFrontSnapRef.current
    const boxW = bounds ? bounds.right - bounds.left : 0, boxH = bounds ? bounds.bottom - bounds.top : 0
    const placedInW = placedInches(obj.getScaledWidth?.() || 0, boxW, Number(snap?.width_in) || 0)
    const placedInH = placedInches(obj.getScaledHeight?.() || 0, boxH, Number(snap?.height_in) || 0)
    const tier = lowResTier(srcW, srcH, placedInW, placedInH)
    return tier === 'small' ? t('upload.lowres_small', LOWRES_MSG_SMALL) : tier === 'placed' ? t('upload.lowres_placed', LOWRES_MSG_PLACED) : null
  }
  // "Preview at print size" payload for a selected object, or null if not previewable. Same gate as the
  // low-res warning (raster UPLOAD only — not clipart/decals/vectors/curved/N&N), PLUS a known physical
  // placement (placed inches > 0): without the print-area inches we can't render at true print scale, so
  // the button simply doesn't appear (honest — same products the Tier-2 DPI check already skips). Read
  // the side from the REF (mount-time canvas handlers see stale `shirtView` state), mirroring lowResMessageFor.
  const printPreviewDataFor = (obj: any): PrintPreviewData | null => {
    if (!obj || obj.type !== 'image' || !obj._uploadSrc) return null
    if (obj._isSvg || obj._isVectorUpload || obj._isCurvedText || obj[NN_ROLE_PROP]) return null
    const srcW = Number(obj.width) || 0, srcH = Number(obj.height) || 0
    if (!(srcW > 0) || !(srcH > 0)) return null
    const bounds = getPrintAreaBounds()
    const snap = shirtViewRef.current === 'back' ? printAreaBackSnapRef.current : printAreaFrontSnapRef.current
    const boxW = bounds ? bounds.right - bounds.left : 0, boxH = bounds ? bounds.bottom - bounds.top : 0
    const placedInW = placedInches(obj.getScaledWidth?.() || 0, boxW, Number(snap?.width_in) || 0)
    const placedInH = placedInches(obj.getScaledHeight?.() || 0, boxH, Number(snap?.height_in) || 0)
    if (!(placedInW > 0) || !(placedInH > 0)) return null
    // Dark-garment HINT for the cut-edge preview (Lens 2): a dark garment is almost always printed as a
    // cut transfer, so we lead with cut lines there. A hint only — cuttability itself is the real gate
    // (the trace), decided server-side. Best hex: the template color, else the legacy map, else the swatch.
    const garmentDark = garmentIsDark() // shared judgment (app/lib/ink.ts) — same weights/threshold as before
    return {
      src: String(obj._uploadSrc), srcW, srcH, placedInW, placedInH,
      dpi: effectiveDpi(srcW, srcH, placedInW, placedInH),
      tier: lowResTier(srcW, srcH, placedInW, placedInH),
      garmentDark,
      // Cut-edge preview (Lens 2) only when the previewed bytes ARE the bench's cut source. Converted
      // AI/PSD/PDF (and re-added edited rasters) cut from a different original, so suppress it there.
      cutEligible: !obj._cutFromDifferentSource,
    }
  }
  // The selected text's size on the garment, in inches (D-20): placed canvas px ÷ print-box px × the box's
  // physical inches — the same math as the low-res warning and the bench. null when the template carries no
  // inches (legacy metafield products) — the panel then shows nothing rather than a guess.
  const textInchesFor = (obj: any): { w: number; h: number } | null => {
    if (!obj || !(obj.type === 'i-text' || obj.type === 'textbox' || obj._isCurvedText)) return null
    const bounds = getPrintAreaBounds()
    const snap = shirtViewRef.current === 'back' ? printAreaBackSnapRef.current : printAreaFrontSnapRef.current
    if (!bounds || !snap) return null
    const w = placedInches(obj.getScaledWidth?.() || 0, bounds.right - bounds.left, Number(snap.width_in) || 0)
    const h = placedInches(obj.getScaledHeight?.() || 0, bounds.bottom - bounds.top, Number(snap.height_in) || 0)
    return w > 0 && h > 0 ? { w, h } : null
  }
  // "Wrapped to fit" cue (D-19): reWrapText breaks a line the customer never typed when the text is too wide
  // for the print box (then shrinks). Compare the rendered lines with the typed paragraphs.
  const wrapNoteFor = (obj: any): string | null => {
    if (!obj || !(obj.type === 'i-text' || obj.type === 'textbox')) return null
    const lines = String(obj.text || '').split('\n').length
    const paragraphs = String(obj._originalText || '').split('\n').length
    if (lines <= paragraphs) return null
    return format(t('designer.text.wrap_note', 'Wrapped to {lines} lines to fit the print area — press Enter where you want your own line breaks, or make the text smaller.'), { lines: String(lines) })
  }
  // Single writer for the selection-driven panel cues. refreshLowRes(null) clears them all (used on deselect).
  const refreshLowRes = (obj: any) => {
    setLowResWarning(lowResMessageFor(obj))
    setPrintPreviewAvailable(printPreviewDataFor(obj) != null)
    setTextInches(textInchesFor(obj))
    setWrapNote(wrapNoteFor(obj))
  }
  // Re-derive the text cues after every knob / typing change — declared AFTER the push effects, so it runs
  // once they have re-wrapped the selected text in the same commit.
  useEffect(() => {
    const active = fabricCanvasRef.current?.getActiveObject()
    if (!active) return
    setTextInches(textInchesFor(active))
    setWrapNote(wrapNoteFor(active))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontSize, selectedFont, isBold, isItalic, isUppercase, letterSpacing, lineHeight, textDirection, textInput, canvasObjectCount])
  // Open the modal from the panel button — recompute from the LIVE active object so the placed size is
  // current (it may have been resized since the last refresh).
  const openPrintSizePreview = () => {
    const d = printPreviewDataFor(fabricCanvasRef.current?.getActiveObject())
    if (d) setPrintPreview(d)
  }

  // THE single enforcement point for the print-area contract.
  //
  // Two separate mechanisms keep text in the box and both are required:
  // reWrapText controls SIZE (font size + line breaks), constrainObject controls
  // POSITION. Doing only the first is how text ended up correctly sized but
  // still sticking out of the box — every text mutation goes through here.
  const fitAndConstrain = (obj: any) => {
    const canvas = fabricCanvasRef.current
    if (!canvas || !obj) return
    // Legacy/restored objects predate _originalText: seed it flattened, since
    // they were authored before intentional breaks existed.
    if (obj._originalText == null) {
      obj._originalText = (obj.text || '').replace(/\n/g, ' ').trim()
    }
    // NOTE: no newline-stripping here — _originalText now carries the
    // customer's intentional breaks and reWrapText preserves them.
    const raw: string = obj._originalText || ''
    if (raw.trim()) {
      const base = isUppercaseRef.current ? raw.toUpperCase() : raw
      const { text, fontSize: fitted } = reWrapText(
        base,
        fontSizeRef.current,
        obj.fontFamily,
        obj.fontWeight === 'bold',
        obj.fontStyle === 'italic',
        obj.charSpacing || 0,
        typeof obj.lineHeight === 'number' ? obj.lineHeight : 1.2,
        undefined,
        Math.round(obj.angle || 0) === 90, // vertical text is rotated 90° — wrap along the box height
      )
      obj.set({ text, fontSize: fitted })
    }
    const bounds = getPrintAreaBounds()
    if (bounds) constrainObject(obj, bounds)
    canvas.renderAll()
  }

  // Recolor selected SVG clipart
  const recolorSvg = (hex: string) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const obj = canvas.getActiveObject() as any
    if (!obj || !obj._isSvg) return
    obj._currentColor = hex
    // For FabricImage SVGs, we tint using filters
    import('fabric').then(({ filters }) => {
      obj.filters = [new filters.BlendColor({ color: hex, mode: 'tint', alpha: 1 })]
      obj.applyFilters()
      canvas.renderAll()
      // In embroidery mode the thread color follows the chosen clip-art color — re-apply the look so the
      // satin thread re-tints to `hex` (the overlay bakes its ink at apply time). No-op in print mode.
      if (printMethod === 'embroidery') void refreshEmbroideryLook()
    })
  }


  // The box is bound to the selected text, so its value tells us whether the
  // design is stacked — which the curve renderer can't represent.
  const textIsMultiline = textInput.includes('\n')

  // "+ Add another text" — deselect and hand the caret to the box, so the next
  // keystroke spawns a fresh text. The box is the typing surface, so starting a
  // new element is just "clear the box and focus it"; no empty object is created
  // until there's actually something to show.
  const startNewText = () => {
    const canvas = fabricCanvasRef.current
    if (canvas) {
      canvas.discardActiveObject()
      canvas.renderAll()
    }
    setTextInput('')
    setSelectedTextPreview('')
    setSelectedObjectType(null); refreshLowRes(null)
    textInputRef.current?.focus()
  }

  // ── Web-font measurement correctness ───────────────────────────────────────
  // A custom/web font (Google `display=swap` or a local @font-face) is measured by Fabric the moment
  // a text object is created — but if the font file hasn't downloaded yet, Fabric measures the
  // FALLBACK glyphs and CACHES those widths. The real font then swaps in on render, so the cached
  // bounding box disagrees with what's drawn: dead space beside the text, or text spilling past its
  // box. Everything positioned off those bounds — centering, condense-to-fit, the Phase-4 cut files —
  // inherits the error. Fabric's own remedy: wait for the font, drop the stale widths, re-measure.
  const ensureFontLoaded = async (family?: string) => {
    if (!family || typeof document === 'undefined' || !document.fonts?.load) return
    const primary = family.split(',')[0].trim().replace(/^["']|["']$/g, '')
    if (!primary) return
    try {
      await Promise.all([
        document.fonts.load(`16px "${primary}"`),
        document.fonts.load(`700 16px "${primary}"`), // bold face measures separately
      ])
    } catch { /* unknown/local family the browser can't resolve — nothing to wait on */ }
  }

  // Pre-load every font a set of saved objects uses (restore paths). No-op for fonts already loaded.
  const ensureFontsFor = async (lists: unknown[]) => {
    await Promise.all(fontFamiliesInObjects(lists).map(f => ensureFontLoaded(f)))
  }

  // Re-measure the given text objects in place after their fonts are guaranteed loaded. Clears
  // Fabric's char-width cache (the documented step) so initDimensions() recomputes from the real
  // glyphs. Skips non-text and objects being edited (would disrupt the caret). Renders once.
  const remeasureTextObjects = async (objs: any[], families: string[]) => {
    await Promise.all(families.filter(Boolean).map(f => ensureFontLoaded(f)))
    const { cache } = await import('fabric')
    cache.clearFontCache()
    objs.forEach(o => {
      if (!o || o.isEditing || typeof o.initDimensions !== 'function') return
      o.initDimensions()
      o.setCoords?.()
    })
    fabricCanvasRef.current?.requestRenderAll()
  }

  // Names & Numbers placeholders: a stamped IText the roster substitutes at print time (name ->
  // each player's name, number -> their number). One of each — re-select the existing one rather
  // than duplicating. Selecting it routes to the Text panel so it can be styled like any text.
  // Snap every placeholder on the CURRENT side to its canonical jersey position + size for the current
  // composition. THE single source of truth for stack geometry — called on add/remove, side switch,
  // box change, and restore, so old (movable-regime) designs conform on reopen too. Never runs during
  // preview (which owns the substituted text/scaleX). Style (font/color) is untouched.
  // Position + size a set of N&N placeholders as the locked jersey stack within an explicit box.
  // PURE geometry (jerseyStackLayout is box-derived, not measurement-derived) and no canvas/DOM read,
  // so it works on OFF-CANVAS objects too — the back side during a D2 port, whose print-area overlay
  // isn't mounted yet. The live-canvas applyStackLayout below delegates here.
  const layoutStackInto = (placeholders: any[], box: { left: number; top: number; right: number; bottom: number }) => {
    if (!placeholders.length) return
    const present = placeholders.map(o => o[NN_ROLE_PROP] as NnRole)
    const layout = jerseyStackLayout(present, box)
    placeholders.forEach(o => {
      const spot = layout[o[NN_ROLE_PROP] as NnRole]
      if (!spot) return
      // Re-assert lock + non-editable here too, so designs saved under the old movable regime conform
      // (locked + canonical) the moment they're viewed, without a migration.
      o.set({ left: spot.left, top: spot.top, fontSize: spot.fontSize, scaleX: 1, scaleY: 1, angle: 0, originX: 'center', originY: 'center', editable: false, ...NN_TEXT_METRICS, ...NN_LOCK_PROPS })
      o.initDimensions?.()
      o.setCoords?.()
    })
  }

  const applyStackLayout = () => {
    const canvas = fabricCanvasRef.current
    if (!canvas || nnPreviewRef.current !== null) return
    const b = getPrintAreaBounds()
    if (!b) return
    layoutStackInto((canvas.getObjects() as any[]).filter(o => o[NN_ROLE_PROP]), b)
    canvas.requestRenderAll()
  }

  const addPlaceholder = async (role: NnRole) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const existing = (canvas.getObjects() as any[]).find(o => o[NN_ROLE_PROP] === role)
    if (existing) { canvas.setActiveObject(existing); canvas.renderAll(); return }
    const { IText } = await import('fabric')
    const b = getPrintAreaBounds()
    if (!b) {
      // No print box => nowhere to place the stack. This is why N&N looked "not usable" on a product
      // whose template/print-area didn't load. Surface it instead of silently doing nothing.
      console.warn('[nn] Add field ignored — no print area for this product/side.', { printArea: !!printArea, shirtView, hasBackImages })
      return
    }
    const sample = role === 'name' ? 'NAME' : role === 'title' ? 'TITLE' : '00'
    // Font + color DEFAULT-MATCH an existing field (jerseys want one look); SIZE + POSITION are
    // canonical/locked — applyStackLayout arranges the whole stack right after this add. Sibling may
    // be on the other side, so look across both refs.
    const sibling = [...canvas.getObjects(), ...allZoneObjs()]
      .find((o: any) => o && o[NN_ROLE_PROP] && o[NN_ROLE_PROP] !== role)
    const font = sibling?.fontFamily ?? selectedFont
    const fill = sibling?.fill ?? textColor
    const t: any = new IText(sample, {
      left: b.left + (b.right - b.left) / 2, top: b.top + (b.bottom - b.top) / 2,
      originX: 'center', originY: 'center', textAlign: 'center',
      fontFamily: font, fill,
      ...NN_TEXT_METRICS, // hug the glyphs (single-line box ignores lineHeight — see NN_TEXT_METRICS)
      editable: false,   // the value fills in per roster row — never typed on the canvas
      ...NN_LOCK_PROPS,   // no move/resize/rotate — geometry is canonical
    })
    t[NN_ROLE_PROP] = role
    t._originalText = sample
    canvas.add(t)
    applyStackLayout()   // position + size the full stack for the new composition
    canvas.setActiveObject(t)
    canvas.renderAll()
    markDirty()
    // Correct the box once the font is really loaded (it may have measured a fallback just now).
    void remeasureTextObjects([t], [font])
  }
  const addNameField = () => addPlaceholder('name')
  const addNumberField = () => addPlaceholder('number')
  const addTitleField = () => addPlaceholder('title')

  // Re-apply the canonical stack whenever the composition, side, or print box changes (covers add,
  // remove via any delete path, side swap, product load, and restore). Cheap + idempotent.
  useEffect(() => {
    applyStackLayout()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasObjectCount, shirtView, printArea])

  // ── Live roster preview ────────────────────────────────────────────────────
  // Substitute one roster entry onto the placeholders, fit each to its box (keep the styled height,
  // condense width — condensedScaleX), and remember the sample so exit restores it exactly. Purely
  // visual: guarded everywhere a save/side-swap could otherwise capture the substituted text.
  const rosterContentEntries = () => roster.filter(entryHasContent)

  const applyNnPreview = (i: number) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const entries = rosterContentEntries()
    if (!entries.length) return
    const idx = ((i % entries.length) + entries.length) % entries.length
    const entry = entries[idx]
    const b = getPrintAreaBounds()
    const saved = nnPreviewSavedRef.current
    canvas.getObjects().forEach((o: any) => {
      const role = o[NN_ROLE_PROP] as NnRole | undefined
      if (role !== 'name' && role !== 'number' && role !== 'title') return
      if (!saved.has(o)) saved.set(o, { text: o.text, scaleX: o.scaleX ?? 1 })
      const base = saved.get(o)!
      const value = rosterValue(entry, role) || ' ' // uppercased for name/title
      o.set({ text: value, scaleX: base.scaleX })
      o.initDimensions?.() // force width recompute so the fit measures the substituted string
      if (b) o.scaleX = condensedScaleX(o.width, (b.right - b.left) * 0.96, base.scaleX)
      o.setCoords?.()
    })
    canvas.discardActiveObject()
    canvas.renderAll()
    nnPreviewRef.current = idx
    setNnPreviewIndex(idx)
  }

  const enterNnPreview = async () => {
    if (!rosterContentEntries().length) return
    // Guarantee the placeholders' fonts are loaded + the cache is clean before the condense-fit
    // measures widths — otherwise a fallback measurement would let a long value spill the box.
    const canvas = fabricCanvasRef.current
    const fams = canvas ? (canvas.getObjects() as any[]).filter(o => o[NN_ROLE_PROP]).map(o => o.fontFamily) : []
    await Promise.all(Array.from(new Set(fams)).map(f => ensureFontLoaded(f)))
    const { cache } = await import('fabric')
    cache.clearFontCache()
    applyNnPreview(0)
  }
  const stepNnPreview = (delta: number) => { if (nnPreviewRef.current !== null) applyNnPreview(nnPreviewRef.current + delta) }

  // Restore the sample text + base scaleX on every previewed placeholder. Idempotent — safe to call
  // from any guard (snapshot, side-swap, tab-away) even when no preview is active.
  const exitNnPreview = () => {
    const canvas = fabricCanvasRef.current
    const saved = nnPreviewSavedRef.current
    if (canvas && saved.size) {
      canvas.getObjects().forEach((o: any) => {
        const s = saved.get(o)
        if (!s) return
        o.set({ text: s.text, scaleX: s.scaleX })
        o.initDimensions?.()
        o.setCoords?.()
      })
      canvas.renderAll()
    }
    saved.clear()
    nnPreviewRef.current = null
    setNnPreviewIndex(null)
  }

  // Front/Back toggle, shared by the two stage buttons AND the N&N auto-show-back effect. Saves the
  // current side's objects into its ref, loads the target side's objects, and swaps the shirt image +
  // print area. Exits any live preview first so a substitution can't be swapped into the other side.
  const switchView = (target: string) => {
    if (shirtView === target) return
    exitNnPreview()
    const canvas = fabricCanvasRef.current
    if (canvas) {
      setZoneObjs(shirtView, canvas.getObjects().map((o: any) => o)) // save the live zone into its slot
      canvas.clear()
      zoneObjs(target).forEach((o: any) => canvas.add(o))            // load the target zone
      canvas.renderAll()
    }
    setShirtView(target)
    const src = zoneGarmentUrl(target, selectedColor, colorImageMap)
    if (src && shirtImgRef.current) shirtImgRef.current.src = src
    const pa = target === 'front' ? printAreaDataRef.current?.front
      : target === 'back' ? printAreaDataRef.current?.back
      : extraZonePrintAreaRef.current[target]
    if (pa) { setPrintArea(pa); window.dispatchEvent(new Event('printAreaChanged')) }
  }

  // D2 lazy back-refit: consume the pending back re-fit the first time the customer flips to Back.
  // Runs AFTER switchView has swapped the back objects onto the live canvas and repositioned the
  // print-area overlay, so getPrintAreaBounds() (which reads that overlay) returns the BACK box.
  // Guarded by isRestoringRef so the auto-draft writer can't snapshot the mid-refine canvas.
  useEffect(() => {
    if (shirtView !== 'back' || backRefitPendingRef.current === null) return
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const bounds = getPrintAreaBounds()
    if (!bounds) return // overlay not laid out yet — a later render re-runs this effect
    const scale = backRefitPendingRef.current
    backRefitPendingRef.current = null
    isRestoringRef.current = true
    ;(async () => {
      try {
        await refitFollowups(canvas.getObjects() as any[], scale, bounds)
        applyStackLayout() // re-stack any N&N placeholders now living on the back onto its box
      } finally {
        backObjectsRef.current = canvas.getObjects().map((o: any) => o)
        isRestoringRef.current = false
        markDirty()
      }
    })()
  }, [shirtView, printArea]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the garment IMAGE in agreement with the current side + color. switchView sets it imperatively,
  // but an EFFECT-triggered flip (the N&N auto-show-back below) can run while colorImageMap/selectedColor
  // are still populating from an async product load — a stale closure that flipped the VIEW to Back while
  // the image stayed on Front (Bug 3, surfaced porting an N&N-on-back design). This reactive sync is the
  // backstop: whenever side/color/map settle, the image is re-derived from the CURRENT values, so the
  // image can never disagree with the buttons regardless of how the flip was triggered.
  useEffect(() => {
    // Zone-aware + managed-first: managed mockup wins for every zone, front/back fall back to the Shopify
    // image. Without a zone-aware source this backstop clobbered a sleeve view with the FRONT image.
    const url = zoneGarmentUrl(shirtView, selectedColor, colorImageMap)
    if (url && shirtImgRef.current) shirtImgRef.current.src = url
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shirtView, selectedColor, colorImageMap])

  // Arc zones (Z-hat-2): Fabric doesn't serialize lock* props, so a restored arc-zone curved text comes back
  // draggable. Re-lock any curved text whenever an ARC zone is shown (lock only — no re-center, so multiple
  // placements keep their saved positions). A zone without an arc is left alone: its curved text is ordinary.
  useEffect(() => {
    if (!arcZones.has(shirtView)) return
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    let touched = false
    canvas.getObjects().forEach((o: any) => { if (o._isCurvedText) { applyHatBackLock(o); touched = true } }) // re-pins path text too
    if (touched) canvas.renderAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shirtView, arcZones])

  // N&N auto-open-on-back lives in the tab-CLICK handler (handleSelectTab), NOT a [activeTab] effect —
  // an effect fires on every entry into the tab (re-yanking a deliberate flip to Front) and also on the
  // selection-driven activeTab→names that clicking a front placeholder causes. The click-handler + one-
  // shot ref confines it to a real user "open the Names tool" action, once per session.

  // Leaving the Names tab must drop the preview (its controls unmount, but the substituted text
  // would otherwise stay on the canvas). Side-swap and every save path guard synchronously at their
  // own call sites (a React effect runs too late — the swap reads getObjects() first).
  useEffect(() => {
    if (nnPreviewIndex !== null && activeTab !== 'names') exitNnPreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  // If the roster loses all content or the placeholders are removed mid-preview, the strip (with its
  // "Done" button) unmounts — so auto-exit here, or the substituted text would be stranded on the
  // canvas with no way back to the sample.
  useEffect(() => {
    const stillValid = (nnFields.name || nnFields.number || nnFields.title) && roster.some(entryHasContent)
    if (nnPreviewIndex !== null && !stillValid) exitNnPreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, nnFields, nnPreviewIndex])

  // Keep the panel's "Name field ✓ / Number field ✓" indicators in sync — across BOTH sides. A
  // placeholder often lives on the back (auto-show-back), which sits in backObjectsRef, not the live
  // canvas; checking only the live canvas would show "Add Name field" after an Edit restore even
  // though the field exists on the back. shirtView is a dep so the counts refresh on a side swap.
  useEffect(() => {
    const c = fabricCanvasRef.current
    if (!c) return
    const all = [...(c.getObjects() as any[]), ...allZoneObjs()]
    setNnFields({
      name: all.some(o => o[NN_ROLE_PROP] === 'name'),
      number: all.some(o => o[NN_ROLE_PROP] === 'number'),
      title: all.some(o => o[NN_ROLE_PROP] === 'title'),
    })
  }, [canvasObjectCount, shirtView])

  // Rail = "add a NEW one." Selection drives the panel while something's picked,
  // so switching rail category means "leave edit mode": drop the selection
  // (selection:cleared resets selectedObjectType → the panel shows the chosen
  // category's ADD surface) and set the tab.
  const handleSelectTab = (tab: 'text' | 'upload' | 'clipart' | 'names' | 'layers') => {
    const canvas = fabricCanvasRef.current
    if (canvas) {
      canvas.discardActiveObject()
      canvas.renderAll()
    }
    setActiveTab(tab)
    // N&N's most likely home is the BACK — on the FIRST explicit open of the Names tool this session,
    // land on the back side. One-shot (autoShownBackForNamesRef) so a later deliberate flip to Front is
    // respected and re-opening the tab never yanks back; living in this click handler (not a bare
    // activeTab effect) means a selection-driven activeTab→names — e.g. clicking a front placeholder —
    // can't trigger it. Only when the product has a back to design.
    if (tab === 'names' && !autoShownBackForNamesRef.current
        && shirtViewRef.current !== 'back'
        && (printAreaDataRef.current?.back || backObjectsRef.current.length > 0)) {
      autoShownBackForNamesRef.current = true
      switchView('back')
    }
  }

  // Print/Embroidery toggle (embroidery mode). Changing the method re-swaps fonts/colors/pricing/print
  // area (via the printMethod effects) and hides/shows print-only tools. Step 3 wraps this with a
  // warn+convert guard when the switch would strip incompatible content (uploads, print-only text).
  // Any exception inside the switch used to abort it INVISIBLY (the highlight stayed on the old method with
  // no message) — D-16. Fail loudly instead; the inner function is the original body.
  const handleMethodSwitch = (m: string) => {
    try { handleMethodSwitchInner(m) }
    catch (e) {
      console.error('[designer] method switch failed', e)
      notify(t('notify.method_switch_failed', "Couldn't switch the method — please try again."))
    }
  }
  const handleMethodSwitchInner = (m: string) => {
    if (!m || m === printMethod) return
    userToggledMethodRef.current = true // an in-flight product load must not clobber this choice
    const canvas = fabricCanvasRef.current
    const all = canvas
      ? [...canvas.getObjects(), ...allZoneObjs()]
      : allZoneObjs()

    const isUpload = (o: any) => !!o?._uploadSrc
    const isClipart = (o: any) => typeof o?._isSvg === 'boolean' && !o?._uploadSrc // library art (not an upload)
    const isText = (o: any) => o && (o.type === 'i-text' || o.type === 'textbox') && !o[NN_ROLE_PROP]
    // Does a placed art carry into the target method `m`?
    //   • uploads are Print-only (the Upload tool is hidden in embroidery);
    //   • library art carries its own _supportedMethods stamp — KEEP it if the new method is in there
    //     (so dual-method clipart survives Print↔Embroidery). Legacy art with no stamp = Print-only.
    //   • text (and everything else) always survives.
    const artSurvives = (o: any) => {
      if (isUpload(o)) return m === 'screen_print'
      if (isClipart(o)) {
        const methods = (o as any)._supportedMethods
        return Array.isArray(methods) ? methods.includes(m) : m === 'screen_print'
      }
      return true
    }

    const toRemove = all.filter((o: any) => (isUpload(o) || isClipart(o)) && !artSurvives(o))
    const uploadsRemoved = toRemove.filter(isUpload).length
    const clipartRemoved = toRemove.filter(isClipart).length
    // Zones the TARGET method doesn't offer (e.g. Back on a front-only embroidery tee, or a print-only
    // sleeve): content on one must be removed, with a warning — never silently carried into a method that
    // has no print area for it (which would still price, capture, and cut it). The active zone's objects
    // are live on the canvas; every other zone reads its ref.
    const targetZones = computeZones(m)
    const zoneObjsNow = (z: string): any[] => (z === shirtView ? (canvas?.getObjects() || []) : zoneObjs(z))
    const droppedWithContent = zones.filter(z => !targetZones.includes(z) && zoneObjsNow(z).length > 0)

    // Restyle/reconcile only text that SURVIVES the switch: text that lives only on a dropped zone (e.g.
    // back-only text on a front-only embroidery tee) is being REMOVED, so the confirm must not promise to
    // restyle it and pendingEmbConvert must not run a no-op on it.
    const hasSurvivingText = zones.some(z => targetZones.includes(z) && zoneObjsNow(z).some(isText))
    const willRestyleText = m === 'embroidery' && hasSurvivingText

    if (toRemove.length || willRestyleText || droppedWithContent.length) {
      const removeLabel = [
        uploadsRemoved && t('notify.switch_remove_uploads', 'uploaded images'),
        clipartRemoved && format(t('notify.switch_remove_art', "art that isn't available for {method}"), { method: tMethod(m) }),
        droppedWithContent.length && format(t('notify.switch_remove_zones', '{zones} design (not available for {method})'), { zones: droppedWithContent.map(customerZoneLabel).join(' and '), method: tMethod(m) }),
      ].filter(Boolean).join(' and ')
      const bits = [
        removeLabel && format(t('notify.switch_remove_prefix', 'remove your {items}'), { items: removeLabel }),
        willRestyleText && t('notify.switch_restyle_text', 'set your text to an embroidery font + thread color'),
      ].filter(Boolean)
      if (bits.length && !window.confirm(format(t('notify.method_switch_confirm', 'Switching to {method} will {actions}. Continue?'), { method: tMethod(m), actions: bits.join(' and ') }))) return
      if (toRemove.length) {
        const rm = new Set(toRemove)
        toRemove.forEach((o: any) => canvas?.remove(o))
        frontObjectsRef.current = frontObjectsRef.current.filter((o: any) => !rm.has(o))
        backObjectsRef.current = backObjectsRef.current.filter((o: any) => !rm.has(o))
        markDirty() // the removal is a design change even when there's no text to restyle (#autodraft)
      }
      // Clear every dropped zone's content. For the zone currently on screen, empty the LIVE canvas first,
      // so the switchView below (which saves the live canvas into its slot) can't resurrect it; then drop
      // every dropped zone's ref slot.
      if (droppedWithContent.length) {
        if (droppedWithContent.includes(shirtView) && canvas) canvas.getObjects().slice().forEach((o: any) => canvas.remove(o))
        droppedWithContent.forEach(z => setZoneObjs(z, []))
        markDirty()
      }
      if (willRestyleText) pendingEmbConvertRef.current = true // text re-styled once embroidery config loads
    }
    // If the current view is a zone the target method drops, land back on Front. Any content there was
    // cleared above, so switchView saves an empty canvas into the dropped slot (no resurrection).
    if (!targetZones.includes(shirtView) && shirtView !== 'front') switchView('front')
    // Reverse: switching to a PRINT method flags the reconcile effect to reset any embroidery-only font
    // (cut-outliner-incompatible) back to the print default once the print font list loads. Silent (a
    // repair, only invalid fonts), so no confirm — unlike the forward restyle which is a visible change.
    if (m !== 'embroidery' && hasSurvivingText) pendingPrintReconcileRef.current = true
    // Land on a still-visible tool (Upload/Names are hidden in embroidery).
    if (m === 'embroidery' && HIDDEN_FOR_EMBROIDERY.includes(activeTab)) setActiveTab('text')

    canvas?.discardActiveObject(); canvas?.renderAll()
    refreshLowRes(null)
    setPrintMethod(m)
  }

  // Mobile band tab tap: switch tool AND open the band; tapping the ALREADY-active
  // tab closes it (back to just the icon strip, shirt at full size).
  const bandSelectTab = (tab: 'text' | 'upload' | 'clipart' | 'names' | 'layers') => {
    if (bandOpen && activeTab === tab) { setBandOpen(false); return }
    handleSelectTab(tab)
    setBandOpen(true)
  }

  // Clear All — one shared handler for desktop (in-stage) and mobile (the ☰ menu),
  // so both give the same clean slate: discard selection, empty the canvas, collapse
  // the mobile band. The canvas going empty re-shows the "Let's build it" greeting on
  // both layouts (canvasObjectCount → 0). setBandOpen is a no-op on desktop.
  const handleClearAll = () => {
    if (!confirm(t('notify.clear_all_confirm'))) return
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    canvas.discardActiveObject()
    canvas.clear()
    canvas.renderAll()
    // Clear All must leave NOTHING behind — including the OFF-screen side's snapshot and the
    // N&N roster. Otherwise a ghost placeholder / stale roster rides into the next saved order
    // (silently turning it into an N&N order + a phantom print charge). (broken #2)
    frontObjectsRef.current = []
    backObjectsRef.current = []
    extraZoneObjectsRef.current = {} // N7: also wipe sleeve/hat zones — Clear All clears EVERY zone, not just the visible side
    autoShownBackForNamesRef.current = false // a fresh design may re-auto-open on Back for N&N
    setRoster([])
    setNnFields({ name: false, number: false, title: false })
    clearAutodraft()
    setBandOpen(false)
  }

  // Put a new text on the shirt from the box's first keystroke. Deliberately
  // does NOT enter Fabric's edit mode: the caret stays in the box, which is what
  // makes live wrapping safe — we can re-wrap obj.text freely because we never
  // touch the DOM input's caret.
  const spawnTextFromBox = async () => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const { IText } = await import('fabric')
    // Typed and deleted again before the import resolved — spawning now would
    // leave an invisible empty object that still counts as design content.
    if (!pendingTextRef.current.trim()) return
    const bounds = getPrintAreaBounds()
    // Hat-back (Z-hat-2): text is ALWAYS a curved image at the template arc, centered + locked in the box
    // — never a straight IText. The stamped _curveAmount makes re-select + re-word self-consistent after.
    if (isArcZone()) {
      // Type-on-path: the drawn arc, or the path computed from the degrees value (arcPathFor) — bakeCurvedArc
      // places the image ON that path itself. The box center below is only the drop point for the degrees-model
      // fallback (no box known yet); curveAmount is ignored by the renderer when a path is present.
      const arc = arcPathFor()
      const cx = bounds ? (bounds.left + bounds.right) / 2 : 280
      const cy = bounds ? (bounds.top + bounds.bottom) / 2 : 378
      const img = await bakeCurvedArc(
        pendingTextRef.current.replace(/\n/g, ' '),
        { curveAmount: arc ? 0 : arcCurve(), fontSize: arc ? HAT_ARC_FONT_PX : fontSize, fontFamily: selectedFont, fill: textColor, bold: isBold, italic: isItalic, charSpacing: letterSpacing * 10, path: arc ?? undefined, uppercase: isUppercase },
        cx, cy, bounds,
      )
      if (!img) return
      applyHatBackLock(img) // size/rotation locked; placed ON the arc by bakeCurvedArc (path) or centered (degrees fallback); nudgeable
      // Hat-back is SINGLE-TEXT (v1): clear any existing text in this zone so a fresh spawn REPLACES it
      // instead of stacking a second curved image.
      canvas.getObjects().filter((o: any) => o !== img && (o._isCurvedText || o.type === 'i-text' || o.type === 'textbox')).forEach((o: any) => canvas.remove(o))
      canvas.add(img)
      canvas.setActiveObject(img)
      lastActiveObjectRef.current = img
      _activeObj = img
      setSelectedObjectType('text')
      void refreshEmbLookRef.current()
      return
    }
    const textObj = new IText('', {
      left: bounds ? (bounds.left + bounds.right) / 2 : 280,
      top: bounds ? (bounds.top + bounds.bottom) / 2 : 378,
      fontFamily: selectedFont,
      fontSize,
      fill: textColor,
      fontWeight: isBold ? 'bold' : 'normal',
      fontStyle: isItalic ? 'italic' : 'normal',
      textAlign: textAlign,
      charSpacing: letterSpacing * 10,
      lineHeight: lineHeight,
      angle: textDirection === 'vertical' ? 90 : 0,
      originX: 'center',
      originY: 'center',
      // Edited via the box only — see the mouse:dblclick handler.
      editable: false,
    })
    // Use the latest keystroke, not the one that triggered the spawn — the
    // dynamic import gives fast typists time to get ahead of us.
    ;(textObj as any)._originalText = pendingTextRef.current
    canvas.add(textObj)
    canvas.setActiveObject(textObj)
    lastActiveObjectRef.current = textObj
    _activeObj = textObj
    setSelectedObjectType('text')
    fitAndConstrain(textObj)
  }

  // The "Your Text" box drives the shirt. With a text selected it edits it; with
  // nothing selected the first keystroke spawns one. Either way the shirt
  // updates on every keystroke — wrapped and inside the print area.
  const handleTextInputChange = (value: string) => {
    if (isArcZone()) value = value.replace(/\n/g, ' ') // hat-back is single-line — collapse any newline
    markDirty()
    setTextInput(value)
    setSelectedTextPreview(value.trim())
    pendingTextRef.current = value

    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const active = canvas.getActiveObject() as any

    // Curved text is a baked image, not an editable i-text — re-word it IN PLACE by re-baking the arc
    // from the new words (reusing the curve effect via curveTextTick), instead of spawning a new straight
    // text. Curve is single-line, so newlines collapse to spaces. Emptying the box removes it (as usual).
    if (active && active._isCurvedText) {
      const words = value.replace(/\n/g, ' ')
      active._originalText = words
      if (!words.trim()) {
        canvas.remove(active)
        setSelectedObjectType(null); refreshLowRes(null); setSelectedTextPreview('')
        canvas.renderAll()
        return
      }
      setCurveTextTick(t => t + 1)
      return
    }

    const isText = active && (active.type === 'i-text' || active.type === 'textbox')

    if (!isText) {
      // Nothing selected: first real keystroke puts a text on the shirt. The
      // guard stops fast typing from racing the async import into duplicates.
      if (!value.trim() || spawningRef.current) return
      spawningRef.current = true
      void spawnTextFromBox().finally(() => { spawningRef.current = false })
      return
    }

    active._originalText = value
    // Emptying the box removes the text — the box IS the text, so leaving the
    // old words on the shirt (or an invisible empty object that still counts as
    // design content) would both be wrong. Typing again spawns a fresh one.
    if (!value.trim()) {
      canvas.remove(active)
      setSelectedObjectType(null); refreshLowRes(null)
      setSelectedTextPreview('')
      canvas.renderAll()
      return
    }
    fitAndConstrain(active)
  }

  // Load the caller's "My Uploads" library once on mount. Server scopes it to
  // the Shopify customer (if logged in) or the anonymous session cookie.
  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const res = await fetch('/api/uploads', { credentials: 'include', cache: 'no-store' })
        if (res.ok) {
          const { uploads } = await res.json()
          if (active) setLibraryUploads(Array.isArray(uploads) ? uploads : [])
        }
      } catch { /* leave empty */ }
      if (active) setLibraryLoading(false)
    })()
    return () => { active = false }
  }, [])

  // Load the caller's saved designs. Server scopes to the Shopify customer (if
  // logged in) or the anonymous session cookie.
  const loadSavedDesigns = async () => {
    try {
      const res = await fetch('/api/designs', { credentials: 'include', cache: 'no-store' })
      if (res.ok) {
        const { designs } = await res.json()
        setSavedDesigns(Array.isArray(designs) ? designs : [])
      }
    } catch { /* leave as-is */ }
    setDesignsLoading(false)
  }

  useEffect(() => { void loadSavedDesigns() }, [])

  // Remove a library entry. The design_orders row is left intact, so any
  // restore link the customer already shared keeps working.
  const deleteSavedDesign = async (savedId: string) => {
    setSavedDesigns(prev => prev.filter(d => d.savedId !== savedId))
    try {
      await fetch(`/api/designs?id=${encodeURIComponent(savedId)}`, { method: 'DELETE', credentials: 'include' })
    } catch { /* already removed from UI */ }
  }

  // Open a saved design: a full navigation to the designer with ?restore=, which
  // is the same path the post-login rehydrate uses.
  const openSavedDesign = (d: SavedDesign) => {
    // Carry the SAME context every other entry path carries. This originally
    // passed only product_id + restore, so a design opened from the drawer lost
    // its title and variant — which is why those rows saved with an empty
    // product_title and showed blank in the admin order view.
    const params = new URLSearchParams()
    if (d.productId) params.set('product_id', d.productId)
    if (d.variantId) params.set('variant_id', d.variantId)
    if (d.productTitle) params.set('title', d.productTitle)
    if (d.unitPrice != null) params.set('price', String(Math.round(d.unitPrice * 100)))
    params.set('restore', d.designId)
    allowNextLeave() // the draft row holds the work — not a loss
    window.location.href = `/designer?${params.toString()}`
  }

  // D2 "Use on another product": re-open the saved design on a DIFFERENT garment and re-fit it.
  // Unlike openSavedDesign (which uses ?restore= → the draft path with no frozen print box), this
  // goes through ?design_id= → the design_orders row, which carries print_area_front/back — the
  // source box the re-fit projects FROM. product_id/title are the TARGET's; the target's variant +
  // price load from getProduct. refit=1 flips DesignerCanvas into the re-fit restore branch.
  const openSavedOnProduct = (d: SavedDesign, target: TemplateProduct) => {
    const bare = target.shopify_product_id.split('/').pop() || ''
    const params = new URLSearchParams()
    params.set('product_id', bare)
    params.set('design_id', d.designId)
    params.set('title', target.name)
    params.set('refit', '1')
    // Carry the design's color so the target lands on it when offered (else its first color).
    if (d.color) params.set('color', d.color)
    allowNextLeave() // the saved design re-opens on the target product — not a loss
    window.location.href = `/designer?${params.toString()}`
  }

  // Record a Cloudinary asset in the caller's library and prepend it to the
  // strip. Non-blocking on failure (the image still placed on the canvas).
  const persistUploadToLibrary = async (info: {
    url: string; publicId?: string; fileName: string; fileType?: string
    source: string; width?: number; height?: number
    originalUrl?: string; originalFormat?: string
  }) => {
    try {
      const res = await fetch('/api/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          cloudinaryUrl: info.url,
          cloudinaryPublicId: info.publicId,
          fileName: info.fileName,
          fileType: info.fileType,
          source: info.source,
          width: info.width,
          height: info.height,
          originalUrl: info.originalUrl,
          originalFormat: info.originalFormat,
        }),
      })
      if (!res.ok) return
      const { upload } = await res.json()
      if (upload) setLibraryUploads(prev => [upload, ...prev.filter(u => u.id !== upload.id)])
    } catch { /* non-blocking */ }
  }

  // Remove a library entry only — never the Cloudinary file (a saved design may
  // reference it). Optimistic; the server delete is scoped to the caller.
  const deleteLibraryUpload = async (id: string) => {
    setLibraryUploads(prev => prev.filter(u => u.id !== id))
    try {
      await fetch(`/api/uploads?id=${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' })
    } catch { /* already removed from UI */ }
  }

  // Re-add a library image to the canvas (and track it for the order so a reused
  // upload is included at cart-add, same as a fresh upload).
  const pickLibraryUpload = async (item: UploadItem) => {
    if (!fabricCanvas) return
    try {
      const { FabricImage } = await import('fabric')
      const img = await FabricImage.fromURL(item.url, { crossOrigin: 'anonymous' })
      ;(img as any)._uploadSrc = item.url
      ;(img as any)._uploadName = item.fileName // the customer's filename — Layers shows this, not the hosted name (D-35)
      // Same vector guard as a fresh upload — a re-added SVG must not draw a false low-res warning.
      if (item.fileType === 'image/svg+xml' || item.url.toLowerCase().split('?')[0].endsWith('.svg')) {
        (img as any)._isVectorUpload = true
      }
      // Cut-preview parity: a re-added item whose bench cut-source (originalUrl) differs from what we
      // preview (item.url) — a converted AI/PSD/PDF, or a re-added edited raster — must NOT show cut
      // lines that wouldn't match the produced cut. Suppress Lens 2 for it (Lens 1 still works).
      if (item.originalUrl && item.originalUrl !== item.url) {
        (img as any)._cutFromDifferentSource = true
      }
      await placeImageOnCanvas(img, fabricCanvas)
      markDirty()
      uploadedFilesRef.current = [
        ...uploadedFilesRef.current,
        {
          name: item.fileName, url: item.url, type: item.fileType || 'image',
          // Carry the source original forward so a re-added AI/PSD/PDF still delivers the real
          // file to the bench (not just the flattened PNG). Only set when the library row has one.
          ...(item.originalUrl ? { originalUrl: item.originalUrl, originalFormat: item.originalFormat ?? undefined } : {}),
        },
      ]
    } catch {
      notify(t('designer.upload_add_failed', 'Could not add that image. Please try again.'))
    }
  }

  // The rights box starts UNTICKED on purpose (D-27). An upload attempt before it is ticked used to do nothing at
  // all (disabled input, silent return); now it says why (amber notice) and the panels pulse the box (this tick).
  const [rightsHighlightTick, setRightsHighlightTick] = useState(0)
  const requestUploadRights = () => {
    notify(t('designer.upload.rights_needed', 'Please tick the "I own this artwork" box first — then you can upload.'))
    setRightsHighlightTick(n => n + 1)
  }
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !fabricCanvas) return
    if (!uploadRightsOkRef.current) { requestUploadRights(); try { e.target.value = '' } catch { /* synthetic event from a drop */ } return } // BETA #32(a) / D-27

    // Reject oversize BEFORE any upload attempt. Cloudinary rejects files over the plan
    // cap (MAX_UPLOAD_MB); that failure used to be silent (esp. PDFs — preview kept,
    // original lost). A clear message + the email valve means the customer knows
    // immediately and we never store an absent/damaged original.
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      const mb = (file.size / (1024 * 1024)).toFixed(1)
      notify(format(
        t('notify.file_too_large', "That file is {size} MB, but the largest we can upload here is {max} MB.\n\nPlease upload a smaller version — or email the original file to us at {email} and we'll add it to your order."),
        { size: mb, max: MAX_UPLOAD_MB, email: SUPPORT_EMAIL },
      ))
      e.target.value = ''
      return
    }

    markDirty()

    const ext = file.name.split('.').pop()?.toLowerCase() || ''

    // EPS is dropped from supported formats: Cloudinary disabled EPS transformation platform-wide
    // (security), so f_png would fail regardless of plan. Not advertised; if one still slips in
    // (e.g. drag-dropped), send the customer to the email valve instead of a broken upload.
    if (ext === 'eps') {
      notify(format(t('notify.eps_unsupported', "We can't process EPS files here — please email the file to us at {email} and we'll add it to your order."), { email: SUPPORT_EMAIL }))
      return
    }
    // AI/PSD (vector/layered → PNG rendition) and HEIC/HEIF (iPhone photos; Chrome and Android can't decode
    // them in the browser, Cloudinary can — D-32, 2026-11-30). Same delivery-time f_png transformation.
    const cloudinaryFormats = ['ai', 'psd', 'heic', 'heif']
    const isRasterConvert = ext === 'heic' || ext === 'heif'

    // AI, PSD, HEIC — upload to Cloudinary which converts them to PNG (a real wait -> show the spinner)
    if (cloudinaryFormats.includes(ext)) {
      setImageEditBusy(true)
      try {
        const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
        const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET
        const fd = new FormData()
        fd.append('file', file)
        fd.append('upload_preset', uploadPreset!)
        // AI/EPS use 'image' resource type, PSD also image
        // Request PNG delivery format via URL transformation
        const resourceType = ext === 'psd' ? 'image' : 'image'
        const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`, {
          method: 'POST',
          body: fd,
        })
        if (!res.ok) {
          const errData = await res.json()
          throw new Error(`Cloudinary: ${errData.error?.message || res.statusText}`)
        }
        const data = await res.json()
        // Cloudinary KEEPS the original: secure_url points at the uploaded .ai
        // itself, and /f_png/ is a delivery-time transformation, not a
        // destructive conversion. Record the original so the print shop can get
        // the vector — previously we kept only the PNG rendition.
        const originalUrl: string = data.secure_url
        // The rendition the canvas loads. AI/PSD → PNG (keeps transparency). HEIC/HEIF → JPEG with a 4000-px cap:
        // Denise's real iPhone test (2026-11-30) decoded a 2.9 MB HEIC into a 23 MB PNG and Cloudinary refused
        // the derived file with `x-cld-error: File size too large. Got 23088828. Maximum is 10485760` — the
        // plan's 10 MB limit on DERIVED images, nothing to do with the URL's extension. The same photo as JPEG
        // (q_auto:best, c_limit 4000) is 2.3 MB at full 3000×4000, so it fits with room for 48 MP phones.
        const renditionUrl = isRasterConvert
          ? originalUrl.replace('/upload/', '/upload/f_jpg,q_auto:best,c_limit,w_4000,h_4000/').replace(/\.(heic|heif)$/i, '.jpg')
          : originalUrl.replace('/upload/', '/upload/f_png/')
        const renditionType = isRasterConvert ? 'image/jpeg' : 'image/png'
        // Pre-flight the rendition so a Cloudinary refusal surfaces ITS reason (the X-Cld-Error header is
        // CORS-exposed) instead of Fabric's bare "Error loading <url>". A probe that can't run never blocks.
        try {
          const probe = await fetch(renditionUrl, { method: 'HEAD' })
          if (!probe.ok) throw new Error(probe.headers.get('x-cld-error') || `Cloudinary returned ${probe.status}`)
        } catch (probeErr) {
          if (probeErr instanceof Error && !/Failed to fetch|NetworkError|Load failed/i.test(probeErr.message)) throw probeErr
        }
        const { FabricImage } = await import('fabric')
        const img = await FabricImage.fromURL(renditionUrl, { crossOrigin: 'anonymous' })
        ;(img as any)._uploadSrc = renditionUrl
        ;(img as any)._uploadName = file.name // D-35
        // Cut-preview parity: the bench cuts from the RAW vector (originalUrl), not this PNG rendition, so
        // a potrace of the PNG would NOT match the produced cut. Flag it so the cut-edge preview is
        // suppressed (Lens 2) — the print-size preview (Lens 1) still works on the PNG. See printPreviewDataFor.
        // A converted HEIC is a plain raster: the PNG rendition IS what the bench cuts from, so no flag.
        ;(img as any)._cutFromDifferentSource = !isRasterConvert
        await placeImageOnCanvas(img, fabricCanvas)
        // Index the converted PNG in My Uploads (Cloudinary already hosts it).
        void persistUploadToLibrary({ url: renditionUrl, publicId: data.public_id, fileName: file.name, fileType: renditionType, source: 'converted', width: data.width, height: data.height, originalUrl, originalFormat: ext })
        // Track for the order. These types were never tracked at all, so a fresh
        // AI/PSD/EPS upload never reached design_orders.uploaded_files — the print
        // shop only saw it if the customer happened to re-add it from My Uploads.
        uploadedFilesRef.current = [...uploadedFilesRef.current, {
          name: file.name, url: renditionUrl, type: renditionType, originalUrl, originalFormat: ext,
        }]
      } catch (err: any) {
        // Never show a raw URL to the customer (Fabric's load error embeds one) — keep the reason, drop the link.
        const reason = String(err?.message || err).replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim() || 'unknown error'
        notify(format(t('notify.convert_failed', "We couldn't process your {ext} file: {error}\n\nPlease try a different file, or email the original to us at {email} and we'll add it to your order."), { ext: ext.toUpperCase(), error: reason, email: SUPPORT_EMAIL }))
      } finally {
        setImageEditBusy(false)
      }
      e.target.value = ''
      return
    }

    // PDF - rasterize first page using PDF.js (a wait -> spinner)
    if (ext === 'pdf') {
      setImageEditBusy(true)
      try {
        const arrayBuffer = await file.arrayBuffer()
        const pdfjsLib = await import('pdfjs-dist')
        pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise
        const pageCount = pdf.numPages
        const page = await pdf.getPage(1)
        const viewport = page.getViewport({ scale: 2 })
        const offCanvas = document.createElement('canvas')
        offCanvas.width = viewport.width
        offCanvas.height = viewport.height
        const ctx = offCanvas.getContext('2d')!
        await page.render({ canvasContext: ctx, viewport, canvas: offCanvas }).promise
        const dataUrl = offCanvas.toDataURL('image/png')
        const { FabricImage } = await import('fabric')
        const img = await FabricImage.fromURL(dataUrl)
        ;(img as any)._uploadSrc = dataUrl // provisional (swapped for the Cloudinary URL below) — stamped first so the low-res check runs at placement (D-28)
        ;(img as any)._uploadName = file.name // D-35
        await placeImageOnCanvas(img, fabricCanvas)
        // Persist the rasterized page for display, AND the source PDF as the
        // original. Unlike AI/PSD/EPS (which Cloudinary receives whole), the PDF
        // is rasterized locally by PDF.js — so its original was never uploaded
        // anywhere and was genuinely discarded. This uploads it.
        const [uploaded, original] = await Promise.all([
          uploadToCloudinary(dataUrl),
          uploadToCloudinary(file),
        ])
        if (uploaded) {
          ;(img as any)._uploadSrc = uploaded.url
          // Cut-preview parity: the bench cuts from the raw PDF, not this rasterized page — suppress the
          // cut-edge preview (Lens 2). Print-size preview (Lens 1) still works. See printPreviewDataFor.
          ;(img as any)._cutFromDifferentSource = true
          void persistUploadToLibrary({
            url: uploaded.url, publicId: uploaded.publicId, fileName: file.name,
            fileType: 'image/png', source: 'pdf', width: uploaded.width, height: uploaded.height,
            originalUrl: original?.url, originalFormat: 'pdf',
          })
          uploadedFilesRef.current = [...uploadedFilesRef.current, {
            name: file.name, url: uploaded.url, type: 'image/png',
            originalUrl: original?.url, originalFormat: 'pdf',
          }]
        }
        // Never silently drop the original or hide the page loss — tell the customer now.
        const notices: string[] = []
        if (pageCount > 1) notices.push(format(t('notify.pdf_multipage', 'Your PDF has {pages} pages — only page 1 was added to the design. If you need a different page, please upload just that page.'), { pages: pageCount }))
        if (uploaded && !original) notices.push(format(t('notify.pdf_original_lost', "We added your design, but couldn't save the original PDF at full quality for production. Please email the original to us at {email} and we'll attach it to your order."), { email: SUPPORT_EMAIL }))
        if (!uploaded) notices.push(format(t('notify.pdf_save_failed', "We couldn't save your PDF upload — please try again, or email the file to us at {email}."), { email: SUPPORT_EMAIL }))
        if (notices.length) notify(notices.join('\n\n'))
      } catch (err) {
        notify(t('designer.pdf_load_failed', 'Could not load PDF. Make sure it is a valid PDF file.'))
      } finally {
        setImageEditBusy(false)
      }
      e.target.value = ''
      return
    }

    // SVG, PNG, JPEG, JPG, WEBP - direct load
    const isVector = ext === 'svg' || file.type === 'image/svg+xml'
    const reader = new FileReader()
    reader.onload = async (event) => {
      const dataUrl = event.target?.result as string
      const { FabricImage } = await import('fabric')
      const img = await FabricImage.fromURL(dataUrl)
      // An uploaded SVG is VECTOR — never judge it as low-resolution (it's a raster FabricImage but
      // prints crisp at any size). Flagged separately from clipart's `_isSvg` so it stays in the Upload
      // section (routing keys off _isSvg) but is skipped by the low-res check on both client and bench.
      if (isVector) (img as any)._isVectorUpload = true
      // Stamp the source BEFORE placing: placing selects the image, which runs the low-res check, and that
      // check keys on _uploadSrc — stamping after it meant no warning until the next resize/edit (D-28).
      ;(img as any)._uploadSrc = dataUrl
      ;(img as any)._uploadName = file.name // D-35
      await placeImageOnCanvas(img, fabricCanvas)
      // Track uploaded file for order storage. Provisionally the data URL —
      // swapped for the Cloudinary URL below once it resolves.
      const entry = { name: file.name, url: dataUrl, type: file.type || ext }
      uploadedFilesRef.current = [...uploadedFilesRef.current, entry]
      // Persist to My Uploads via Cloudinary (background; needs Cloudinary).
      const uploaded = await uploadToCloudinary(file)
      if (uploaded) {
        // Carry the CLOUDINARY url into the order, not the data URL. The data
        // URL would be re-uploaded to the customer-uploads bucket at cart-add;
        // Cloudinary already has the identical bytes, so this gives every upload
        // type one URL grammar and one place to live.
        entry.url = uploaded.url
        ;(img as any)._uploadSrc = uploaded.url
        void persistUploadToLibrary({ url: uploaded.url, publicId: uploaded.publicId, fileName: file.name, fileType: file.type || ext, source: 'raster', width: uploaded.width, height: uploaded.height })
      }
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  // Desktop drag-and-drop onto the dropzone. Without preventDefault the browser opens the dropped
  // file in a new tab (its default) instead of uploading. Reuse handleImageUpload via a synthetic
  // event carrying the dropped files, so all format branches + the size check apply identically.
  const handleImageDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    const files = e.dataTransfer?.files
    if (!files?.length) return
    await handleImageUpload({ target: { files, value: '' } } as unknown as React.ChangeEvent<HTMLInputElement>)
  }

  const placeImageOnCanvas = async (img: any, canvas: any) => {
    const canvasEl = canvasRef.current
    const overlay = document.querySelector('[data-print-area]') as HTMLElement
    let spawnX = 340
    let spawnY = 425
    let maxW = CANVAS_W * 0.5, maxH = CANVAS_H * 0.5
    if (overlay && canvasEl) {
      const canvasRect = canvasEl.getBoundingClientRect()
      const overlayRect = overlay.getBoundingClientRect()
      const scaleX = CANVAS_W / canvasRect.width
      const scaleY = CANVAS_H / canvasRect.height
      spawnX = ((overlayRect.left - canvasRect.left) * scaleX) + (overlayRect.width * scaleX / 2)
      spawnY = ((overlayRect.top - canvasRect.top) * scaleY) + (overlayRect.height * scaleY / 2)
      maxW = overlayRect.width * scaleX * 0.8
      maxH = overlayRect.height * scaleY * 0.8
    }
    // Scale-to-fit the print area in BOTH dimensions (shrink only, never enlarge). Uses the best
    // available intrinsic size — falling back to the underlying element's natural size — so a large
    // SVG (whose Fabric width can be 0/unreliable at load) is still fit instead of dropped in huge.
    const el = img._element || (img.getElement && img.getElement())
    const iw = img.width || el?.naturalWidth || el?.width || 0
    const ih = img.height || el?.naturalHeight || el?.height || 0
    if (iw > 0 && ih > 0) {
      const fit = Math.min(maxW / iw, maxH / ih, 1)
      if (fit < 1) img.scale(fit)
    }
    img.set({ left: spawnX, top: spawnY, originX: 'center', originY: 'center' })
    canvas.add(img)
    // Belt-and-suspenders: if it STILL renders larger than the box (odd SVG intrinsic sizing),
    // measure the actual rendered size and shrink to fit — nothing is ever placed un-grabbable.
    const sw = (img.getScaledWidth && img.getScaledWidth()) || 0
    const sh = (img.getScaledHeight && img.getScaledHeight()) || 0
    if (sw > maxW || sh > maxH) {
      const fit = Math.min(maxW / (sw || maxW), maxH / (sh || maxH))
      if (fit < 1 && isFinite(fit)) img.scale((img.scaleX || 1) * fit)
    }
    // Never exactly on top of existing work (D-31): cascade from the center while the spot is taken.
    if (overlay && canvasEl) {
      const others = canvas.getObjects().filter((o: any) => o !== img).map((o: any) => o.getCenterPoint())
      const p = cascadeSpawn(others, { cx: spawnX, cy: spawnY, w: maxW / 0.8, h: maxH / 0.8 }, img.getScaledWidth?.() || 0, img.getScaledHeight?.() || 0)
      img.set({ left: p.x, top: p.y })
    }
    img.setCoords?.()
    canvas.setActiveObject(img)
    lastActiveObjectRef.current = img
    _activeObj = img
    canvas.renderAll()
  }

  // ── Upload-image editing: Remove White / Remove a Color (Phase 5) ──────────────
  // Keep a re-hosted raw's TRUE format (fixes a JPG that got named .png in the bundle).
  const guessExt = (type?: string, name?: string) => {
    const t = (type || '').toLowerCase()
    if (t.includes('jpeg') || t.includes('jpg')) return 'jpg'
    if (t.includes('png')) return 'png'
    if (t.includes('webp')) return 'webp'
    const m = (name || '').match(/\.([a-z0-9]+)$/i)
    return m ? m[1].toLowerCase() : 'png'
  }

  // A single image-edit STATE (undo/redo restores these). Position is captured too, because CROP
  // changes the object's size + position — undo must put it back exactly.
  type EditState = { src: string; uploadSrc?: string; entry?: any; left?: number; top?: number; scaleX?: number; scaleY?: number; angle?: number; cutFromDifferentSource?: boolean }
  const snapshotState = (img: any, src: string, uploadSrc?: string, entry?: any): EditState =>
    // Capture the cut-parity flag too: undoing across an edit boundary rolls _uploadSrc back to a
    // convert's PNG rendition, so the flag must roll back WITH it (else the cut preview would return).
    ({ src, uploadSrc, entry, left: img.left, top: img.top, scaleX: img.scaleX, scaleY: img.scaleY, angle: img.angle, cutFromDifferentSource: !!img._cutFromDifferentSource })

  // Apply an image-edit STATE (used by undo, redo): swap the object to that src + restore its
  // _uploadSrc, uploaded_files entry, and position/scale. No re-upload — the url is already hosted.
  const applyImageEditState = async (img: any, state: EditState) => {
    const curSrc = img._uploadSrc
    await img.setSrc(state.src)
    img.set({ left: state.left, top: state.top, scaleX: state.scaleX, scaleY: state.scaleY, angle: state.angle })
    img.setCoords?.(); fabricCanvas?.renderAll()
    refreshLowRes(img) // undo/redo can swap to a different natural-px src → re-evaluate effective DPI
    img._uploadSrc = state.uploadSrc
    img._cutFromDifferentSource = !!state.cutFromDifferentSource // restore cut-parity flag alongside _uploadSrc
    const list = uploadedFilesRef.current
    const idx = list.findIndex(f => f.url === curSrc)
    if (state.entry) { if (idx >= 0) list[idx] = { ...state.entry }; else list.push({ ...state.entry }) }
    uploadedFilesRef.current = [...list]
    markDirty(); setEditHistTick(t => t + 1)
  }

  // Commit an edit: swap to the edited (transparent) PNG, re-upload it so a FETCHABLE revised url
  // persists to the bundle + auto-tracer, record url=revised / originalUrl=raw, and push an UNDO
  // step. Edits STACK — originalUrl always keeps the FIRST raw upload. Edited images are NOT added
  // to the My Uploads library (that's for source uploads; an edit is a per-design derivative).
  // editedSrc may be a data URL (client pixel edit -> we re-host it) OR an already-hosted http URL
  // (e.g. the Remove Background cutout, re-hosted server-side -> use directly, no re-upload).
  const applyEditedImage = async (img: any, editedSrc: string, pos?: { left: number; top: number }, opts?: { preserveSize?: boolean }) => {
    const oldSrc: string | undefined = img._uploadSrc
    setImageEditBusy(true)
    try {
      const preEntry = uploadedFilesRef.current.find(f => f.url === oldSrc)
      if (!img._editHist) { // seed history with the PRE-edit state (captured BEFORE anything changes)
        img._editHist = [snapshotState(img, img.getSrc?.() ?? img._element?.src ?? oldSrc, oldSrc, preEntry ? { ...preEntry } : undefined)]
        img._editIdx = 0
      }
      // Remove Background returns a cutout at a DIFFERENT pixel size than the original (provider
      // output res / Cloudinary re-host), so setSrc would resize it on the shirt. Preserve the
      // on-shirt WIDTH (uniform scale, aspect kept). Crop deliberately keeps scale + repositions.
      const prevScaledW = opts?.preserveSize ? (img.getScaledWidth?.() || 0) : 0
      const isData = editedSrc.startsWith('data:')
      await img.setSrc(editedSrc, isData ? undefined : { crossOrigin: 'anonymous' }) // CORS so later edits can read pixels
      if (opts?.preserveSize && prevScaledW && img.width) { const s = prevScaledW / img.width; img.scaleX = s; img.scaleY = s }
      if (pos) img.set({ left: pos.left, top: pos.top }) // crop repositions so content stays put
      img.setCoords?.(); fabricCanvas?.renderAll(); markDirty()
      refreshLowRes(img) // Crop / Remove-BG change natural px (and thus effective DPI) — refresh the warning now

      let revisedUrl: string
      if (isData) {
        const blob = await (await fetch(editedSrc)).blob()
        const uploaded = await uploadToCloudinary(blob)
        revisedUrl = uploaded?.url || editedSrc
      } else {
        revisedUrl = editedSrc // already hosted (server re-hosted the cutout) — no re-upload
      }
      img._uploadSrc = revisedUrl
      // After an edit the bench cuts from THIS revised raster (edited uploads trace f.url = _uploadSrc),
      // so the cut preview matches again — clear any convert/re-add suppression flag.
      img._cutFromDifferentSource = false
      const list = uploadedFilesRef.current
      const idx = list.findIndex(f => f.url === oldSrc)
      let entry: any
      if (idx >= 0) {
        const prev = list[idx]
        entry = { ...prev, url: revisedUrl, originalUrl: prev.originalUrl || oldSrc, originalFormat: prev.originalFormat || guessExt(prev.type, prev.name), edited: true }
        list[idx] = entry
      } else {
        entry = { name: 'edited-image.png', url: revisedUrl, type: 'image/png', originalUrl: oldSrc, originalFormat: 'png', edited: true }
        list.push(entry)
      }
      uploadedFilesRef.current = [...list]
      img._editHist = img._editHist.slice(0, img._editIdx + 1) // drop any redo tail
      img._editHist.push(snapshotState(img, editedSrc, revisedUrl, { ...entry }))
      img._editIdx = img._editHist.length - 1
      setEditHistTick(t => t + 1)
    } catch {
      notify(t('designer.image_edit_failed', "We couldn't edit this image — it may be blocked by the source server. Try re-uploading it, then edit."))
    } finally {
      setImageEditBusy(false)
    }
  }

  const undoImageEdit = async () => {
    const img: any = fabricCanvas?.getActiveObject()
    if (!img?._editHist || img._editIdx <= 0) return
    img._editIdx -= 1
    await applyImageEditState(img, img._editHist[img._editIdx])
  }
  const redoImageEdit = async () => {
    const img: any = fabricCanvas?.getActiveObject()
    if (!img?._editHist || img._editIdx >= img._editHist.length - 1) return
    img._editIdx += 1
    await applyImageEditState(img, img._editHist[img._editIdx])
  }

  // Remove White — one tap, edge-flood so white INSIDE the logo survives.
  const removeWhiteFromSelected = async () => {
    const img: any = fabricCanvas?.getActiveObject()
    if (!img || String(img.type).toLowerCase() !== 'image') return
    let imgData: ImageData | null = null
    try { imgData = elementToImageData(img.getElement()) } catch { notify(t('designer.image_read_failed', "We couldn't read this image (it may be blocked by the source server). Try re-uploading it.")); return }
    if (!imgData) return
    knockoutWhiteFromEdges(imgData.data, imgData.width, imgData.height, 40)
    await applyEditedImage(img, imageDataToPngDataUrl(imgData))
  }

  // Remove Background — AI auto removal via the server proxy (Leonardo.Ai since 2026-10-30). For photos/complex art
  // where a color-knockout won't do. Persists the transparent result like every other edit.
  const removeBackgroundFromSelected = async () => {
    const img: any = fabricCanvas?.getActiveObject()
    if (!img || String(img.type).toLowerCase() !== 'image') return
    // Send the image's HOSTED Cloudinary URL — the provider fetches it itself. Never ship the bytes:
    // Vercel caps this function's request+response at ~4.5MB and any real phone photo exceeds it.
    const src = String(img._uploadSrc || '')
    if (!/^https?:\/\//.test(src)) { notify(t('designer.removebg_wait', 'Please wait a moment for the upload to finish (or re-upload the image), then try Remove Background again.')); return }
    setImageEditBusy(true)
    try {
      const res = await fetch('/api/remove-bg', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageUrl: src }) })
      const ct = res.headers.get('content-type') || ''
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        let msg = ''
        try { msg = JSON.parse(text)?.error || '' } catch { /* not JSON */ }
        notify(msg || (format(t('notify.bg_removal_failed', 'Background removal failed (HTTP {status}).'), { status: res.status }) + (text ? ` — ${text.slice(0, 140)}` : '')))
        return
      }
      if (ct.includes('application/json')) {
        const data = await res.json().catch(() => ({} as { url?: string }))
        if (!data?.url) { notify(t('designer.removebg_no_image', 'Background removal returned no image.')); return }
        await applyEditedImage(img, data.url, undefined, { preserveSize: true }) // cutout already re-hosted on Cloudinary; keep on-shirt size
      } else if (ct.includes('image')) {
        const blob = await res.blob()
        const resultUrl = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader(); fr.onload = () => resolve(fr.result as string); fr.onerror = () => reject(new Error('read failed')); fr.readAsDataURL(blob)
        })
        await applyEditedImage(img, resultUrl, undefined, { preserveSize: true })
      } else {
        const text = await res.text().catch(() => '')
        notify(t('designer.removebg_unexpected', 'Background removal returned an unexpected response.') + (text ? ` — ${text.slice(0, 140)}` : ''))
      }
    } catch (e: any) {
      notify(format(t('notify.bg_removal_error', 'Background removal error: {error}'), { error: e?.message || e }))
    } finally { setImageEditBusy(false) }
  }

  // Recompute the color-removal PREVIEW from the cached ORIGINAL pixels at the current tolerance.
  const previewColorRemoval = (ref: NonNullable<typeof colorPreviewRef.current>, tol: number): string => {
    const copy = new ImageData(new Uint8ClampedArray(ref.original.data), ref.original.width, ref.original.height)
    knockoutColorGlobal(copy.data, ref.pickedColor, tol)
    return imageDataToPngDataUrl(copy)
  }

  // Remove a Color — eyedropper: while active, the next canvas click samples the pixel under the
  // cursor and enters LIVE PREVIEW (the tolerance slider re-previews; Apply/Cancel commits). The
  // handler is registered only while active. The cursor becomes an eyedropper while armed.
  useEffect(() => {
    if (!fabricCanvas || !eyedropperActive) return
    const prevCursor = fabricCanvas.defaultCursor, prevHover = fabricCanvas.hoverCursor
    const eyeSvg = "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3'><path d='m2 22 1-1h3l9-9'/><path d='M3 21v-3l9-9'/><path d='m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z'/></svg>"
    const eye = `url("data:image/svg+xml,${encodeURIComponent(eyeSvg)}") 1 22, crosshair`
    fabricCanvas.defaultCursor = eye; fabricCanvas.hoverCursor = eye
    let cancelled = false
    const onDown = async (opt: any) => {
      const img: any = fabricCanvas.getActiveObject()
      if (!img || String(img.type).toLowerCase() !== 'image') { setEyedropperActive(false); return }
      let util: any
      try { util = (await import('fabric')).util } catch { return }
      if (cancelled) return
      const pointer = fabricCanvas.getScenePoint(opt.e)
      const local = util.transformPoint(pointer, util.invertTransform(img.calcTransformMatrix()))
      const nx = local.x + img.width / 2, ny = local.y + img.height / 2 // -> natural pixel coords
      let original: ImageData | null = null
      try { original = elementToImageData(img.getElement()) } catch { notify(t('designer.image_read_failed', "We couldn't read this image (it may be blocked by the source server). Try re-uploading it.")); setEyedropperActive(false); return }
      if (!original) { setEyedropperActive(false); return }
      colorPreviewRef.current = { obj: img, original, originalSrc: img.getSrc?.() ?? img._element?.src ?? '', pickedColor: sampleColorAt(original, nx, ny) }
      setEyedropperActive(false)
      setColorPreview(true) // the preview effect below renders it (and re-renders on tolerance)
    }
    fabricCanvas.on('mouse:down', onDown)
    return () => { cancelled = true; fabricCanvas.off('mouse:down', onDown); fabricCanvas.defaultCursor = prevCursor; fabricCanvas.hoverCursor = prevHover }
  }, [fabricCanvas, eyedropperActive, removeColorTol])

  // Live re-preview as the tolerance slider moves (only while previewing a color removal).
  useEffect(() => {
    if (!colorPreview || !colorPreviewRef.current) return
    const ref = colorPreviewRef.current
    ref.obj.setSrc(previewColorRemoval(ref, removeColorTol)).then(() => fabricCanvas?.renderAll())
  }, [removeColorTol, colorPreview])

  const applyColorRemoval = async () => {
    const ref = colorPreviewRef.current
    if (!ref) return
    const url = previewColorRemoval(ref, removeColorTol)
    setColorPreview(false); colorPreviewRef.current = null
    await applyEditedImage(ref.obj, url)
  }
  const cancelColorRemoval = async () => {
    const ref = colorPreviewRef.current
    if (!ref) return
    if (ref.originalSrc) { await ref.obj.setSrc(ref.originalSrc); fabricCanvas?.renderAll() }
    setColorPreview(false); colorPreviewRef.current = null
  }

  // Manual crop — a draggable rectangle over the selected image; Apply keeps what's inside it.
  const startCrop = async () => {
    const img: any = fabricCanvas?.getActiveObject()
    if (!img || String(img.type).toLowerCase() !== 'image') return
    const { Rect } = await import('fabric')
    // Rotated-image crop: temporarily un-rotate to angle 0 so the box, scrims, clamp, and the
    // natural-px mapping in applyCrop all run in the image's UPRIGHT frame (the proven angle-0
    // geometry). The saved angle is restored in cleanupCrop, and because applyCrop cleans up BEFORE
    // it computes the placement center, that center is derived from the restored (rotated) matrix —
    // so the cropped piece keeps both its rotation and its exact on-shirt position. Rotation is about
    // the center, so img.left/top (center-origin) don't move when we zero the angle.
    const savedAngle = img.angle || 0
    if (savedAngle) { img.angle = 0; img.setCoords?.() }
    // Snap the crop box to the image's bounds using the image's OWN scene coords (center-origin
    // upload) — the placement that worked before. Transparent fill + visible dashed outline so the
    // kept region reads bright once the outside is dimmed.
    const w = img.width * (img.scaleX || 1), h = img.height * (img.scaleY || 1)
    const bx0 = img.left - w / 2, by0 = img.top - h / 2
    const rect: any = new Rect({
      left: bx0, top: by0, originX: 'left', originY: 'top', width: w, height: h, angle: 0,
      fill: 'transparent', stroke: '#ffffff', strokeDashArray: [6, 4], strokeWidth: 2, strokeUniform: true,
      cornerColor: '#ffffff', cornerStrokeColor: '#111111', cornerSize: 16, cornerStyle: 'rect',
      transparentCorners: false, hasBorders: false, lockRotation: true, objectCaching: false, excludeFromExport: true,
    })
    // EDGE handles only (drop corners + rotation) — Fabric's DEFAULT controls, no custom render, so
    // the render can't be corrupted the way the bar-controls broke it. Grabbable 16px edge grips.
    rect.setControlsVisibility?.({ tl: false, tr: false, bl: false, br: false, mtr: false })
    rect._isCropRect = true

    // Dim everything OUTSIDE the box (the "this is a crop" signal): four scrims following the box.
    const mkScrim = () => new Rect({ originX: 'left', originY: 'top', fill: 'rgba(0,0,0,0.5)', selectable: false, evented: false, excludeFromExport: true, objectCaching: false })
    const scrims = [mkScrim(), mkScrim(), mkScrim(), mkScrim()]
    const sync = () => {
      const x = rect.left, y = rect.top, ww = rect.width * (rect.scaleX || 1), hh = rect.height * (rect.scaleY || 1)
      scrims[0].set({ left: 0, top: 0, width: CANVAS_W, height: Math.max(0, y) })                       // top
      scrims[1].set({ left: 0, top: y + hh, width: CANVAS_W, height: Math.max(0, CANVAS_H - (y + hh)) }) // bottom
      scrims[2].set({ left: 0, top: y, width: Math.max(0, x), height: Math.max(0, hh) })                // left
      scrims[3].set({ left: x + ww, top: y, width: Math.max(0, CANVAS_W - (x + ww)), height: Math.max(0, hh) }) // right
      scrims.forEach(s => s.setCoords?.())
    }
    // CONSTRAIN the box to the image — it can never leave (nothing meaningful to crop outside it).
    const clamp = () => {
      let rw = rect.width * (rect.scaleX || 1), rh = rect.height * (rect.scaleY || 1)
      if (rw > w) { rect.scaleX = w / rect.width; rw = w }         // never larger than the image
      if (rh > h) { rect.scaleY = h / rect.height; rh = h }
      if (rect.left < bx0) rect.left = bx0                          // keep inside the image bounds
      if (rect.top < by0) rect.top = by0
      if (rect.left + rw > bx0 + w) rect.left = bx0 + w - rw
      if (rect.top + rh > by0 + h) rect.top = by0 + h - rh
      rect.setCoords?.()
    }
    sync()
    img.selectable = false; img.evented = false
    scrims.forEach(s => fabricCanvas.add(s)) // below the rect
    fabricCanvas.add(rect); fabricCanvas.setActiveObject(rect)
    rect.on('moving', () => { clamp(); sync(); fabricCanvas.requestRenderAll() })
    rect.on('scaling', () => { clamp(); sync(); fabricCanvas.requestRenderAll() })
    fabricCanvas.renderAll()
    cropRectRef.current = { rect, img, scrims, sync, angle: savedAngle }
    setCropMode(true)
  }
  const cleanupCrop = () => {
    const cr = cropRectRef.current
    if (!cr) return
    try {
      cr.rect.off?.('moving'); cr.rect.off?.('scaling')
      fabricCanvas?.remove(cr.rect)
      cr.scrims?.forEach(s => fabricCanvas?.remove(s))
    } catch { /* already gone */ }
    cr.img.selectable = true; cr.img.evented = true
    // Restore the rotation we zeroed in startCrop (no-op if the image wasn't rotated). Must happen
    // before applyCrop reads calcTransformMatrix() for the placement center, so the center lands in
    // the rotated frame.
    if (cr.angle) { cr.img.angle = cr.angle; cr.img.setCoords?.() }
    fabricCanvas?.setActiveObject(cr.img); fabricCanvas?.renderAll()
    cropRectRef.current = null; setCropMode(false)
  }
  const applyCrop = async () => {
    const cr = cropRectRef.current
    if (!cr) return
    const { rect, img } = cr
    const { util } = await import('fabric')
    const W = img.width, H = img.height
    const inv = util.invertTransform(img.calcTransformMatrix())
    // Rect scene corners from its OWN coords (left/top origin, angle 0) — same space as the image
    // matrix, so mapping to natural pixels is exact (the proven eyedropper mapping).
    const rw = rect.width * (rect.scaleX || 1), rh = rect.height * (rect.scaleY || 1)
    const p0 = util.transformPoint({ x: rect.left, y: rect.top }, inv)
    const p1 = util.transformPoint({ x: rect.left + rw, y: rect.top + rh }, inv)
    const nx0 = Math.max(0, Math.min(p0.x, p1.x) + W / 2)
    const ny0 = Math.max(0, Math.min(p0.y, p1.y) + H / 2)
    const nx1 = Math.min(W, Math.max(p0.x, p1.x) + W / 2)
    const ny1 = Math.min(H, Math.max(p0.y, p1.y) + H / 2)
    const nw = nx1 - nx0, nh = ny1 - ny0
    cleanupCrop() // ALWAYS restore the image + remove the overlay first, so no path leaves a bad state
    // Belt-and-suspenders: empty/degenerate intersection (or a no-op full-image crop) -> cancel
    // cleanly, never edit, never corrupt. try/catch so a bad extraction can't poison the session.
    if (!(nw >= 2 && nh >= 2) || (nw >= W - 1 && nh >= H - 1)) return
    try {
      const center = util.transformPoint({ x: nx0 + nw / 2 - W / 2, y: ny0 + nh / 2 - H / 2 }, img.calcTransformMatrix())
      await applyEditedImage(img, cropToDataUrl(img.getElement(), nx0, ny0, nw, nh), { left: center.x, top: center.y })
    } catch { /* image already restored by cleanupCrop — leave it be */ }
  }

  // Export canvas as PNG blob - composite with shirt image using proxy to avoid CORS. `overlaySrc` (layered
  // mockups) draws a FOREGROUND layer (e.g. hoodie strings) ABOVE the design so the baked preview/cart/order
  // image matches the live designer (art sits under the strings). Visual only — never the cut file.
  // Load an image for compositing. DIRECT CORS load first — the mockup hosts (Supabase storage, Shopify CDN) send
  // Access-Control-Allow-Origin: *, and the stage <img crossOrigin="anonymous"> already fetched the same URL, so
  // this is usually a cache hit. The /api/preview base64 proxy is only the FALLBACK: it re-downloaded the full
  // mockup server-side and shipped it back as JSON — 4–6 s per side on every Save / Next Step (pre-launch review
  // D-3, measured 2026-11-30).
  const loadCompositeImage = async (src: string): Promise<HTMLImageElement | null> => {
    const direct = await new Promise<HTMLImageElement | null>(r => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => r(img)
      img.onerror = () => r(null)
      img.src = src
    })
    if (direct) return direct
    try {
      const res = await fetch(`/api/preview?shirt=${encodeURIComponent(src)}`)
      if (!res.ok) return null
      const { shirt } = await res.json()
      return await new Promise<HTMLImageElement | null>(r => {
        const img = new Image()
        img.onload = () => r(img)
        img.onerror = () => r(null)
        img.src = shirt
      })
    } catch { return null }
  }
  // Aspect-fit CONTAIN into the 680×850 composite (what object-fit: contain does on the stage).
  const drawContain = (ctx: CanvasRenderingContext2D, img: HTMLImageElement) => {
    const imgAspect = img.naturalWidth / img.naturalHeight
    const canvasAspect = 680 / 850
    let drawW = 680, drawH = 850, drawX = 0, drawY = 0
    if (imgAspect > canvasAspect) { drawH = 680 / imgAspect; drawY = (850 - drawH) / 2 }
    else { drawW = 850 * imgAspect; drawX = (680 - drawW) / 2 }
    ctx.drawImage(img, drawX, drawY, drawW, drawH)
  }

  const exportCanvasPNG = async (canvas: any, shirtSrc: string | null | undefined, overlaySrc?: string | null): Promise<Blob | null> => {
    return new Promise(async resolve => {
      try {
        const composite = document.createElement('canvas')
        composite.width = 680
        composite.height = 850
        const ctx = composite.getContext('2d')!
        // NO background fill (Denise, 2026-11-30): the mockups are transparent PNGs, so the composite stays transparent
        // and every surface shows it on its own background — Shopify's cart / checkout / email thumbnails (the CDN keeps
        // PNG alpha at every size, verified on this store's own product images: original, ?width=100, _100x100, WebP),
        // the order page and My Designs tiles (light grey), admin (white). A white fill was never visible while the old
        // mockups carried a baked background; a cream fill was tried for the theme cutover and reverted the same day
        // ("product images on cream look odd"). JPEG mockups (Dad Hats) still show their own baked background.
        // The (per-side) shirt image: direct CORS load, proxy fallback, then the stage <img> as a last resort.
        if (shirtSrc && !shirtSrc.startsWith('data:')) {
          const img = await loadCompositeImage(shirtSrc)
          if (img) drawContain(ctx, img)
          else if (shirtImgRef.current?.complete) { try { ctx.drawImage(shirtImgRef.current, 0, 0, 680, 850) } catch { /* tainted/unloaded */ } }
        } else if (shirtImgRef.current?.complete) {
          try { ctx.drawImage(shirtImgRef.current, 0, 0, 680, 850) } catch { /* tainted/unloaded */ }
        }
        // Draw design canvas on top
        const designEl = canvasRef.current
        if (designEl) ctx.drawImage(designEl, 0, 0, 680, 850)
        // Foreground overlay (layered mockups) ABOVE the design — same aspect-fit CONTAIN as the base mockup.
        // No overlay → skipped (a no-op for every current garment); a load failure just omits it.
        if (overlaySrc && !overlaySrc.startsWith('data:')) {
          const ov = await loadCompositeImage(overlaySrc)
          if (ov) drawContain(ctx, ov)
        }
        composite.toBlob(blob => resolve(blob), 'image/png', 0.95)
      } catch (e) {
        const dataUrl = canvas.toDataURL({ format: 'png', multiplier: 2 })
        if (!dataUrl) return resolve(null)
        fetch(dataUrl).then(r => r.blob()).then(resolve).catch(() => resolve(null))
      }
    })
  }

  // Export canvas as SVG string
  const exportCanvasSVG = (canvas: any): string => {
    return canvas.toSVG() || ''
  }

  // Upload blob to Supabase storage
  const uploadToStorage = async (blob: Blob | string, path: string, bucket: string): Promise<string | null> => {
    const { supabase } = await import('../lib/supabase')
    const file = typeof blob === 'string'
      ? new Blob([blob], { type: 'image/svg+xml' })
      : blob
    const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: true })
    if (error) { console.error('Storage upload error:', error); return null }
    const { data } = supabase.storage.from(bucket).getPublicUrl(path)
    return data.publicUrl
  }

  const saveDesignAndAddToCart = async () => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return null

    // N&N: if a transient roster PREVIEW is active (a placeholder is showing a real player's
    // NAME/00 → e.g. "SMITH 12"), restore the canonical placeholders BEFORE serializing — otherwise
    // that one player's substituted text/scaleX bakes into canvas_json + the preview PNG. exitNnPreview
    // is idempotent + synchronous, so the liveObjects read below sees the restored state. Mirrors the
    // same guard the auto-draft writer (:3974) and switchView already do at their own call sites.
    if (nnPreviewRef.current !== null) exitNnPreview()

    const orderId = crypto.randomUUID()
    const timestamp = Date.now()

    try {
      // Sync the live canvas into the ref for the CURRENT view first, so both
      // refs hold the true front/back content regardless of which side is
      // showing. Previously the live canvas was always exported as "front", so
      // a design created on the back view was saved into the front slot (and
      // the back slot left null) — a fulfillment data-integrity bug.
      const liveObjects = canvas.getObjects().map((o: any) => o)
      // Zone-safe: setZoneObjs('front'/'back') is the SAME assignment as the old literal, but an EXTRA
      // active zone (a sleeve/hat) now lands in its OWN slot instead of corrupting the back ref.
      setZoneObjs(shirtView, liveObjects)

      // Export one side from its ref: PNG + SVG + JSON, each written to that
      // side's slot. Empty side -> all nulls (no downstream line/preview).
      const exportSide = async (objs: any[], name: string, shirtSrc: string | undefined) => {
        if (!objs.length) return { png: null as string | null, svg: null as string | null, json: null as string | null }
        canvas.clear()
        objs.forEach((o: any) => canvas.add(o))
        canvas.renderAll()
        // Layered mockups: composite this zone's foreground overlay (e.g. strings) onto the saved preview so
        // the stored image matches the live designer. `name` IS the zone key (front/back/sleeve/hat_back).
        const overlaySrc = zoneOverlayUrl(name, selectedColor) || undefined
        const pngBlob = await exportCanvasPNG(canvas, shirtSrc, overlaySrc)
        const svgBlob = exportCanvasSVG(canvas)
        // MUST be toObject(props), not toJSON(props). Fabric's own source says
        // it plainly: "JSON does not support additional properties because
        // toJSON has its own signature" — toJSON() is the standard JS
        // serialization hook, so its signature is fixed and it SILENTLY IGNORES
        // the argument. Passing CANVAS_CUSTOM_PROPS to toJSON looked like a fix
        // and did nothing: custom props were dropped, so an "Edit design"
        // restore (which reads canvas_json_*) lost _originalText, and lost the
        // _uploadSrc stamps too — taking the print shop's files with it.
        // Proof: the draft path's toObject(CUSTOM_PROPS) kept stamps on the same
        // objects, minutes apart, in the same session.
        // dehydrate: swap uploaded images' embedded data-URL src -> hosted _uploadSrc, or this JSON alone
        // can blow the 4.5MB POST cap (413). See dehydrateUploadedSrcs.
        const json = JSON.stringify(dehydrateUploadedSrcs(canvas.toObject(CANVAS_CUSTOM_PROPS)))
        const [png, svg] = await Promise.all([
          pngBlob ? uploadToStorage(pngBlob, `${orderId}/${name}.png`, 'design-exports') : null,
          svgBlob ? uploadToStorage(svgBlob, `${orderId}/${name}.svg`, 'design-exports') : null,
        ])
        return { png, svg, json }
      }

      // Each side composites onto ITS OWN shirt image (front vs back mockup for
      // the selected color) — previously both used the live view's shirt, so a
      // back-designed order showed both previews on the back-of-shirt image.
      // Each side composites onto ITS managed mockup (front/back too) when present, Shopify photo otherwise
      // — so the stored preview matches what the customer saw and stays aligned with the print box.
      const frontShirt = zoneGarmentUrl('front', selectedColor, colorImageMap) || undefined
      const backShirt = zoneGarmentUrl('back', selectedColor, colorImageMap) || undefined
      const front = await exportSide(frontObjectsRef.current, 'front', frontShirt)
      const back = await exportSide(backObjectsRef.current, 'back', backShirt)

      // Print Zones Z3: export each EXTRA zone (sleeves/hat) that has content into the zones jsonb map.
      // Front/back stay in the legacy columns above; extras live ONLY in `zones`. exportSide is already
      // zone-generic (name → storage basename). Each zone composites onto its own mockup image + carries
      // its own print box. canvas_json is parsed back to an object so `zones` is jsonb-native (no double-
      // encoding) — restore reads canvas_json.objects directly.
      const zonesPayload: Record<string, unknown> = {}
      for (const zone of zones.filter(z => z !== 'front' && z !== 'back')) {
        const zObjs = zoneObjs(zone)
        if (!zObjs.length) continue
        const zoneShirt = extraZoneImageRef.current[zone] || firstImageUrlRef.current || undefined
        const ex = await exportSide(zObjs, zone, zoneShirt)
        zonesPayload[zone] = {
          canvas_json: ex.json ? JSON.parse(ex.json) : null,
          canvas_png: ex.png,
          canvas_svg: ex.svg,
          print_area: extraZonePrintAreaSnapRef.current[zone] ?? null,
          print_area_id: extraZonePrintAreaIdRef.current[zone] ?? null,
          print_charge: zoneCharge(zone),
        }
      }

      // Restore the live view onto the canvas.
      canvas.clear()
      liveObjects.forEach((o: any) => canvas.add(o))
      canvas.renderAll()

      const pngFrontUrl = front.png, svgFrontUrl = front.svg
      const pngBackUrl = back.png, svgBackUrl = back.svg

      // 4. Upload the customer's files — but ONLY the ones actually PLACED in
      // the final design. uploadedFilesRef is append-only per session, so
      // "uploaded five logos, used one" would otherwise hand the print shop all
      // five. The library keeps everything (correct); the ORDER carries what's on
      // the garment.
      //
      // Matched on the _uploadSrc stamp rather than obj.src: Fabric rewrites src
      // (data URL for rasters, the f_png rendition for converted files), so
      // string-matching the stored URL would be exactly the kind of over-fitting
      // that broke the image-filename parser. An explicit stamp is exact.
      // Deleting an image removes its object, so it drops out for free.
      const usedSrcs = new Set<string>()
      ;allZoneObjs().forEach((o: any) => {
        if (o?._uploadSrc) usedSrcs.add(o._uploadSrc)
      })
      const seenUrls = new Set<string>()
      const filtered = uploadedFilesRef.current.filter(f => {
        if (!usedSrcs.has(f.url) || seenUrls.has(f.url)) return false
        seenUrls.add(f.url) // same image on both sides -> one entry
        return true
      })

      // Decals placed in this design (Designs section). Same _stamp technique as _uploadSrc: walk both
      // sides, dedup by decal number so the same decal on front + back counts once for sell-through.
      // Deleting a decal removes its object, so it drops out for free.
      const decalMap = new Map<number, { number: number; name: string }>()
      ;allZoneObjs().forEach((o: any) => {
        if (o?._decalNumber != null && !decalMap.has(o._decalNumber)) {
          decalMap.set(o._decalNumber, { number: o._decalNumber, name: o._decalName || '' })
        }
      })
      const decalsUsed = Array.from(decalMap.values())
      // Fail SAFE. If we hold uploads but found no stamps at all, something
      // upstream lost them (e.g. a design saved by an older build, whose canvas
      // JSON predates the toObject fix). Handing the print shop EXTRA files is
      // the old behaviour; handing them NOTHING is a silent fulfilment failure —
      // which is exactly what shipped and had to be caught in testing.
      const usedFiles =
        usedSrcs.size === 0 && uploadedFilesRef.current.length > 0
          ? uploadedFilesRef.current
          : filtered

      const uploadedFileUrls = await Promise.all(
        usedFiles.map(async (f, idx) => {
          // originalUrl rides along so the admin/print shop can reach the vector (or the
          // pristine pre-edit raw) rather than only the flattened rendition. `edited` flags a
          // background/color-removed image so the bundle prints from the REVISED url, not the raw.
          const extra = {
            ...(f.originalUrl ? { originalUrl: f.originalUrl, originalFormat: f.originalFormat } : {}),
            ...(f.edited ? { edited: true } : {}),
          }
          if (!f.url.startsWith('data:')) return { name: f.name, url: f.url, type: f.type, ...extra }
          const blob = await fetch(f.url).then(r => r.blob())
          const url = await uploadToStorage(blob, `${orderId}/uploads/${idx}_${f.name}`, 'customer-uploads')
          return { name: f.name, url: url || f.url, type: f.type, ...extra }
        })
      )

      // Names & Numbers: the roster IS the order's quantity source — each entry is `qty` shirts of
      // its size — so an N&N order's quantities/total derive from the roster, not the size steppers
      // (which the designer hides for N&N). The personalization price is Option 1: it's the printed
      // side, already in the per-side print charge, so pricePerItem is unchanged — nothing added.
      // N&N only applies when a placeholder is actually PLACED on the design. Typing names into the
      // roster WITHOUT adding a Name/Number/Title field must NOT turn this into an N&N order (bug #1).
      // Both refs hold the true per-side content (synced above), so a _nnRole stamp on either side =
      // applied — same walk-the-refs technique as the _uploadSrc / _decalNumber capture above.
      const nnPlaced = allZoneObjs().some((o: any) => o?.[NN_ROLE_PROP])
      const nnEntries = nnPlaced ? roster.filter(entryHasContent) : []
      const nnActive = nnEntries.length > 0
      const effQuantities = nnActive ? rosterSizeQuantities(nnEntries) : quantities
      const effTotalQty = nnActive ? rosterShirtCount(nnEntries) : totalQty
      // handleNextStep gates on this before calling; the throw is the type-level backstop so a null price can
      // never be written into an order row as NaN.
      if (unitPrice == null || pricePerItem == null) throw new Error('Product price has not resolved yet')
      const effTotalPrice = effTotalQty * pricePerItem

      // 5. Save to design_orders via the server route (service role) — the
      // public RLS insert policy is gone (BLOCKER-1 lockdown). The route
      // forces status='draft' and rejects order-linkage/PII columns, so this
      // payload can't be abused to forge anything beyond a draft.
      const saveRes = await fetch('/api/design-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
        id: orderId,
        shopify_product_id: product?.id || '',
        shopify_variant_id: selectedVariant?.id || '',
        product_title: productTitle,
        selected_color: selectedColor,
        // Garment hex for the print shop. Only stamp a real mapped hex — an
        // unmapped color stays null rather than the misleading #888 fallback.
        // TODO: source hex from designer_colors instead of the hardcoded
        // COLOR_HEX_MAP (see CLAUDE.md).
        selected_color_hex: templateColors[selectedColor]?.hex ?? COLOR_HEX_MAP[selectedColor] ?? null,
        print_method: printMethod,
        sides_designed: sidesCount,
        // Day 3: which template / print areas this design used, plus a frozen
        // geometry snapshot for print-file fidelity (survives later admin edits).
        template_id: templateIdRef.current,
        print_area_front_id: printAreaFrontIdRef.current,
        print_area_back_id: printAreaBackIdRef.current,
        print_area_front: printAreaFrontSnapRef.current,
        print_area_back: printAreaBackSnapRef.current,
        canvas_png_front: pngFrontUrl,
        canvas_png_back: pngBackUrl,
        canvas_svg_front: svgFrontUrl,
        canvas_svg_back: svgBackUrl,
        canvas_json_front: front.json,
        canvas_json_back: back.json,
        // Print Zones Z3: extra zones (sleeves/hat) only; front/back stay in the legacy columns above.
        // Only sent when an extra zone has content, so a plain front/back order never touches the column.
        ...(Object.keys(zonesPayload).length > 0 ? { zones: zonesPayload } : {}),
        uploaded_files: uploadedFileUrls,
        quantities: effQuantities,
        // Names & Numbers roster (Option 1 pricing: no separate fee). Only sent for N&N designs so a
        // plain order never touches the new column. Content entries only.
        ...(nnActive ? { roster: nnEntries } : {}),
        // Decals used (Designs section). Only sent when decals were placed, so a plain order never
        // touches the column. List of { number, name } for sell-through reporting.
        ...(decalsUsed.length > 0 ? { decals_used: decalsUsed } : {}),
        // Real sizes available for the selected color, in Shopify variant order.
        available_sizes: (productSizes.length ? productSizes : SIZES).filter(s => isSizeAvailable(s)),
        unit_price: unitPrice,
        print_charge: printCharge,
        // Per-side split (Day 4). Null when that side has no content, so the
        // order page / fulfillment can tell "designed but $0" from "not designed".
        print_charge_front: frontHasContent ? frontCharge : null,
        print_charge_back: backHasContent ? backCharge : null,
        price_per_item: pricePerItem,
        total_qty: effTotalQty,
        total_price: parseFloat(effTotalPrice.toFixed(2)),
        }),
      })

      if (!saveRes.ok) {
        console.error('Order save error:', saveRes.status, await saveRes.text().catch(() => ''))
        return null
      }
      console.log('Design saved:', orderId)

      // Cart creation happens on the order page (/order), where the customer
      // picks sizes and quantities. Nothing more to do here.
      return { orderId }
    } catch (err) {
      console.error('Save design error:', err)
      return null
    }
  }

  const deleteSelected = () => {
    if (!fabricCanvas) return
    // getActiveObjects() returns [] for none, [obj] for a single selection, and ALL
    // children for a multi-select ActiveSelection — canvas.remove(theActiveSelection)
    // would remove nothing (the wrapper isn't in _objects), so iterate the members.
    const objs = fabricCanvas.getActiveObjects()
    if (!objs.length) return
    markDirty()
    fabricCanvas.discardActiveObject()
    objs.forEach((o: any) => fabricCanvas.remove(o))
    fabricCanvas.renderAll()
  }
  // Keep the mobile delete-control's handler pointing at the live deleteSelected.
  useEffect(() => { deleteSelectedRef.current = deleteSelected })

  // Desktop native keyboard (Denise round 2): Backspace/Delete removes the selection,
  // arrow keys nudge it (Shift = 10px), Escape deselects, Cmd/Ctrl+D duplicates. GUARDED
  // so nothing fires while typing in an input/textarea/select/contentEditable or while
  // editing an IText on-canvas.
  // Mobile has no physical keys and uses the on-canvas discs, so this is desktop-only.
  // Reads the canvas from the stable ref, so [] deps are correct (no re-bind needed).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isMobileRef.current) return
      const canvas = fabricCanvasRef.current
      if (!canvas) return
      const ae = document.activeElement as HTMLElement | null
      const tag = ae?.tagName
      // Also bail when a panel control (button/link) holds focus — e.g. right after clicking a
      // colour swatch — so Backspace doesn't nuke the selected art. Clicking the shirt blurs the
      // control (stage onPointerDownCapture) and restores keyboard shortcuts.
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A' || !!ae?.isContentEditable
      const active = canvas.getActiveObject()
      if (typing || active?.isEditing) return
      if (!active) return
      // Crop mode owns the keyboard: never let escape/delete/duplicate/nudge touch the
      // crop rectangle (Cmd+D would otherwise clone it into a permanent printable phantom;
      // Escape would strand the dimming scrims). Apply/Cancel Crop are the only exits.
      if (active._isCropRect) return
      // Escape → deselect
      if (e.key === 'Escape') { canvas.discardActiveObject(); canvas.requestRenderAll(); return }
      // Delete / Backspace → remove the selected object
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        deleteSelectedRef.current()
        return
      }
      // Cmd/Ctrl+D → duplicate the selection (offset +15px, re-clamped to the print
      // area). Clones carry CANVAS_CUSTOM_PROPS so uploads/curved text copy faithfully.
      // Locked N&N placeholders are managed by the roster, so they're excluded.
      if ((e.metaKey || e.ctrlKey) && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault()
        const objs = canvas.getActiveObjects().filter((o: any) => !o[NN_ROLE_PROP])
        if (!objs.length) return
        canvas.discardActiveObject()
        const b = getPrintAreaBounds()
        Promise.all(objs.map((o: any) => o.clone(CANVAS_CUSTOM_PROPS))).then((clones: any[]) => {
          clones.forEach((c: any, idx: number) => {
            c.set({ left: (objs[idx].left || 0) + 15, top: (objs[idx].top || 0) + 15 })
            canvas.add(c)
            if (b) constrainObject(c, b)
            c.setCoords()
          })
          if (clones.length === 1) canvas.setActiveObject(clones[0])
          canvas.requestRenderAll()
          markDirty()
        })
        return
      }
      // Arrow-key nudge (1px, Shift = 10px). Locked N&N placeholders never move —
      // check group MEMBERS too, so a multi-select containing a placeholder is skipped
      // (an ActiveSelection wrapper has no _nnRole, so the bare check would miss it).
      const members = active.getObjects?.() ?? [active]
      if (members.some((o: any) => o[NN_ROLE_PROP])) return
      if (members.some((o: any) => o.lockMovementX && o.lockMovementY)) return // a fully movement-locked object
      const step = e.shiftKey ? 10 : 1
      let dx = 0, dy = 0
      if (e.key === 'ArrowLeft') dx = -step
      else if (e.key === 'ArrowRight') dx = step
      else if (e.key === 'ArrowUp') dy = -step
      else if (e.key === 'ArrowDown') dy = step
      else return
      e.preventDefault()
      active.set({ left: (active.left || 0) + dx, top: (active.top || 0) + dy })
      const bounds = getPrintAreaBounds()
      if (bounds) constrainObject(active, bounds) // re-clamp to the print area, like drag does
      active.setCoords()
      canvas.requestRenderAll()
      if (members.some((o: any) => o._curvePath)) setArcGuideTick(t => t + 1) // the arc guide follows the nudge
      markDirty()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── CanvasStage parity harness hook (DEV-ONLY, ?parity=1) ──────────────────
  // READ-ONLY instrumentation for the extraction gate. Exposes the canvas + the
  // load-bearing geometry/export functions on window.__parity so the
  // golden-master fixtures can characterize them identically before/after the
  // CanvasStage extraction. Purely ADDITIVE and parity-NEUTRAL — it only
  // EXPOSES existing functions, changes no geometry — and it MOVES WITH
  // CanvasStage during extraction (same hook drives both main and the branch).
  // Gated on ?parity=1 so it never touches normal use. Driven from the browser
  // console: `await window.__parity.run()` (downloads parity-<product>-<side>.json).
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (new URLSearchParams(window.location.search).get('parity') !== '1') return
    const api = {
      get canvas() { return fabricCanvasRef.current },
      CANVAS_CUSTOM_PROPS,
      constrainObject,
      getPrintAreaBounds,
      reWrapText,
      exportCanvasSVG,
      exportCanvasPNG,
      get shirtImg() { return shirtImgRef.current },
      container: { W: 680, H: 850 },
      currentSide: () => shirtView,
      productLabel: (productTitle || 'product').replace(/[^a-z0-9]+/gi, '-').toLowerCase(),
    }
    ;(window as unknown as { __parity: unknown }).__parity = {
      ...api,
      run: async () => {
        const { runParityFixtures } = await import('../lib/parityFixtures')
        return runParityFixtures(api as unknown as import('../lib/parityFixtures').ParityApi)
      },
    }
  })

  // The garment's price is the resolved Shopify variant's. Until the variant resolves there is NO price (null →
  // the bar shows nothing, Next Step waits). The old `productPrice || 18` fallback showed a hardcoded $18.00 on a
  // product-less designer and flashed the URL's ?price= value before the product loaded (pre-launch review
  // D-1 / D-3, 2026-11-30). `productPrice` is still carried in draft snapshots for restore links.
  const unitPrice: number | null = selectedVariant ? parseFloat(selectedVariant.price.amount) : null
  const totalQty = Object.values(quantities).reduce((a, b) => a + b, 0)
  // Which specific sides carry design content. The active view's objects live on
  // the live canvas; the opposite view's objects are swapped out into its ref on
  // view switch. So for the current view trust the live canvas (falling back to
  // its ref), and for the other view read its ref.
  const liveCount = fabricCanvasRef.current?.getObjects()?.length || 0
  // Per-zone content check: the ACTIVE zone's objects live on the canvas (fall back to its ref); every
  // other zone reads its ref/slot. Generalizes the old front/back pair to any zone.
  const zoneHasContent = (zone: string) =>
    zone === shirtView ? (liveCount > 0 || zoneObjs(zone).length > 0) : zoneObjs(zone).length > 0
  const frontHasContent = zoneHasContent('front')
  const backHasContent = zoneHasContent('back')
  // Count every DESIGNED zone (front/back + sleeves/hat), so sides_designed reflects a 4-zone print, not
  // just front/back. Was (front?1:0)+(back?1:0).
  const sidesCount = zones.filter(z => zoneHasContent(z)).length
  useEffect(() => { hasContentRef.current = sidesCount > 0 }) // leave-page guard: is there anything to lose?

  // Blank-shirt empty state: on-garment CTAs when the CURRENT side has nothing on
  // it; the "Let's build it" greeting whenever that blank side is the FRONT. It used
  // to also require the BACK to be empty ("fully-blank first impression"), but the
  // back fills in ASYNC on a restore/port — so a back-stack N&N design opened on the
  // blank front flashed the greeting, then dropped it the instant backObjectsRef
  // populated (buttons visibly changing while the view stayed on front, Denise
  // 2026-08-06). Keying only on the current side keeps the front CTAs STABLE until
  // the customer actually flips to Back. Add Text focuses the box (discoverability).
  const emptyState = canvasObjectCount === 0 ? {
    showGreeting: shirtView === 'front',
    // A CTA selects the tool and OPENS the mobile band (no-op on desktop); Add Text
    // also focuses the box once the band has mounted it.
    // Same path as the band's Text tab (bandSelectTab), plus a focus attempt INSIDE the tap (iOS only shows
    // the keyboard for a focus that happens within the user gesture) and a retry once the band has mounted
    // the box (pre-launch review D-53: the on-shirt Add Text "did nothing" on phones).
    onAddText: () => { bandSelectTab('text'); textInputRef.current?.focus(); setTimeout(() => textInputRef.current?.focus(), 0) },
    // The greeting's CTAs follow the SAME rule as the rail (railHiddenKeys — Upload by method, Art by whether
    // any art supports the method, Names by zone/method/template), so a CTA is never offered for a hidden tool.
    onUpload: railHiddenKeys?.includes('upload') ? undefined : () => { setActiveTab('upload'); setBandOpen(true) },
    onAddArt: railHiddenKeys?.includes('clipart') ? undefined : () => { setActiveTab('clipart'); setBandOpen(true) },
    onNames: railHiddenKeys?.includes('names') ? undefined : () => { handleSelectTab('names'); setBandOpen(true) }, // handleSelectTab (not setActiveTab) so the N&N CTA also auto-opens on the Back, same as the Names tab
    // Embroidery hides Upload on purpose — say why in the greeting instead of leaving a silent gap (D-40). When
    // the Art tool is hidden too (no art tagged for embroidery yet), the note must not send them to it.
    note: printMethod === 'embroidery'
      ? (artAvailable === false
        ? t('designer.upload.unavailable_embroidery_text_only', "Uploads and art aren't available for embroidery yet — use text. Want your own logo stitched? Contact us and we'll digitize it for you.")
        : t('designer.upload.unavailable_embroidery', "Uploads aren't available for embroidery — use text or our art library. Want your own logo stitched? Contact us and we'll digitize it for you."))
      : undefined,
    loggedIn, // #25b: hide the "log in to keep this design" tip once signed in
  } : null
  // Per-side surcharge. designer_pricing.sides is a SIDE IDENTITY (1 = Front,
  // 2 = Back), NOT a count — each side is charged independently. Sum the price
  // for each side that has content rather than looking up by the number of
  // sides (the old `printPricing[sidesCount]` charged a 2-sided design the
  // single Back-row price, e.g. $12 instead of $12 + $12 = $24).
  const zoneCharge = (zone: string) => zoneHasContent(zone) ? (zonePricing[zone] ?? 0) : 0
  // Fallback 0, not 12: a side with no designer_pricing row for the active method charges nothing, so it
  // matches printCharge (which sums zoneCharge, already ?? 0) and can't invent a $12 back charge for a
  // method that has no back row. A configured row always wins.
  const frontCharge = frontHasContent ? (zonePricing['front'] ?? 0) : 0
  const backCharge = backHasContent ? (zonePricing['back'] ?? 0) : 0
  // Total print charge = every zone this product offers that has content (front/back today; + sleeves/hat
  // once the selector is live). Gated zones never gain content, so this equals front+back until cutover.
  const printCharge = zones.reduce((sum, z) => sum + zoneCharge(z), 0)
  const pricePerItem: number | null = unitPrice == null ? null : unitPrice + printCharge

  // Serialize enough of the current design to fully rebuild it after a login
  // round-trip. The live canvas holds the current view's objects; the other
  // view lives in its ref. Returns null when there's nothing worth saving.
  const snapshotDesignState = () => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return null
    // A save must never capture a preview substitution — restore the sample placeholders first. The
    // auto-draft writer skips entirely during preview (nnPreviewRef guard below), so in practice this
    // only fires on an explicit save/Next-Step while previewing, where exiting preview is correct UX.
    if (nnPreviewRef.current !== null) exitNnPreview()
    // Custom props Fabric's default serializer drops but we rely on for editing
    // affordances (SVG recolor, uppercase toggle, curved-text identity).
    const CUSTOM_PROPS = CANVAS_CUSTOM_PROPS
    // dehydrate uploaded images' embedded data-URL src -> hosted _uploadSrc so the draft POST can't blow the
    // 4.5MB cap either (same fix as the order-save path). See dehydrateUploadedSrcs.
    const liveJson = dehydrateUploadedSrcs(canvas.toObject(CUSTOM_PROPS))
    const serializeRef = (objs: any[]) => dehydrateUploadedSrcs({
      version: liveJson.version,
      objects: objs.map((o: any) => (o.toObject ? o.toObject(CUSTOM_PROPS) : o)),
    })

    // Zone-safe: the ACTIVE zone's live objects go into ITS OWN slot; every other zone serializes from its
    // ref. The old ternary assumed shirtView was front/back and would mislabel a sleeve's live objects as
    // front (and drop the real front's ref).
    const front = shirtView === 'front' ? liveJson : serializeRef(frontObjectsRef.current)
    const back = shirtView === 'back' ? liveJson : serializeRef(backObjectsRef.current)
    // Extra zones (sleeves/hat) → the zones jsonb, canonical shape { [zone]: { canvas_json, print_area,
    // print_area_id } }. Only zones with content are included.
    const zonesSnap: Record<string, unknown> = {}
    for (const zone of zones.filter(z => z !== 'front' && z !== 'back')) {
      const zj = zone === shirtView ? liveJson : serializeRef(zoneObjs(zone))
      if ((zj.objects?.length || 0) > 0) {
        zonesSnap[zone] = {
          canvas_json: zj,
          print_area: extraZonePrintAreaSnapRef.current[zone] ?? null,
          print_area_id: extraZonePrintAreaIdRef.current[zone] ?? null,
        }
      }
    }

    const hasFront = (front.objects?.length || 0) > 0
    const hasBack = (back.objects?.length || 0) > 0
    const hasExtra = Object.keys(zonesSnap).length > 0
    if (!hasFront && !hasBack && !hasExtra) return null

    return {
      schemaVersion: 1,
      productId: product?.id || productId,
      variantId: selectedVariant?.id || '',
      productTitle,
      productPrice,
      selectedColor,
      shirtView,
      printMethod,
      quantities,
      sidesDesigned: sidesCount,
      front,
      back,
      zones: hasExtra ? zonesSnap : undefined,
      uploadedFiles: uploadedFilesRef.current,
      roster, // Phase 1: carried by the auto-draft snapshot; DB column lands in Phase 2
      // Freeze the print-area box this design was made against, so a saved design carries its OWN
      // source box (D2 re-fits FROM it on "Use on another product"). Same refs the order path stamps.
      templateId: templateIdRef.current ?? undefined,
      printAreaFrontId: printAreaFrontIdRef.current ?? undefined,
      printAreaBackId: printAreaBackIdRef.current ?? undefined,
      printAreaFront: printAreaFrontSnapRef.current ?? undefined,
      printAreaBack: printAreaBackSnapRef.current ?? undefined,
    }
  }

  // Leave-page guard: the content fingerprint — only the content-bearing fields (zone objects with uploads
  // dehydrated to URLs, the N&N roster), never the side being viewed, quantities or the product. Computed only on
  // beforeunload and when a baseline was requested, never per render.
  const contentFingerprint = () => {
    const s = snapshotDesignState()
    return s ? JSON.stringify({ front: s.front, back: s.back, zones: s.zones ?? null, roster: s.roster ?? null }) : ''
  }
  useEffect(() => {
    fingerprintRef.current = contentFingerprint
    if (baselinePendingRef.current && !isRestoringRef.current) {
      baselinePendingRef.current = false
      contentBaselineRef.current = contentFingerprint()
    }
  })

  // Keep the debounced auto-draft writer pointed at the LATEST state (runs every render, so the timer
  // scheduleAutodraft sets always serializes current values).
  useEffect(() => {
    autodraftWriteRef.current = () => {
      if (typeof window === 'undefined') return
      // CRITICAL: never touch storage until the canvas is READY and NOT mid-restore.
      // snapshotDesignState() returns null for BOTH "canvas not ready yet" (fabric loads via async
      // import — can resolve AFTER this debounce on slow mobile) and "genuinely empty". Treating the
      // not-ready case as empty would removeItem and wipe the very snapshot we're about to restore.
      if (!fabricCanvasRef.current || isRestoringRef.current || nnPreviewRef.current !== null) return
      try {
        const state = snapshotDesignState()
        // ONLY WRITE, never remove: removal is explicit (Clear All / fresh-nav), so a transiently-
        // empty or not-yet-loaded canvas can never wipe a snapshot we may still need to restore.
        if (state) sessionStorage.setItem(AUTODRAFT_KEY, JSON.stringify(buildEnvelope(state, Date.now())))
      } catch { /* storage full/disabled — non-fatal */ }
    }
  })

  // Called by CustomerAuthButton before it redirects to Shopify login. Writes a
  // draft row and returns the path to come back to (this page + ?restore=<id>),
  // so the customer's work is restored on return. null → button falls back to
  // returning to the current URL with no restore (still logs in, no data lost
  // beyond the unsaved canvas).
  const prepareLoginRedirect = async (): Promise<string | null> => {
    const state = snapshotDesignState()
    if (!state) return null
    try {
      const res = await fetch('/api/designs/draft', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(state),
      })
      if (!res.ok) return null
      const { draftId } = await res.json()
      if (!draftId) return null
      const params = new URLSearchParams(window.location.search)
      // A ported / switched-garment design lands here with design_id + refit still in the URL. The
      // draft we just snapshotted captures the CURRENT (already-refit) state, so on return we restore
      // from that draft ONLY. Leaving design_id+refit would ALSO re-run the refit loader and
      // double-apply the artwork (two overlapping copies → double-print). (broken)
      params.delete('design_id')
      params.delete('refit')
      params.set('restore', draftId)
      allowNextLeave() // the login redirect that follows is work-preserving (snapshot above); a failed snapshot returns null and keeps the guard armed
      return `${window.location.pathname}?${params.toString()}`
    } catch (err) {
      console.error('[designer] draft snapshot failed:', err)
      return null
    }
  }

  // D2.5 switch-garment mid-design: snapshot the CURRENT draft (its canvas + frozen print box) to a
  // design_orders row, then re-open it on the chosen product through the SAME re-fit path as "Use on
  // another product" (design_id + refit=1 + carried color). "Quick re-open," not a seamless in-place
  // swap (that's a later upgrade). An empty canvas just opens the new product fresh.
  const switchToProduct = async (target: TemplateProduct) => {
    setSwitchOpen(false)
    const bare = target.shopify_product_id.split('/').pop() || ''
    const params = new URLSearchParams()
    params.set('product_id', bare)
    params.set('title', target.name)
    const state = snapshotDesignState()
    if (state) {
      let draftId: string | null = null
      try {
        const res = await fetch('/api/designs/draft', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(state),
        })
        const body = res.ok ? await res.json() : null
        draftId = body?.draftId ?? null
      } catch (err) { console.error('[designer] switch snapshot failed:', err) }
      // If we couldn't snapshot the in-progress design, DON'T navigate away — that would silently lose
      // the customer's work. Keep them on the current garment and let them retry.
      if (!draftId) { notify(t('designer.switch_failed', "Couldn't switch products just now — please try again.")); return }
      params.set('design_id', draftId)
      params.set('refit', '1')
      if (selectedColor) params.set('color', selectedColor)
    }
    allowNextLeave() // product switch: the draft snapshot (or an untouched canvas) travels with us
    window.location.href = `/designer?${params.toString()}`
  }

  // Composite a thumbnail for the My Designs tile. Prefers the front side, and
  // falls back to the back for a back-only design so the tile is never blank.
  // Mutates the live canvas to render the chosen side, then puts it back —
  // same dance saveDesignAndAddToCart does.
  const exportFrontThumbnail = async (thumbId: string): Promise<string | null> => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return null
    try {
      const liveObjects = canvas.getObjects().map((o: any) => o)
      // Zone-safe: setZoneObjs('front'/'back') is the SAME assignment as the old literal, but an EXTRA
      // active zone (a sleeve/hat) now lands in its OWN slot instead of corrupting the back ref.
      setZoneObjs(shirtView, liveObjects)

      const useFront = frontObjectsRef.current.length > 0
      const objs = useFront ? frontObjectsRef.current : backObjectsRef.current
      if (!objs.length) return null

      // My Designs tile composites on the managed mockup too (front/back), for consistency with the live
      // designer + the order-preview composite — never the cut file. See zoneGarmentUrl.
      const tileZone = useFront ? 'front' : 'back'
      const shirtSrc = zoneGarmentUrl(tileZone, selectedColor, colorImageMap) || undefined
      const overlaySrc = zoneOverlayUrl(tileZone, selectedColor) || undefined

      canvas.clear()
      objs.forEach((o: any) => canvas.add(o))
      canvas.renderAll()
      const blob = await exportCanvasPNG(canvas, shirtSrc, overlaySrc)

      canvas.clear()
      liveObjects.forEach((o: any) => canvas.add(o))
      canvas.renderAll()

      if (!blob) return null
      return await uploadToStorage(blob, `saved/${thumbId}.png`, 'design-exports')
    } catch (err) {
      console.error('[designer] thumbnail export failed:', err)
      return null
    }
  }

  // "Save design" — snapshot the canvas into the customer's library. Returns the
  // restore link so the control can surface it to a logged-out customer (their
  // only handle on the design until they log in and it's adopted).
  const handleSaveDesign = async (): Promise<{ restoreUrl: string } | null> => {
    const state = snapshotDesignState()
    if (!state) {
      notify(t('designer.save_empty', 'Please add a design before saving. Add text, clipart, or upload an image.'))
      return null
    }
    const pngFront = await exportFrontThumbnail(crypto.randomUUID())
    try {
      const res = await fetch('/api/designs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ designId: currentDesignIdRef.current, state, pngFront }),
      })
      if (!res.ok) return null
      const { designId } = await res.json()
      if (!designId) return null
      currentDesignIdRef.current = designId
      setIsDirty(false)
      baselinePendingRef.current = true; setBaselineTick(t => t + 1) // leave-page guard: saved = the new baseline

      // Point the URL at the saved design so a refresh (or the browser Back
      // button) lands back on it rather than an empty canvas.
      const params = new URLSearchParams(window.location.search)
      params.set('restore', designId)
      const path = `${window.location.pathname}?${params.toString()}`
      window.history.replaceState({}, '', path)

      void loadSavedDesigns()
      return { restoreUrl: `${window.location.origin}${path}` }
    } catch (err) {
      console.error('[designer] save design failed:', err)
      return null
    }
  }

  // D0 SelectionPanel extraction, Stage 1: two inline canvas snippets lifted
  // VERBATIM out of the panel JSX into named handlers, so Stage 2 can move the
  // panel as a dumb view. handleTextAlign = the A9 align button's inline onClick;
  // handleClipartSelect = ClipartPanel's inline onSelect closure. Logic unchanged.
  const handleTextAlign = (align: 'left' | 'center' | 'right' | 'justify') => {
    setTextAlign(align)
    const canvas = fabricCanvasRef.current
    const obj = canvas?.getActiveObject()
    if (obj && obj.type === 'textbox') {
      obj.set('textAlign', align)
      canvas.renderAll()
    }
  }

  const handleClipartSelect = (url: string, fileType: string, meta?: { decal?: { number: number; name: string }; supportedMethods?: string[] }) => {
    if (!fabricCanvas) return
    markDirty()
    const canvasEl = canvasRef.current
    const overlay = document.querySelector('[data-print-area]') as HTMLElement
    let spawnX = 280, spawnY = 378
    if (overlay && canvasEl) {
      const canvasRect = canvasEl.getBoundingClientRect()
      const overlayRect = overlay.getBoundingClientRect()
      const scaleX = CANVAS_W / canvasRect.width
      const scaleY = CANVAS_H / canvasRect.height
      spawnX = ((overlayRect.left - canvasRect.left) * scaleX) + (overlayRect.width * scaleX / 2)
      spawnY = ((overlayRect.top - canvasRect.top) * scaleY) + (overlayRect.height * scaleY / 2)
    }
    import('fabric').then(async ({ FabricImage }) => {
      const isSvg = fileType === 'svg'
      // SVG clipart loads as a HI-RES raster so it stays crisp when enlarged (interim fix); PNG/raster
      // loads natively. Keep the original SVG url for the cut/layout engines via _svgOrigSrc.
      const img: any = isSvg ? await loadSvgHiRes(FabricImage, url) : await FabricImage.fromURL(url, { crossOrigin: 'anonymous' })
      {
        // Fit to HALF the print box in BOTH dimensions (the deep-link rule, now for every add — D-31), from
        // the best intrinsic size (Fabric's width can be 0/unreliable for SVG at load) with a measured backstop.
        const bounds = getPrintAreaBounds()
        const box = bounds
          ? { cx: (bounds.left + bounds.right) / 2, cy: (bounds.top + bounds.bottom) / 2, w: bounds.right - bounds.left, h: bounds.bottom - bounds.top }
          : { cx: spawnX, cy: spawnY, w: CANVAS_W, h: CANVAS_H }
        const maxW = box.w * 0.5, maxH = box.h * 0.5
        const el = img._element || (img.getElement && img.getElement())
        const iw = img.width || el?.naturalWidth || el?.width || 0
        const ih = img.height || el?.naturalHeight || el?.height || 0
        const fit = fitFactor(iw, ih, maxW, maxH)
        if (fit < 1) img.scale(fit)
        img.set({ left: box.cx, top: box.cy, originX: 'center', originY: 'center' })
        const sw = img.getScaledWidth?.() || 0, sh = img.getScaledHeight?.() || 0
        if (sw > maxW || sh > maxH) {
          const f = Math.min(maxW / (sw || maxW), maxH / (sh || maxH))
          if (f < 1 && isFinite(f)) img.scale((img.scaleX || 1) * f)
        }
        // Never exactly on top of existing work: cascade from the center while the spot is taken (D-31).
        const p = cascadeSpawn(fabricCanvas.getObjects().map((o: any) => o.getCenterPoint()), box, img.getScaledWidth?.() || 0, img.getScaledHeight?.() || 0)
        img.set({ left: p.x, top: p.y })
        ;(img as any)._isSvg = isSvg
        if (isSvg) (img as any)._svgOrigSrc = url
        // Which methods this art supports — so a Print↔Embroidery switch keeps it if it's valid there.
        if (meta?.supportedMethods) (img as any)._supportedMethods = meta.supportedMethods
        // Decal stamp: freeze the number + name onto the object so the order can record which
        // decals were placed (collected at save). Only present for art that carries a Decal #.
        if (meta?.decal) {
          ;(img as any)._decalNumber = meta.decal.number
          ;(img as any)._decalName = meta.decal.name
        }
        // Dark garment + single dark-color library art → the palette's White, so the art is visible on
        // arrival (D-25/D-26, Denise 2026-11-30). Two-color files and light art keep their own colors; a file
        // the scan can't read is left alone. Same tint mechanism as recolorSvg, so the cut engine sees it.
        let ink = '#000000'
        if (isSvg && garmentIsDark()) {
          try {
            const text = await fetch(url, { mode: 'cors' }).then(r => (r.ok ? r.text() : ''))
            const white = defaultInk(dbColors, true)
            if (text && white && shouldRecolorArtForDarkGarment(svgFillColors(text), true)) {
              const { filters } = await import('fabric')
              ;(img as any)._currentColor = white
              img.filters = [new filters.BlendColor({ color: white, mode: 'tint', alpha: 1 })]
              img.applyFilters()
              ink = white
            }
          } catch { /* keep the file's own colors */ }
        }
        fabricCanvas.add(img)
        fabricCanvas.setActiveObject(img)
        lastActiveObjectRef.current = img
        setSelectedSvgColor(ink)
        fabricCanvas.renderAll()
        if (ink !== '#000000' && printMethod === 'embroidery') void refreshEmbroideryLook()
      }
    }).catch((e: unknown) => console.error('[designer] art failed to load:', url, e)) // never a silent no-op
  }

  // ── Grab 'n Go deep link (2026-10-16) ─────────────────────────────────────────────────────────────
  // Strip ?design= / ?garment= from the address once handled, so a refresh never places a second copy
  // (the autodraft restore owns reloads) — same trick the ?restore= login round-trip uses. A bare
  // ?design= link carries NO product, so the stripped address must still name the garment on screen
  // (product_id + title) — otherwise a reload or a Back onto this entry would open a product-less designer.
  const stripDeepLinkUrl = () => {
    try {
      const u = stripDeepLinkParams(new URL(window.location.href))
      if (!u.searchParams.get('product_id') && product?.id) {
        u.searchParams.set('product_id', bareProductId(product.id))
        if (!u.searchParams.get('title') && productTitle) u.searchParams.set('title', productTitle)
      }
      window.history.replaceState({}, '', u.pathname + u.search)
    } catch { /* ignore */ }
  }

  // Place the linked design once the garment + print box are on screen — through handleClipartSelect,
  // the SAME path as tapping it in the Art panel (centered in the box, ≤ half the box width, decal number
  // stamped so the order records it). Runs once; never over restored content; skipped alongside an
  // edit/restore (design_id / restore own the canvas).
  useEffect(() => {
    if (!placeDecal || deepLinkPlacedRef.current) return
    if (!fabricCanvas || !product || !printArea) return
    if (designId || restoreId) { deepLinkPlacedRef.current = true; stripDeepLinkUrl(); return }
    // Method first: if this art can't be produced with the method the product opened on but the product
    // offers one that can, switch (the print box follows the method) and let this effect re-run.
    const artMethods = placeDecal.supportedMethods ?? []
    if (printMethod && !methodsCompatible(artMethods, [printMethod])) {
      const offered: string[] = (loadedTemplateRef.current?.supported_print_methods as string[] | null) || supportedMethods
      const fix = artMethods.find(m => offered.includes(m))
      if (fix) { handleMethodSwitch(fix); return }
    }
    deepLinkPlacedRef.current = true
    if (fabricCanvas.getObjects().length > 0) { stripDeepLinkUrl(); return } // restored work wins — never stack a copy on it
    // The spawn measures the [data-print-area] overlay; give it a frame (bounded) to mount after printArea set.
    let tries = 0
    const place = () => {
      if (!document.querySelector('[data-print-area]') && tries++ < 30) { requestAnimationFrame(place); return }
      void Promise.resolve(handleClipartSelect(placeDecal.fileUrl, placeDecal.fileType, {
        decal: { number: placeDecal.number, name: placeDecal.name },
        supportedMethods: placeDecal.supportedMethods,
      })).then(() => { baselinePendingRef.current = true; setBaselineTick(t => t + 1) }) // leave-page guard: link-placed art is reproducible from the link
      stripDeepLinkUrl()
    }
    requestAnimationFrame(place)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeDecal, fabricCanvas, product, printArea, printMethod, designId, restoreId])

  // "Put it on something": picking a garment re-opens the designer on it with the same ?design= so the art
  // is placed FRESH there (nothing has been edited yet — a fresh spawn fits the new box better than a
  // re-fit of a spawn, and writes no draft row). Picking the garment already on screen just closes the
  // picker. Editing first and then switching uses the Products rail = the normal snapshot + re-fit path.
  const chooseProduct = (target: TemplateProduct) => {
    setChooseOpen(false)
    const targetGid = normalizeShopifyProductId(target.shopify_product_id)
    const currentGid = product?.id ? normalizeShopifyProductId(product.id) : null
    if (targetGid && currentGid && targetGid === currentGid) return
    const params = new URLSearchParams()
    params.set('product_id', bareProductId(target.shopify_product_id))
    params.set('title', target.name)
    if (placeDecal) params.set('design', String(placeDecal.number))
    // REPLACE the history entry rather than push one: the default-garment-plus-picker screen is an
    // intermediate step (a dialog, not a destination), so browser Back from the chosen garment returns
    // to the Grab 'n Go page the customer came from — not to that intermediate screen.
    window.location.replace(`/designer?${params.toString()}`)
  }

  // ── Staff-only "Download PNG" (Denise, 2026-10-17) ─────────────────────────────────────────────────
  // Gated on an admin Supabase session (customers sign in through Shopify and never have one), rendered
  // only in the desktop action bar. 'mockup' = the on-screen side exactly as the customer sees it (garment
  // + design + overlay, via the same exportCanvasPNG the order preview uses); 'artwork' = the design alone
  // on a transparent background at 2× (the same render as the order's canvas_png). File name =
  // product-color-side-kind.png. Selection is dropped first so no handles bake into the file.
  const { isAdmin } = useAdminSession()
  const downloadPng = async (kind: 'mockup' | 'artwork') => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    canvas.discardActiveObject()
    canvas.renderAll()
    const slug = (s: string) => (s || '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase()
    const fileName = [slug(productTitle || 'design'), slug(selectedColor), shirtView, kind].filter(Boolean).join('-') + '.png'
    let href: string | null = null
    try {
      if (kind === 'mockup') {
        const blob = await exportCanvasPNG(
          canvas,
          zoneGarmentUrl(shirtView, selectedColor, colorImageMap) || undefined,
          zoneOverlayUrl(shirtView, selectedColor) || undefined,
        )
        if (!blob) { notify(t('designer.download_png_failed', "Couldn't build the PNG — try again.")); return }
        href = URL.createObjectURL(blob)
      } else {
        // Transparent: lift any canvas background for the export, then put it back.
        const bg = canvas.backgroundColor
        canvas.backgroundColor = ''
        try { href = canvas.toDataURL({ format: 'png', multiplier: 2 }) }
        finally { canvas.backgroundColor = bg; canvas.renderAll() }
      }
      if (!href) return
      const a = document.createElement('a')
      a.href = href; a.download = fileName
      document.body.appendChild(a); a.click(); a.remove()
    } catch (e) {
      console.error('[designer] download png failed:', e)
      notify(t('designer.download_png_failed', "Couldn't build the PNG — try again."))
    } finally {
      const url = href
      if (url && url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 10_000)
    }
  }

  // D0 ActionBar extraction: the header's Next Step onClick, lifted VERBATIM into
  // a named handler (cross-side validation + save/add-to-cart + the browser-Back
  // replaceState rehydration + navigate) and passed to <ActionBar> as onNextStep.
  // The `data-cart-btn` global query still finds the button inside ActionBar.
  // Behavior-neutral move; the isSubmitting-prop cleanup is deferred to Phase 2.
  const handleNextStep = async () => {
    const canvas = fabricCanvasRef.current
    // Cross-side check: allow continuing if EITHER side has content, not just the
    // currently-visible canvas (a back-only design viewed from the empty front
    // should still pass).
    // Content check across EVERY zone (front/back + sleeves/hat), not just front/back — a sleeve-only
    // design must pass.
    if (!canvas || !zones.some(z => zoneHasContent(z))) {
      notify(t('designer.next_empty', 'Please add a design before continuing. Add text, clipart, or upload an image.'))
      return
    }
    // No resolved Shopify variant → no price yet (product still loading, or no variant for this color/size).
    // Never save an order row without a real price.
    if (pricePerItem == null) {
      notify(t('designer.price_pending', "The product's price hasn't loaded yet — give it a moment and try again."))
      return
    }
    // Item 31 — Names & Numbers content gate. If personalization placeholders are ON the shirt, their
    // roster columns must actually be filled. Only require the TYPES present (a numbers-only jersey needs
    // no names — mirrors the "only require what's there" nuance of the blank-SIZE blocker), and name
    // exactly what's missing. Blocks Next Step → the cart. Wording via the language editor.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nnObjs = [...canvas.getObjects(), ...allZoneObjs()]
      .filter((o: any) => o && o[NN_ROLE_PROP])
    if (nnObjs.length) {
      const rolesPresent = Array.from(new Set(nnObjs.map((o: any) => o[NN_ROLE_PROP] as NnRole)))
      const roleFilled = (role: NnRole) => roster.some(e =>
        (role === 'name' ? e.name : role === 'title' ? e.title : e.number).trim() !== '')
      const labels: Record<NnRole, string> = {
        name: t('designer.nn_field_name', 'name'),
        number: t('designer.nn_field_number', 'number'),
        title: t('designer.nn_field_title', 'title'),
      }
      const missing = rolesPresent.filter(r => !roleFilled(r)).map(r => labels[r])
      if (missing.length) {
        const fields = missing.length === 1 ? missing[0]
          : missing.slice(0, -1).join(', ') + ' ' + t('designer.and', 'and') + ' ' + missing[missing.length - 1]
        notify(format(t('designer.nn_empty_roster', 'Your Names & Numbers list has no {fields} filled in yet. Add at least one in the Names & Numbers panel before continuing.'), { fields }))
        return
      }
    }
    // Upload-still-in-flight gate (mirrors the Remove Background guard, :4069). A freshly uploaded image
    // keeps its base64 data URL until its Cloudinary upload resolves; saving in that window embeds the whole
    // image in canvas_json and the POST 413s (Vercel caps the request body at ~4.5MB — dehydrateUploadedSrcs
    // can only shrink it once _uploadSrc is the hosted URL). Ask the customer to wait the moment out (it
    // flips within a second or two) or re-upload if it truly failed. Checks the live view AND every zone.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const uploadPending = [...canvas.getObjects(), ...allZoneObjs()].some(
      (o: any) => o && String(o.type).toLowerCase() === 'image' && typeof o._uploadSrc === 'string' && !/^https?:\/\//.test(o._uploadSrc),
    )
    if (uploadPending) {
      notify(t('designer.next_upload_wait', 'Your image is still uploading — please wait a moment, then tap Next Step again. If it doesn’t finish, try re-uploading the image.'))
      return
    }
    // Deselect all objects so handles don't show in preview
    canvas.discardActiveObject()
    canvas.renderAll()
    const btn = document.querySelector('[data-cart-btn]') as HTMLButtonElement
    if (btn) { btn.textContent = t('designer.saving', 'Saving...'); (btn as any).disabled = true }
    const result = await saveDesignAndAddToCart()
    if (btn) { btn.textContent = t('designer.next_step', 'Next Step →'); (btn as any).disabled = false }
    if (result && result.orderId) {
      // Stamp the designer's history entry so browser-Back from the order page
      // rehydrates the FULL design: design_id restores the canvas (front + back),
      // and the CURRENT variant_id/quantity restore the last color/size/quantity —
      // not the stale params from the first Design-Now click. (Then Back once more
      // → product page cleanly.)
      try {
        const backUrl = new URL(window.location.href)
        backUrl.searchParams.set('design_id', result.orderId)
        const vId = selectedVariant?.id?.split('/').pop()
        if (vId) backUrl.searchParams.set('variant_id', vId)
        if (totalQty > 0) backUrl.searchParams.set('quantity', String(totalQty))
        window.history.replaceState({}, '', backUrl.pathname + backUrl.search)
      } catch { /* ignore */ }
      // Carry the edit-from-cart replace target to the order page (item 28) so its Add to Cart replaces
      // the old line(s) instead of duplicating.
      const orderParams = new URLSearchParams({ design_id: result.orderId })
      if (replaceCart) orderParams.set('replace_cart', replaceCart)
      if (replaceLine) orderParams.set('replace_line', replaceLine) // the exact old cart line to remove
      allowNextLeave() // the order row is written — leaving for the order page loses nothing
      window.location.href = `/order?${orderParams.toString()}`
    } else {
      notify(t('designer.save_error', 'Error saving design. Please try again.'))
    }
  }

  // The tool panel body — defined ONCE and rendered in exactly one place at a
  // time (desktop left aside OR mobile sheet), so its textInputRef binds to a
  // single textarea (two live copies would fight over the ref).
  // Hat-back is curved-only + the arc is template-locked, so the Curve control is hidden there.
  // Arc guide: only while the customer is working with text on an arc zone (box focused / text selected).
  const arcGuideVisible = shouldShowArcGuide({ isArcZone: arcZones.has(shirtView), textBoxFocused, textSelected: selectedObjectType === 'text' })
  const textProps = { textInput, textInputRef, handleTextInputChange, selectedObjectType, startNewText, dbFonts, fonts, selectedFont, setSelectedFont, selectedTextPreview, fontSize, setFontSize, textInches, wrapNote, letterSpacing, setLetterSpacing, lineHeight, setLineHeight, textColor, setTextColor: pickTextColor, textDirection, setTextDirection, curveAmount, setCurveAmount, textIsMultiline, textAlign, handleTextAlign, isBold, setIsBold, isItalic, setIsItalic, isUppercase, setIsUppercase, lockCurve: arcZones.has(shirtView), artUnavailable: artAvailable === false, printMethod }
  // ── Layers ──────────────────────────────────────────────────────────────────
  // A per-side list of everything on the shirt (FRONT-most first) for the Layers tool. Recomputed each
  // render from the live canvas; re-renders are driven by layersTick (reorder + selection), the
  // selection state, canvasObjectCount (add/remove), and shirtView (side). N&N placeholders collapse
  // into ONE locked row. layersTick is a re-render nonce (a reorder/selection changes neither the object
  // count nor fires an add/removed event); read here so it isn't flagged unused.
  void layersTick
  const layerKind = (o: any): LayerKind => {
    if (o.type === 'i-text' || o.type === 'textbox' || o._isCurvedText) return 'text'
    if (typeof o._isSvg === 'boolean') return 'art' // library art (SVG or raster clipart / decal)
    return 'image' // customer upload
  }
  const layerLabel = (o: any, kind: LayerKind): string => {
    if (kind === 'text') {
      const raw = String(o._originalText ?? o.text ?? '').replace(/\s+/g, ' ').trim()
      return raw || t('designer.layer_text', 'Text')
    }
    if (o._decalName) return String(o._decalName)
    if (typeof o._uploadName === 'string' && o._uploadName.trim()) return o._uploadName.trim()
    if (o._uploadSrc) {
      try {
        const base = decodeURIComponent(String(o._uploadSrc).split('?')[0].split('/').pop() || '')
        if (base) return base
      } catch { /* fall through to generic */ }
      return t('designer.layer_upload', 'Upload')
    }
    return kind === 'art' ? t('designer.layer_art', 'Art') : t('designer.layer_image', 'Image')
  }
  const layerObjById = (id: string): any =>
    fabricCanvasRef.current?.getObjects().find((o: any) => o._layerId === id) || null
  const buildLayerRows = (): LayerRow[] => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return []
    const objs = canvas.getObjects().filter((o: any) => o && !o._isCropRect && !o.excludeFromExport)
    const active = canvas.getActiveObject()
    const rows: LayerRow[] = []
    let nnPushed = false
    for (let i = objs.length - 1; i >= 0; i--) { // last object = front-most → top of the list
      const o: any = objs[i]
      if (o[NN_ROLE_PROP]) {
        if (!nnPushed) {
          nnPushed = true
          rows.push({ id: NN_ROW_ID, kind: 'nn', label: t('designer.layer_names_numbers', 'Names & Numbers'), selected: !!(active && active[NN_ROLE_PROP]) })
        }
        continue // collapse the whole N&N stack into one row
      }
      if (!o._layerId) o._layerId = `L${++_layerSeq}`
      const kind = layerKind(o)
      rows.push({ id: o._layerId, kind, label: layerLabel(o, kind), selected: o === active })
    }
    return rows
  }
  const layerRows = buildLayerRows()
  const onLayerSelect = (id: string) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    if (id === NN_ROW_ID) {
      const nn = canvas.getObjects().find((o: any) => o[NN_ROLE_PROP])
      if (nn) { canvas.setActiveObject(nn); canvas.renderAll() } // routes to Names via sectionForObject
      else handleSelectTab('names') // no placeholder yet → enter Names like a tab click (incl. auto-open-on-back)
      return
    }
    const obj = layerObjById(id)
    if (!obj) return
    selectingFromLayersRef.current = true // stay on the Layers tab (skip the auto tab-switch)
    canvas.setActiveObject(obj)
    canvas.renderAll()
    selectingFromLayersRef.current = false
    setLayersTick(t => t + 1) // refresh the selected-row highlight (same-type selects don't move state)
  }
  const onLayerMove = (id: string, dir: 'up' | 'down') => {
    const canvas = fabricCanvasRef.current
    if (!canvas || id === NN_ROW_ID) return
    const obj = layerObjById(id)
    if (!obj) return
    if (dir === 'up') canvas.bringObjectForward(obj) // toward the front
    else canvas.sendObjectBackwards(obj)             // toward the back
    canvas.renderAll()
    markDirty()
    setLayersTick(t => t + 1) // a pure reorder fires no add/removed event — nudge the list
  }
  const onLayerDelete = (id: string) => {
    const canvas = fabricCanvasRef.current
    if (!canvas || id === NN_ROW_ID) return
    const obj = layerObjById(id)
    if (!obj) return
    canvas.remove(obj)
    canvas.discardActiveObject()
    canvas.renderAll()
    markDirty() // object:removed → canvasObjectCount → re-render
  }
  const layersPanel = (
    <LayersPanel rows={layerRows} onSelect={onLayerSelect} onMove={onLayerMove} onDelete={onLayerDelete} />
  )

  const selectionPanel = (
    <SelectionPanel
      activeTab={activeTab}
      dbColors={dbColors}
      deleteSelected={deleteSelected}
      text={textProps}
      upload={{ handleImageUpload, handleImageDrop, uploadGuidance: uploadGuidanceText, uploadRightsOk, setUploadRightsOk, onRightsNeeded: requestUploadRights, rightsHighlightTick, libraryUploads, libraryLoading, pickLibraryUpload, deleteLibraryUpload, removeWhite: removeWhiteFromSelected, removeBackground: removeBackgroundFromSelected, eyedropperActive, setEyedropperActive, removeColorTol, setRemoveColorTol, imageEditBusy, colorPreview, applyColorRemoval, cancelColorRemoval, startCrop, cropMode, applyCrop, cancelCrop: cleanupCrop, lowResWarning, printSizeAvailable: printPreviewAvailable, onPreviewPrintSize: openPrintSizePreview }}
      clipart={{ printMethod, handleClipartSelect, recolorSvg, setSelectedSvgColor, selectedSvgColor }}
    />
  )
  const namesPanel = (
    <NamesNumbersPanel
      compact={isMobile}
      roster={roster}
      onChange={r => { setRoster(r); markDirty() }}
      onAddNameField={addNameField}
      onAddNumberField={addNumberField}
      onAddTitleField={addTitleField}
      printReady={!!printArea}
      hasName={nnFields.name}
      hasNumber={nnFields.number}
      hasTitle={nnFields.title}
      sizes={orderedSizeKeys(Object.keys(quantities), productSizes)}
      selectedRole={selectedNnRole}
      preview={{
        canPreview: (nnFields.name || nnFields.number || nnFields.title) && roster.some(entryHasContent),
        entries: roster.filter(entryHasContent),
        index: nnPreviewIndex,
        onStart: enterNnPreview,
        onStep: stepNnPreview,
        onExit: exitNnPreview,
      }}
      style={{
        fonts: dbFonts.length ? dbFonts : fonts,
        selectedFont, setSelectedFont,
        colors: dbColors,
        textColor, setTextColor: pickTextColor,
        onDeselect: () => { const c = fabricCanvasRef.current; c?.discardActiveObject(); c?.renderAll() },
      }}
    />
  )
  // (railHiddenKeys — the rail/band hidden-tool list — is computed early, next to the tab-drop effect.)

  // Print/Embroidery segmented control (embroidery mode) — shared by the desktop aside header AND the
  // mobile band so BOTH surfaces can switch method. Only when the product supports >1. Active = quiet
  // dark (red-vocab: red is action-only, never selected-state).
  // Honesty note for the embroidery-look preview (shows in embroidery mode even on embroidery-only
  // products, so it rides with the method toggle rather than being tied to it).
  // A real callout (not a grey one-liner) so it is actually read; neutral, never amber/red — it is
  // reassurance, not a warning (Denise, 2026-12-02). The Order page echoes it for embroidery orders.
  const embNote = printMethod === 'embroidery' ? (
    <p role="note" data-emb-note className="flex items-start gap-2 rounded-md border border-gray-200 bg-gray-50 px-2.5 py-2 text-xs leading-snug text-gray-700">
      <span aria-hidden="true" className="shrink-0">🧵</span>
      <span>{t('designer.embroidery_preview_note', "The stitch effect on screen is just a preview — your real embroidery is stitched on our machines and looks even better in person.")}</span>
    </p>
  ) : null
  const methodToggle = (supportedMethods.length > 1 || embNote) ? (
    <div className="flex flex-col gap-1.5">
      {supportedMethods.length > 1 && (
        <div className="flex gap-1.5">
          {supportedMethods.map(m => {
            const active = printMethod === m
            return (
              <button
                key={m}
                type="button"
                onClick={() => handleMethodSwitch(m)}
                aria-pressed={active}
                className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  active ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700 hover:border-gray-400'
                }`}
              >
                {tMethod(m)}
              </button>
            )
          })}
        </div>
      )}
      {embNote}
    </div>
  ) : null

  // On mobile every tool gets a purpose-built compact band (horizontal rows), all
  // mobile-only so the desktop vertical SelectionPanel stays untouched.
  const mobileBandContent =
    activeTab === 'text' ? <MobileTextBand text={textProps} dbColors={dbColors} deleteSelected={deleteSelected} alignObject={alignObject} />
    : activeTab === 'upload' ? (
      <MobileUploadBand
        handleImageUpload={handleImageUpload}
        uploadGuidance={uploadGuidanceText}
        uploadRightsOk={uploadRightsOk}
        setUploadRightsOk={setUploadRightsOk}
        onRightsNeeded={requestUploadRights}
        rightsHighlightTick={rightsHighlightTick}
        libraryUploads={libraryUploads}
        libraryLoading={libraryLoading}
        pickLibraryUpload={pickLibraryUpload}
        deleteLibraryUpload={deleteLibraryUpload}
        selectedObjectType={selectedObjectType}
        deleteSelected={deleteSelected}
        alignObject={alignObject}
        removeWhite={removeWhiteFromSelected}
        removeBackground={removeBackgroundFromSelected}
        eyedropperActive={eyedropperActive}
        setEyedropperActive={setEyedropperActive}
        removeColorTol={removeColorTol}
        setRemoveColorTol={setRemoveColorTol}
        imageEditBusy={imageEditBusy}
        colorPreview={colorPreview}
        applyColorRemoval={applyColorRemoval}
        cancelColorRemoval={cancelColorRemoval}
        startCrop={startCrop}
        cropMode={cropMode}
        applyCrop={applyCrop}
        cancelCrop={cleanupCrop}
        lowResWarning={lowResWarning}
        printSizeAvailable={printPreviewAvailable}
        onPreviewPrintSize={openPrintSizePreview}
      />
    )
    : activeTab === 'clipart' ? (
      <MobileArtBand
        printMethod={printMethod}
        onSelect={handleClipartSelect}
        selectedObjectType={selectedObjectType}
        dbColors={dbColors}
        recolorSvg={recolorSvg}
        selectedSvgColor={selectedSvgColor}
        setSelectedSvgColor={setSelectedSvgColor}
        deleteSelected={deleteSelected}
        alignObject={alignObject}
      />
    )
    : activeTab === 'layers' ? layersPanel
    : activeTab === 'names' ? namesPanel
    : selectionPanel

  // Print Zones Z2b: the multi-zone selector, GATED OFF until capture (Z3) persists sleeve/hat designs —
  // a customer must never design a zone that wouldn't save. While gated, the classic Front/Back toggle
  // (below) renders unchanged; flip ZONES_ENABLED to true with Z3. Active zone uses a QUIET non-red fill
  // (locked red-vocab rule: red = action only). Sleeve buttons show the +$12 add-on (pricing wired in Z3).
  const ZONES_ENABLED = true
  const mainZones = zones.filter(z => z === 'front' || z === 'back')
  const sleeveZones = zones.filter(isSleeveZone)
  const otherZones = zones.filter(z => z !== 'front' && z !== 'back' && !isSleeveZone(z)) // hat_back, future
  const zonePill = (z: string) => (
    <button key={z} onClick={() => switchView(z)}
      className={`px-4 py-1.5 rounded-full text-xs font-mono tracking-widest transition-all ${
        shirtView === z ? 'bg-gray-900 text-white' : 'bg-white text-gray-700 border border-gray-200 hover:border-gray-400'
      }`}>
      {customerZoneLabel(z).toUpperCase()}
    </button>
  )
  const zoneSelectorBar = (
    <div className="absolute bottom-5 flex flex-col items-center gap-2">
      <div className="flex gap-2 items-center">
        {mainZones.map(zonePill)}
        {/* Copy-to-Back/Front carried over from the classic toggle (front↔back convenience). Gated on Back
            being an ACTIVE zone for the current method (not merely a back photo existing), so Embroidery —
            which offers no Back — never shows a Copy-to-Back. */}
        {zones.includes('back') && shirtView === 'front' && frontHasContent && (
          <button
            onClick={() => {
              const canvas = fabricCanvasRef.current
              if (!canvas) return
              import('fabric').then(async () => {
                frontObjectsRef.current = canvas.getObjects().map((o: any) => o)
                backObjectsRef.current = await Promise.all(frontObjectsRef.current.map((o: any) => o.clone()))
              })
            }}
            className="px-3 py-1.5 rounded-full text-xs font-mono tracking-widest bg-white text-gray-700 border border-gray-200 hover:border-gray-400 transition-all">
            {t('designer.copy_to_back', 'Copy to Back')}
          </button>
        )}
        {zones.includes('back') && shirtView === 'back' && backHasContent && (
          <button
            onClick={() => {
              const canvas = fabricCanvasRef.current
              if (!canvas) return
              import('fabric').then(async () => {
                backObjectsRef.current = canvas.getObjects().map((o: any) => o)
                frontObjectsRef.current = await Promise.all(backObjectsRef.current.map((o: any) => o.clone()))
              })
            }}
            className="px-3 py-1.5 rounded-full text-xs font-mono tracking-widest bg-white text-gray-700 border border-gray-200 hover:border-gray-400 transition-all">
            {t('designer.copy_to_front', 'Copy to Front')}
          </button>
        )}
        {otherZones.map(zonePill)}
      </div>
      {sleeveZones.length > 0 && (
        <div className="flex max-w-[calc(100vw-1rem)] flex-wrap items-center justify-center gap-2 px-2">
          <span className="text-[10px] font-mono uppercase tracking-widest text-gray-400">{format(t('designer.add_sleeve_label', 'Add sleeve {method}'), { method: t('method.' + printMethod, methodLabel(printMethod)).toLowerCase() })}</span>
          {sleeveZones.map(z => (
            <button key={z} onClick={() => switchView(z)}
              className={`px-3 py-1 rounded-full text-[11px] font-mono transition-all ${
                shirtView === z ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:border-gray-400'
              }`}>
              {zoneLabel(z)} <span className="opacity-60">+${zonePricing[z] ?? 12}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )

  // Root shell. Mobile: the shirt is pinch-zoomable via the app-level two-finger
  // gesture handler (not native browser pinch), and pull-to-refresh is intentionally
  // OFF (Option A) — overscroll-behavior:none in globals.css backs that up so an
  // accidental swipe-down can't discard an in-progress design. See the authoritative
  // touch note near the top of this component (the stageScale/PTR block) + globals.css.
  // Desktop keeps h-screen exactly (lg:h-screen/lg:overflow-hidden) — parity-safe.
  return (
    <div ref={shellRef} className="designer-mobile-shell flex flex-col lg:h-screen lg:overflow-hidden text-gray-900" style={{ fontFamily: 'DM Sans, sans-serif' }}>

      {/* Graceful fallback when the product can't be loaded (unpublished/unavailable in Shopify) — a clear
          message instead of a blank, broken canvas. Covers the whole designer; the admin templates list
          flags the same mismatch with an "⚠ unavailable in Shopify" badge so it's caught before a customer. */}
      {productUnavailable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/95 p-8 text-center">
          <div className="max-w-md">
            <p className="text-xl font-bold text-gray-900">{t('designer.unavailable_title', 'This product is currently unavailable')}</p>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">{t('designer.unavailable_body', 'Sorry — this item can’t be customized right now. It may be temporarily out of stock or no longer offered. Please check back soon, or pick another product.')}</p>
          </div>
        </div>
      )}

      {/* Header — extracted to <ActionBar> (D0 restructure step 1a, move-not-
          rewrite). Phase 2: becomes the sealed "price + Save + Next" bottom bar
          + Build It → Order It → Pick Up/Ship stepper + folds in the price column. */}
      <ActionBar
        productTitle={productTitle}
        onSave={handleSaveDesign}
        loggedIn={loggedIn}
        dirty={isDirty}
        savedDesignsCount={savedDesigns.length}
        onOpenDesigns={() => setDesignsOpen(true)}
        onBeforeLogin={prepareLoginRedirect}
        onNextStep={handleNextStep}
        pricePerItem={pricePerItem ?? undefined}
        onDownloadPng={isAdmin ? downloadPng : undefined}
        loginPulse={loginPulse}
        isMobile={isMobile}
      />

      {/* Progress strip under the top bar — Build It (here) → Order It → Pick Up/Ship.
          Hidden on mobile (the shirt needs the vertical space; Next Step in the
          condensed top bar keeps the journey clear). Desktop unchanged. */}
      <div className="hidden lg:block">
        <Stepper current={1} />
      </div>

      {/* (The mobile top align strip was removed — it added a SECOND in-flow row on
          select, shrinking the shirt twice. Align now lives inside each tool's band
          edit controls; Clear All moved to the ☰ menu.) */}

      {/* Main layout. min-h-0 (mobile only) lets this flex row shrink below the shirt's
          intrinsic size so the whole column FITS the screen when the tool band is open —
          otherwise it overflows ~114px, the page becomes scrollable, and the top bar
          scrolls off (the barTop-114 trace). Desktop reverts to auto (byte-identical). */}
      <div className="flex flex-1 overflow-hidden min-h-0 lg:[min-height:auto]">

        {/* Left tool panel — DESKTOP only (mobile uses the bottom sheet below).
            Rendered conditionally (not CSS-hidden) so exactly one SelectionPanel
            is mounted → one textInputRef, one textarea. Desktop uses `flex`
            exactly as before → parity-safe. */}
        {!isMobile && (
          <aside className="w-[400px] bg-white border-r border-gray-200 flex flex-col overflow-hidden shrink-0">
            {/* Embroidery mode: Print/Embroidery toggle, only when the product supports BOTH. */}
            {methodToggle && <div className="border-b border-gray-200 p-2 shrink-0">{methodToggle}</div>}
            <div className="flex flex-1 min-h-0 overflow-hidden">
              <Rail activeTab={activeTab} onSelectTab={handleSelectTab} onProducts={() => setSwitchOpen(true)}
                hiddenKeys={railHiddenKeys} />
              <div className="flex-1 min-w-0 overflow-y-auto pt-3">
                {activeTab === 'layers' ? layersPanel : activeTab === 'names' ? namesPanel : selectionPanel}
              </div>
            </div>
          </aside>
        )}

        {/* Canvas center. The tool band sits BELOW this in the mobile column (in
            flow), so the shirt is never covered and can center normally on both
            desktop and mobile — one identical string, byte-for-byte. */}
        <section
          ref={stageAreaRef}
          onPointerDownCapture={() => {
            // Desktop: clicking the shirt blurs a focused panel control (e.g. a colour swatch) so
            // keyboard shortcuts (Delete/arrows) act in canvas context again. No-op on mobile.
            if (!isMobileRef.current) {
              const a = document.activeElement
              if (a instanceof HTMLElement && a !== document.body) a.blur()
            }
          }}
          className="flex-1 flex flex-col items-center justify-center bg-gray-50 relative overflow-hidden touch-none min-h-0 lg:[min-height:auto]">

          {/* Pinch-zoom reset — only while zoomed in (mobile). */}
          {isMobile && view.zoom > 1 && (
            <button
              type="button"
              onClick={() => setView({ zoom: 1, x: 0, y: 0 })}
              className="absolute left-3 top-3 z-30 rounded-full bg-gray-900/85 px-3 py-1.5 text-xs font-mono text-white shadow-lg"
            >
              {t('designer.reset_zoom', 'Reset zoom')}
            </button>
          )}

          {isLoading && (
            <div className="absolute inset-0 flex items-center justify-center text-gray-800 text-sm z-10">
              {t('designer.loading_canvas', 'Loading canvas...')}
            </div>
          )}

          {/* MOBILE top-right cluster — Undo/Redo (image edits) sit BY Clear all (Denise: that's
              where they make sense on the phone). Undo/Redo appear only when the selected image
              has edit history; Clear all whenever there's something to clear. Desktop has its own
              in-stage row (align + undo/redo + Clear All). */}
          {isMobile && (
            <div className="absolute right-2 top-2 z-10 flex items-center gap-1.5">
              {(() => {
                const im: any = editHistTick >= 0 ? fabricCanvas?.getActiveObject() : null
                const canU = !!(im?._editHist && im._editIdx > 0)
                const canR = !!(im?._editHist && im._editIdx < im._editHist.length - 1)
                if (!canU && !canR) return null
                return (
                  <>
                    <button type="button" title={t('designer.undo', 'Undo')} onClick={undoImageEdit} disabled={!canU || imageEditBusy}
                      className="flex items-center justify-center rounded-full border border-gray-200 bg-white/90 p-2 text-gray-700 shadow-sm backdrop-blur disabled:opacity-40">
                      <Undo2 size={15} strokeWidth={2} />
                    </button>
                    <button type="button" title={t('designer.redo', 'Redo')} onClick={redoImageEdit} disabled={!canR || imageEditBusy}
                      className="flex items-center justify-center rounded-full border border-gray-200 bg-white/90 p-2 text-gray-700 shadow-sm backdrop-blur disabled:opacity-40">
                      <Redo2 size={15} strokeWidth={2} />
                    </button>
                  </>
                )
              })()}
              {canvasObjectCount > 0 && (
                <button type="button" onClick={handleClearAll}
                  className="rounded-full border border-gray-200 bg-white/90 px-3 py-1.5 text-xs text-brand shadow-sm backdrop-blur">
                  {t('designer.clear_all_mobile', 'Clear all')}
                </button>
              )}
            </div>
          )}

          {/* Alignment toolbar — DESKTOP only now; on mobile it moves to the slim
              top strip below the header so it stops eating the shirt's space. */}
          {!isMobile && (
          <div className="shrink-0 flex items-center gap-1 mb-2 px-1 flex-wrap">
            {/* Undo/Redo for image editing (Phase 5) — enabled when the selected image has edit
                history. editHistTick forces this to re-evaluate after each edit/undo/redo.
                Hidden entirely (not just disabled) when nothing editable is selected — same rule as
                mobile — so the arrows never sit there looking broken (Denise, 2026-10-17). They come
                back the moment an image with crop / background-removal history is selected. */}
            {(() => {
              const im: any = editHistTick >= 0 ? fabricCanvas?.getActiveObject() : null
              const canU = !!(im?._editHist && im._editIdx > 0)
              const canR = !!(im?._editHist && im._editIdx < im._editHist.length - 1)
              if (!canU && !canR) return null
              return (
                <>
                  <button title={t('designer.undo_image_edit', 'Undo image edit')} disabled={!canU || imageEditBusy}
                    onPointerDown={e => { e.preventDefault(); undoImageEdit() }}
                    className="flex items-center justify-center px-2 py-1.5 rounded bg-gray-100 border border-gray-200 text-gray-700 hover:border-brand hover:text-gray-900 transition-all disabled:opacity-40 disabled:hover:border-gray-200">
                    <Undo2 size={16} strokeWidth={1.75} />
                  </button>
                  <button title={t('designer.redo_image_edit', 'Redo image edit')} disabled={!canR || imageEditBusy}
                    onPointerDown={e => { e.preventDefault(); redoImageEdit() }}
                    className="flex items-center justify-center px-2 py-1.5 rounded bg-gray-100 border border-gray-200 text-gray-700 hover:border-brand hover:text-gray-900 transition-all disabled:opacity-40 disabled:hover:border-gray-200">
                    <Redo2 size={16} strokeWidth={1.75} />
                  </button>
                  <span className="w-px h-4 bg-gray-200 mx-1" />
                </>
              )
            })()}
            <span className="text-xs text-gray-800 font-mono uppercase tracking-widest mr-1">{t('designer.align_label', 'Align:')}</span>
            {[
              // Object-alignment glyphs (Illustrator "Align" panel — boxes against a guide), distinct
              // from the Text sheet's paragraph-align (lines). Left/center/right position the object
              // horizontally; top/middle/bottom vertically, within the print area.
              { Icon: AlignStartVertical, title: t('designer.align_left', 'Align Left'), fn: 'left' },
              { Icon: AlignCenterVertical, title: t('designer.align_center', 'Align Center'), fn: 'center' },
              { Icon: AlignEndVertical, title: t('designer.align_right', 'Align Right'), fn: 'right' },
              { Icon: AlignStartHorizontal, title: t('designer.align_top', 'Align Top'), fn: 'top' },
              { Icon: AlignCenterHorizontal, title: t('designer.align_middle', 'Align Middle'), fn: 'middle' },
              { Icon: AlignEndHorizontal, title: t('designer.align_bottom', 'Align Bottom'), fn: 'bottom' },
            ].map(({ Icon, title, fn }) => (
              <button key={fn} title={title}
                onPointerDown={e => {
                  e.preventDefault()
                  alignObject(fn)
                }}
                className="flex items-center justify-center px-2 py-1.5 rounded bg-gray-100 border border-gray-200 text-gray-700 hover:border-brand hover:text-gray-900 transition-all">
                <Icon size={16} strokeWidth={1.75} />
              </button>
            ))}
            <span className="w-px h-4 bg-gray-200 mx-1" />
            {/* Zoom — magnify the shirt to place fine detail (view-only; object coordinates unchanged).
                Centered zoom; click the % to reset to 100%. */}
            {(referenceGuidesRef.current[shirtView] || []).length > 0 && (
              <>
                {/* Placement guides toggle — only on products that have reference boxes. Quiet selected
                    state (surface fill + dark text), never red: red is action-only in the designer. */}
                <button
                  title={showGuides ? t('designer.guides_hide', 'Hide placement guides') : t('designer.guides_show', 'Show placement guides (they also appear while you drag or resize)')}
                  aria-pressed={showGuides}
                  onPointerDown={e => { e.preventDefault(); toggleGuides() }}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded border text-xs font-mono transition-all ${showGuides ? 'bg-gray-900 text-white border-gray-900' : 'bg-gray-100 text-gray-700 border-gray-200 hover:border-gray-400'}`}
                >
                  <Frame size={14} strokeWidth={1.75} />
                  {t('designer.guides_label', 'Guides')}
                </button>
                <span className="w-px h-4 bg-gray-200 mx-1" />
              </>
            )}
            <button title={t('designer.zoom_out', 'Zoom out')} disabled={view.zoom <= ZOOM_MIN}
              onPointerDown={e => { e.preventDefault(); zoomTo(view.zoom - ZOOM_STEP) }}
              className="flex items-center justify-center px-2 py-1.5 rounded bg-gray-100 border border-gray-200 text-gray-700 hover:border-brand hover:text-gray-900 transition-all disabled:opacity-40 disabled:hover:border-gray-200">
              <ZoomOut size={16} strokeWidth={1.75} />
            </button>
            <button title={t('designer.zoom_reset', 'Reset zoom to 100%')}
              onPointerDown={e => { e.preventDefault(); zoomTo(1) }}
              className="min-w-[2.75rem] text-center px-1.5 py-1.5 rounded text-xs font-mono bg-gray-100 border border-gray-200 text-gray-700 hover:border-brand hover:text-gray-900 transition-all">
              {Math.round(view.zoom * 100)}%
            </button>
            <button title={t('designer.zoom_in', 'Zoom in')} disabled={view.zoom >= ZOOM_MAX}
              onPointerDown={e => { e.preventDefault(); zoomTo(view.zoom + ZOOM_STEP) }}
              className="flex items-center justify-center px-2 py-1.5 rounded bg-gray-100 border border-gray-200 text-gray-700 hover:border-brand hover:text-gray-900 transition-all disabled:opacity-40 disabled:hover:border-gray-200">
              <ZoomIn size={16} strokeWidth={1.75} />
            </button>
            <span className="w-px h-4 bg-gray-200 mx-1" />
            <button
              title={t('designer.clear_all_title', 'Clear all objects from canvas')}
              onPointerDown={e => { e.preventDefault(); handleClearAll() }}
              className="px-2 py-1 rounded text-xs font-mono bg-gray-100 border border-gray-200 text-red-500 hover:border-red-700 hover:bg-red-900/20 transition-all">
              {t('designer.clear_all', 'Clear All')}
            </button>
          </div>
          )}
          {/* Scale-to-fit wrapper (mobile only). Outer = the SCALED layout box so
            the shirt doesn't overflow; inner keeps the true 680×850 and is CSS
            transform-scaled. On desktop stageScale===1 → outer is 680×850, inner
            has NO transform → identical to rendering <CanvasStage> alone (the flex
            section centers a 680×850 box either way). Parity proves it. */}
        {/* Canvas-centering wrapper (fix): the align row above is shrink-0 and this
            takes the REMAINING space (flex-1) and centers the canvas in it. So the
            align controls are always visible (never clipped by the section's
            overflow), while the canvas stays centered. Its own overflow-hidden keeps
            an over-tall desktop canvas from spilling up over the align row. */}
        <div className="flex w-full min-h-0 flex-1 items-center justify-center overflow-hidden">
          <div style={{
            width: 680 * stageScale, height: 850 * stageScale, position: 'relative',
            // Pinch-zoom view transform (mobile). transformOrigin center so it magnifies about
            // the middle; getBoundingClientRect includes this, so Fabric stays coordinate-correct.
            transform: view.zoom !== 1 ? `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` : undefined,
            transformOrigin: 'center center',
            willChange: view.zoom !== 1 ? 'transform' : undefined,
          }}>
            <div style={{ width: 680, height: 850, transformOrigin: 'top left', transform: stageScale !== 1 ? `scale(${stageScale})` : undefined }}>
              <CanvasStage canvasRef={canvasRef} shirtImgRef={shirtImgRef} printArea={printArea} overlayUrl={zoneOverlayUrl(shirtView, selectedColor) || null} arcGuide={arcZones.has(shirtView) ? arcGuideFor(shirtView) : null} arcGuideVisible={arcGuideVisible} referenceGuides={referenceGuidesRef.current[shirtView] || []} guidesVisible={showGuides || interacting} onReady={handleCanvasReady} emptyState={emptyState} />
            </div>
            {/* "Thinking" overlay for async ops (Remove Background API round-trip, edits + their
                re-upload, converted-file uploads). Silence reads as broken; the spinner reads as
                working. Driven by imageEditBusy. */}
            {imageEditBusy && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/45 backdrop-blur-[1px]">
                <div className="flex flex-col items-center gap-2 rounded-xl bg-white/90 px-5 py-4 shadow-lg">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-gray-300 border-t-brand" />
                  <span className="text-xs font-mono text-gray-600">{t('designer.working', 'Working…')}</span>
                </div>
              </div>
            )}
          </div>
        </div>

          {/* Print Zones Z2b: the new multi-zone selector when enabled; else the classic Front/Back toggle
              (unchanged, byte-for-byte) — gated so nothing customer-facing changes until capture ships. */}
          {ZONES_ENABLED && zoneSelectorBar}
          {!ZONES_ENABLED && (
          <div className="absolute bottom-5 flex gap-2">
            <button
              onClick={() => switchView('front')}
              className={`px-4 py-1.5 rounded-full text-xs font-mono tracking-widest transition-all ${
                shirtView === 'front'
                  ? 'bg-brand text-white'
                  : 'bg-white text-gray-800 border border-gray-200'
              }`}
            >
              {t('designer.front', 'FRONT')}
            </button>
            {/* #26: appears as soon as the FRONT has content (reactive frontHasContent, not the stale
                ref). On click, freshen the front ref from the LIVE canvas first so the copy includes
                content just placed, then clone it into the back slot. */}
            {zones.includes('back') && shirtView === 'front' && frontHasContent && (
              <button
                onClick={() => {
                  const canvas = fabricCanvasRef.current
                  if (!canvas) return
                  import('fabric').then(async () => {
                    frontObjectsRef.current = canvas.getObjects().map((o: any) => o)
                    backObjectsRef.current = await Promise.all(frontObjectsRef.current.map((o: any) => o.clone()))
                  })
                }}
                className="px-3 py-1.5 rounded-full text-xs font-mono tracking-widest bg-white text-gray-800 border border-gray-200 hover:border-brand hover:text-gray-900 transition-all">
                {t('designer.copy_to_back', 'Copy to Back')}
              </button>
            )}
            {/* #26: appears as soon as the BACK has content; freshen from live, clone into the front slot. */}
            {zones.includes('back') && shirtView === 'back' && backHasContent && (
              <button
                onClick={() => {
                  const canvas = fabricCanvasRef.current
                  if (!canvas) return
                  import('fabric').then(async () => {
                    backObjectsRef.current = canvas.getObjects().map((o: any) => o)
                    frontObjectsRef.current = await Promise.all(backObjectsRef.current.map((o: any) => o.clone()))
                  })
                }}
                className="px-3 py-1.5 rounded-full text-xs font-mono tracking-widest bg-white text-gray-800 border border-gray-200 hover:border-brand hover:text-gray-900 transition-all">
                {t('designer.copy_to_front', 'Copy to Front')}
              </button>
            )}
            {zones.includes('back') && (
              <button
                onClick={() => switchView('back')}
                className={`px-4 py-1.5 rounded-full text-xs font-mono tracking-widest transition-all ${
                  shirtView === 'back'
                    ? 'bg-brand text-white'
                    : 'bg-white text-gray-800 border border-gray-200'
                }`}
              >
                {t('designer.back', 'BACK')}
              </button>
            )}
          </div>
          )}
        </section>

        {/* Right panel */}
        <aside className="w-64 bg-white border-l border-gray-200 hidden lg:flex lg:flex-col gap-4 p-4 overflow-y-auto shrink-0">
          <h2 className="font-black text-lg tracking-widest">{t('designer.product_heading', 'PRODUCT')}</h2>

          <div className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between text-gray-800">
              <span>{t('designer.product_label', 'Product')}</span>
              <span className="text-gray-900 text-right text-xs max-w-[120px] truncate">{productTitle}</span>
            </div>
            <div className="flex justify-between text-gray-800">
              <span>{t('designer.color_label', 'Color')}</span>
              <span className="text-gray-900 text-xs">{selectedColor || '—'}</span>
            </div>
            {/* Color swatches */}
            {!product && (
              <div className="flex gap-2 flex-wrap">
                {[1, 2, 3, 4, 5, 6].map(i => (
                  <div key={i} className="w-8 h-8 rounded-full bg-gray-200 animate-pulse" />
                ))}
              </div>
            )}
            {product && colors.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {colors.map(color => (
                  <div key={color} className="relative group">
                    <button
                      onClick={() => handleColorSelect(color)}
                      title={color}
                      aria-label={color}
                      style={
                        templateColors[color]?.swatch_image_url
                          ? {
                              backgroundImage: `url(${templateColors[color]!.swatch_image_url})`,
                              backgroundSize: 'cover',
                              backgroundPosition: 'center',
                              border: '1px solid #555',
                            }
                          : {
                              // Template hex first; COLOR_HEX_MAP fallback for non-templated products.
                              background: templateColors[color]?.hex || COLOR_HEX_MAP[color] || '#888',
                              border: ['White', 'Natural'].includes(color) ? '1px solid #555' : 'none',
                            }
                      }
                      className={`w-8 h-8 rounded-full transition-all hover:scale-110 ${
                        selectedColor === color
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-[#161616]' // selected = quiet non-red (locked red-vocabulary rule)
                          : ''
                      }`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* Price is folded into the top action bar now ("$X.XX each", neutral);
              the full Blank + Front/Back Print breakdown lives on the Order step,
              along with quantity + order total. */}
        </aside>
      </div>

      {/* Mobile tool band — an IN-FLOW fixed-height band + Rail strip at the bottom
          of the column (never overlays the shirt). Mounted only on mobile, so it
          owns the single SelectionPanel. */}
      {isMobile && (
        <MobileToolBand open={bandOpen} activeTab={activeTab} onSelectTab={bandSelectTab} onProducts={() => setSwitchOpen(true)} hiddenKeys={railHiddenKeys} methodToggle={methodToggle}>
          {mobileBandContent}
        </MobileToolBand>
      )}

      <MyDesignsDrawer
        open={designsOpen}
        designs={savedDesigns}
        loading={designsLoading}
        onClose={() => setDesignsOpen(false)}
        onOpenDesign={openSavedDesign}
        onUseOnProduct={(d) => { setDesignsOpen(false); setPortDesign(d) }}
        onDelete={deleteSavedDesign}
      />

      <ProductPickerModal
        open={!!portDesign}
        onClose={() => setPortDesign(null)}
        excludeProductId={portDesign?.productId ?? null}
        preferCategory={loadedTemplateRef.current?.category ?? null}
        subtitle={portDesign ? `Re-fit "${portDesign.name || portDesign.productTitle || 'your design'}" onto:` : undefined}
        onPick={(target) => { if (portDesign) openSavedOnProduct(portDesign, target) }}
      />

      {/* D2.5 switch-garment: the Products rail opens this on the CURRENT design; picking re-fits it
          onto the new garment (excludes the product you're already on). */}
      <ProductPickerModal
        open={switchOpen}
        onClose={() => setSwitchOpen(false)}
        excludeProductId={product?.id ?? null}
        preferCategory={loadedTemplateRef.current?.category ?? null}
        subtitle={t('designer.switch_subtitle', 'Switch this design to another garment — it re-fits onto:')}
        onPick={(target) => { void switchToProduct(target) }}
      />

      {/* Grab 'n Go deep link: "Put it on something" — the garment picker that opens on load so the FIRST
          decision is the garment. Lists only garments that can produce the linked design (incl. the one on
          screen, tagged); picking one places the design fresh there. */}
      {/* On-page notice (D-34): every former notify() in the designer lands here. */}
      <Notice notice={notice} onClose={closeNotice} />

      <ProductPickerModal
        open={chooseOpen}
        mode="choose"
        onClose={() => setChooseOpen(false)}
        currentProductId={product?.id ?? null}
        allowedMethods={placeDecal?.supportedMethods ?? null}
        preferCategory={loadedTemplateRef.current?.category ?? null}
        title={placeDecal ? t('designer.choose_title', 'Put it on something') : t('designer.choose_title_blank', 'Choose a product')}
        subtitle={placeDecal
          ? t('designer.choose_subtitle', 'Pick the garment for this design. You can switch again any time from Products.')
          : t('designer.choose_subtitle_blank', 'Pick what you want to design. You can switch any time from Products.')}
        hint={placeDecal ? undefined : t('designer.choose_hint_blank', 'Not sure yet? Close this to start on the garment behind the list.')}
        onPick={chooseProduct}
      />

      {/* "Preview at print size" (Lens 1): the selected raster upload rendered at true print scale. */}
      <PrintSizePreview open={!!printPreview} data={printPreview} onClose={() => setPrintPreview(null)} />
    </div>
  )
}
