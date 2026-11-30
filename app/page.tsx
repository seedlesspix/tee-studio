import { redirect } from "next/navigation";

// There is no landing page: create.tshirtdeli.com IS the designer. Every visit to the root goes straight to
// /designer with its query intact (pre-launch review D-1, 2026-11-30 — the root used to show the Next.js
// starter page, and the store's FAQ links customers here). A bare visit opens the default garment with the
// product picker; the Grab 'n Go deep links (?design=T2491, optionally &garment=3001&color=Black, 2026-10-16)
// keep working because the designer owns their resolution (app/lib/deepLink.ts). A server redirect (307) adds
// no history entry, so browser Back from the designer returns to wherever the customer came from.
export default async function Home({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = (await searchParams) ?? {};
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === "string") qs.set(k, v);
    else if (Array.isArray(v) && typeof v[0] === "string") qs.set(k, v[0]);
  }
  const q = qs.toString();
  redirect(q ? `/designer?${q}` : "/designer");
}
