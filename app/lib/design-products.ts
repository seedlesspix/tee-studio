// Ephemeral design products (Phase 4 Days 4–6). Server-only.
//
// The DB (design_orders) is the source of truth; the Shopify product created
// here is a DISPOSABLE RENDERING of one design so the cart can sell it —
// per-size variants at a single folded price (closes BLOCKER-3: size is a
// real variant, not a text property). Reorders RECREATE the product; the
// Day-7 retention job deletes old ones — but ONLY behind the
// paid-or-cart-expired gates, because productDelete silently empties any
// live cart holding the product (Day-1 probe 7b).
//
// Lifecycle (revised Day 6 after the cart-requirement correction; every step
// probe-verified against the live store):
//   productSet (channel-invisible at creation, ~23 pts; seo.hidden=1 so the
//     product never appears in store search or the sitemap)
//   → publishablePublish to the ONLINE STORE (~10 pts) — REQUIRED for the
//     customer's session cart: carts have an owning channel, and the Online
//     Store cart only accepts merchandise published to the Online Store
//     (probed: /cart/add.js AND Storefront cartLinesAdd both reject
//     headless-only variants with "cannot find"/"does not exist")
//   → the customer's own /cart/add.js (cookie-forwarded, same-site via
//     create.tshirtdeli.com) joins the design to their REAL cart, mixed with
//     off-the-shelf products; checkout is native Shopify from /cart.
//
// Visibility trade (approved 2026-07-16, revising the original hard
// requirement): Online Store publication exposes the product in
// /products.json + its direct URL for the shopping window; seo.hidden kills
// search/sitemap; no collections; the retention job ends the exposure.
//
// The design_order_id rides in two places: a product tag (cleanup jobs map
// product → design without a schema change) and a cart line-item property
// (which is what the ORDERS_PAID webhook reads).

import type { BlankVariant } from './blankSkus'
import { adminGraphQL, PUBLICATION_ONLINE_STORE } from './shopify-admin'
import { normalizeTiers, type VolumeTier } from './volumeTiers'

// Cleanup jobs find these products by tag. NOTE (proven Days 4–5): tag values
// containing a colon MUST be quoted in Admin search syntax —
//   query: "tag:'design_order:<uuid>'"   ← finds it
//   query: "tag:design_order:<uuid>"     ← silently returns nothing
export const DESIGN_PRODUCT_TAG = '_design_product'
// Website team's filter tag (asked 2026-12-05): their theme snippets (noindex, catalog exclusions) key on it.
// Purely additive — our own lookups key on DESIGN_PRODUCT_TAG / design_order:<uuid>, never on this one.
export const PREPSTATION_ORDER_TAG = 'prepstation-order'

type ProductSetResult = {
  productSet: {
    product: {
      id: string
      handle: string
      variants: { nodes: Array<{ id: string; title: string }> }
    } | null
    userErrors: Array<{ field: string[] | null; message: string }>
  }
}

type PublishResult = {
  publishablePublish: {
    userErrors: Array<{ field: string[] | null; message: string }>
  }
}

export type CreateDesignProductInput = {
  designOrderId: string
  title: string // customer-facing at checkout, e.g. "Custom Cotton Tee"
  price: number // single price for every size (blank + print charges)
  sizes: string[] // in Shopify variant order — never sorted
  previewUrls: string[] // public PNG URLs (front/back) → product media
  volumeTiers?: VolumeTier[] // this garment's per-product volume ladder → the volume.tiers metafield the discount Function reads
  skusBySize?: Record<string, string | null> // size → the BLANK garment variant's SKU (see app/lib/blankSkus.ts); null/absent = no SKU
}

export type DesignProduct = {
  productId: string
  handle: string
  variantsBySize: Record<string, string> // size → variant GID
}

// ⚠ productSet is a FULL-REPLACE operation (see CLAUDE.md "Full-replace APIs
// reset unspecified fields"). This function only ever CREATES. If a future
// path updates an existing product by id (reorder-recreates, retention), it
// must re-assert the complete intended state — productType, the seo.hidden
// metafield, ALL THREE tags, status — or the omissions silently reset and the
// product reappears in search / collections.
export async function createDesignProduct(
  input: CreateDesignProductInput
): Promise<DesignProduct> {
  if (input.sizes.length === 0) throw new Error('createDesignProduct: no sizes')
  const price = input.price.toFixed(2)

  // seo.hidden=1: out of Online Store search + sitemap once published.
  const metafields: Array<{ namespace: string; key: string; type: string; value: string }> = [
    { namespace: 'seo', key: 'hidden', type: 'number_integer', value: '1' },
  ]
  // volume.tiers (JSON): this garment's volume-discount ladder, copied from its product_templates row.
  // The Shopify product-discount Function reads THIS metafield at checkout to apply the % (per-product
  // tiers ride on the product itself — no tags, single source of truth = the template config). Only set
  // when there are real tiers; a product with no metafield simply gets no volume discount.
  const tiers = normalizeTiers(input.volumeTiers)
  if (tiers.length) {
    metafields.push({ namespace: 'volume', key: 'tiers', type: 'json', value: JSON.stringify(tiers) })
  }

  const data = await adminGraphQL<ProductSetResult>(
    `mutation ($input: ProductSetInput!) {
      productSet(input: $input) {
        product {
          id
          handle
          variants(first: 50) { nodes { id title } }
        }
        userErrors { field message }
      }
    }`,
    {
      input: {
        title: input.title,
        status: 'ACTIVE', // sellable; invisible until published
        // seo.hidden (live-verified control-pair probe 2026-07-16): hides search, but NOT the auto
        // /collections/all browse page — that's what the productType below closes. Plus volume.tiers
        // when this garment has a volume ladder (built above).
        metafields,
        // A merchant-created collection with handle `all` REPLACES Shopify's
        // auto all-products collection, and automated-collection rules
        // support "Product type is not equal to" — this type is the
        // discriminator that keeps design products out of /collections/all
        // (Denise-side collection, see BUILD_PLAN Day 6). Also gives admin
        // product-list filtering for free.
        productType: 'Custom Design',
        tags: [DESIGN_PRODUCT_TAG, PREPSTATION_ORDER_TAG, `design_order:${input.designOrderId}`],
        productOptions: [
          {
            name: 'Size',
            position: 1,
            values: input.sizes.map((name) => ({ name })),
          },
        ],
        variants: input.sizes.map((size) => ({
          optionValues: [{ optionName: 'Size', name: size }],
          price,
          // The blank's SKU so the Shopify order / pick list names the garment to pull (2026-12-07).
          ...(input.skusBySize?.[size] ? { sku: input.skusBySize[size] } : {}),
        })),
        files: input.previewUrls.map((url) => ({
          originalSource: url,
          contentType: 'IMAGE',
        })),
      },
    }
  )

  const errors = data.productSet.userErrors
  if (errors.length > 0 || !data.productSet.product) {
    throw new Error(
      `createDesignProduct: ${errors.map((e) => e.message).join('; ') || 'no product returned'}`
    )
  }

  const product = data.productSet.product
  const variantsBySize: Record<string, string> = {}
  for (const v of product.variants.nodes) variantsBySize[v.title] = v.id

  // Every requested size must have come back as a variant — a partial product
  // would sell some sizes and silently drop others.
  const missing = input.sizes.filter((s) => !variantsBySize[s])
  if (missing.length > 0) {
    await deleteDesignProduct(product.id).catch(() => {})
    throw new Error(`createDesignProduct: variants missing for sizes ${missing.join(', ')}`)
  }

  return { productId: product.id, handle: product.handle, variantsBySize }
}

// Shopify processes product media (the design preview) ASYNCHRONOUSLY after productSet — typically
// ~5-8s to fetch the Supabase PNG and build the CDN rendition. Until it's READY the product has no
// featured image, so a cart line added in that window renders BLANK (looks like the design was dropped —
// Denise, embroidery Dad Hat 2026-08-07). This best-effort poll waits for the preview to finish before
// the customer is handed to /cart. Capped + non-throwing: on timeout/failure we proceed anyway (the
// image still self-heals on a later cart refresh), so this never blocks a real cart-add.
/**
 * The blank garment's variants (sku + Color/Size options) for blankSkusBySize. Best-effort: a failed
 * fetch returns [] so a Shopify hiccup can never block the cart-add (the design product just carries no SKU).
 */
export async function fetchBlankVariants(productGid: string): Promise<BlankVariant[]> {
  try {
    const data = await adminGraphQL<{ product: { variants: { nodes: BlankVariant[] } } | null }>(
      `query BlankVariants($id: ID!) {
        product(id: $id) { variants(first: 250) { nodes { sku title selectedOptions { name value } } } }
      }`,
      { id: productGid },
    )
    return data.product?.variants.nodes ?? []
  } catch (e) {
    console.warn('[design-products] blank variants fetch failed:', (e as Error).message)
    return []
  }
}

/** Is the product currently published to the given publication (Online Store by default)? */
export async function isPublishedOn(productId: string, publicationId: string = PUBLICATION_ONLINE_STORE): Promise<boolean> {
  const data = await adminGraphQL<{ product: { publishedOnPublication: boolean } | null }>(
    `query PublishedOn($id: ID!, $pub: ID!) { product(id: $id) { publishedOnPublication(publicationId: $pub) } }`,
    { id: productId, pub: publicationId },
  )
  return data.product?.publishedOnPublication === true
}

/**
 * Publish to the Online Store and make it STICK. 2026-12-07 incident: a store-side automation (set up by
 * the website team on the day they asked for checkout products to be "created unpublished") unpublishes
 * every newly created tagged product within ~3 s of creation — AFTER our publish — so the cart could not
 * find a single design variant and every add failed. Proven with a throwaway product: published 20:54:23Z,
 * unpublished 20:54:26Z; a LATER re-publish stays (the trigger is "product created", not "published").
 * So: publish, then watch for a few seconds and re-publish if the state is reverted, until it has held
 * for two consecutive checks. The cart REQUIRES Online Store publication (CLAUDE.md: never unpublish).
 */
export async function publishAndHold(
  productId: string,
  opts?: { rounds?: number; delayMs?: number },
): Promise<{ republished: number }> {
  const rounds = opts?.rounds ?? 5
  const delayMs = opts?.delayMs ?? 2000
  await publishProduct(productId)
  let republished = 0
  let held = 0
  for (let i = 0; i < rounds; i++) {
    await new Promise((r) => setTimeout(r, delayMs))
    if (await isPublishedOn(productId)) {
      held++
      if (held >= 2) break
      continue
    }
    held = 0
    republished++
    console.warn(`[design-products] ${productId} was unpublished from the Online Store after creation — re-publishing (${republished})`)
    await publishProduct(productId)
  }
  return { republished }
}

export async function waitForMediaReady(
  productId: string,
  opts?: { attempts?: number; delayMs?: number }
): Promise<boolean> {
  const attempts = opts?.attempts ?? 10
  const delayMs = opts?.delayMs ?? 800
  for (let i = 0; i < attempts; i++) {
    let nodes: Array<{ status?: string | null }> = []
    try {
      const data = await adminGraphQL<{
        product: { media: { nodes: Array<{ status?: string | null }> } } | null
      }>(
        `query ($id: ID!) {
          product(id: $id) { media(first: 10) { nodes { ... on MediaImage { status } } } }
        }`,
        { id: productId }
      )
      nodes = data.product?.media.nodes ?? []
    } catch {
      return false // transport hiccup — don't hold the cart-add hostage
    }
    if (nodes.length === 0) return true // nothing to wait for
    if (nodes.some((n) => n.status === 'FAILED')) return false
    if (nodes.every((n) => !n.status || n.status === 'READY')) return true
    await new Promise((r) => setTimeout(r, delayMs))
  }
  return false
}

export async function publishProduct(
  productId: string,
  publicationId: string = PUBLICATION_ONLINE_STORE
): Promise<void> {
  const data = await adminGraphQL<PublishResult>(
    `mutation ($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }`,
    { id: productId, input: [{ publicationId }] }
  )
  const errors = data.publishablePublish.userErrors
  if (errors.length > 0) {
    throw new Error(`publishProduct: ${errors.map((e) => e.message).join('; ')}`)
  }
}

export async function deleteDesignProduct(productId: string): Promise<void> {
  const data = await adminGraphQL<{
    productDelete: { userErrors: Array<{ message: string }> }
  }>(
    `mutation ($input: ProductDeleteInput!) {
      productDelete(input: $input) { userErrors { message } }
    }`,
    { input: { id: productId } }
  )
  const errors = data.productDelete.userErrors
  if (errors.length > 0) {
    throw new Error(`deleteDesignProduct: ${errors.map((e) => e.message).join('; ')}`)
  }
}

// NOTE: the Day-4/5 server-side Storefront cart (createCartForDesign →
// checkoutUrl) was deleted in the Day-6 revision — carts have an owning
// channel, so a server-created Storefront cart could never merge with the
// customer's real Online Store cart. The cart handoff now happens in
// /api/design-orders/[id]/add-to-cart via the customer's own session.

// Every ephemeral design product on the store (paginated, capped), with the design_orders id parsed
// from its `design_order:<uuid>` tag. Shared by the retention cron (which deletes aged products) and the
// stale-carts cron (which must NOT delete a row whose product still exists — a live cart could still
// check it out). Throws on any Shopify error so callers can fail closed.
export type DesignProductNode = {
  id: string; title: string; handle: string; createdAt: string; tags: string[]; designOrderId: string | null
}
export async function listDesignProducts(maxPages = 10): Promise<DesignProductNode[]> {
  const products: DesignProductNode[] = []
  let cursor: string | null = null
  for (let page = 0; page < maxPages; page++) {
    const data: {
      products: {
        nodes: Array<{ id: string; title: string; handle: string; createdAt: string; tags: string[] }>
        pageInfo: { hasNextPage: boolean; endCursor: string | null }
      }
    } = await adminGraphQL(
      `query($q: String!, $cursor: String) {
        products(first: 100, query: $q, after: $cursor) {
          nodes { id title handle createdAt tags }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { q: `tag:${DESIGN_PRODUCT_TAG}`, cursor }
    )
    for (const n of data.products.nodes) {
      products.push({ ...n, designOrderId: n.tags.find((t) => t.startsWith('design_order:'))?.slice('design_order:'.length) ?? null })
    }
    if (!data.products.pageInfo.hasNextPage) break
    cursor = data.products.pageInfo.endCursor
  }
  return products
}
