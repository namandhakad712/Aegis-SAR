/**
 * Request observability: one JSON log line per /api request with a stable
 * request id echoed back to the client via `x-request-id`.
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const requestId = crypto.randomUUID();
  const response = NextResponse.next();
  response.headers.set('x-request-id', requestId);

  console.log(
    JSON.stringify({
      lvl: 'info',
      req: requestId,
      m: request.method,
      path: request.nextUrl.pathname,
      qs: request.nextUrl.search || undefined,
      t: new Date().toISOString(),
    })
  );

  return response;
}

export const config = {
  matcher: ['/api/:path*'],
};
