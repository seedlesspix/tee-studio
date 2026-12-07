import { type NextRequest } from 'next/server'
import { updateSession } from './app/lib/supabase/middleware'

export async function proxy(request: NextRequest) {
  // Admin deep links (e.g. a Shopify order's `_PrepStation files` property → /admin/orders?order=<id>): the
  // admin layout is a server component with no view of the URL, so stamp it here for the login redirect.
  const { pathname, search } = request.nextUrl
  if (pathname.startsWith('/admin/') || pathname === '/admin') {
    request.headers.set('x-admin-from', pathname + search)
  }
  return await updateSession(request)
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|fonts/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
