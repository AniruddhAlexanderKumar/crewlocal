import { NextResponse } from 'next/server';
import { authOrigin } from './auth.mjs';

export function sameOrigin(request: Request) {
  return request.headers.get('origin') === authOrigin();
}

export function formRedirect(location: string) {
  return new NextResponse(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });
}

export function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
