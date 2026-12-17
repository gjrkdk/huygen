import { NextResponse, type NextRequest } from "next/server";
import { askedPathHeader } from "@/lib/return-path";

export function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(askedPathHeader, `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/((?!_next/|v1/|api/|mcp$|mcp/|health$|\\.well-known/|sign-in|sign-up|favicon.ico).*)"],
};
