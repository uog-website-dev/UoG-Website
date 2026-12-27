import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { backendRequest, readBody, validHost } from "@/assistant-backend";

export async function GET(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!validHost(host)) return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  const session = secret ? await getToken({ req: request, secret }) : null;
  const token = typeof session?.accessToken === "string" ? session.accessToken : null;
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const query = request.nextUrl.searchParams.get("q") ?? "";
  const supplied = request.headers.get("x-request-id") ?? "";
  const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(supplied) ? supplied : crypto.randomUUID();
  const upstream = await backendRequest({
    host,
    path: `/api/v1/site-context/assistant/conversations/?q=${encodeURIComponent(query)}`,
    method: "GET",
    accessToken: token,
    requestId,
    timeoutMs: 12_000,
  });
  const text = await readBody(upstream.stream);
  let parsed: unknown = { detail: "Conversations are unavailable." };
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { detail: "Conversations are unavailable." };
  }
  const response = NextResponse.json(parsed, { status: upstream.status });
  const returnedId = String(upstream.headers["x-request-id"] || "");
  response.headers.set("X-Request-ID", /^[0-9a-f-]{36}$/i.test(returnedId) ? returnedId : requestId);
  return response;
}

export async function DELETE(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!validHost(host)) return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  const session = secret ? await getToken({ req: request, secret }) : null;
  const token = typeof session?.accessToken === "string" ? session.accessToken : null;
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const supplied = request.headers.get("x-request-id") ?? "";
  const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(supplied) ? supplied : crypto.randomUUID();
  const upstream = await backendRequest({
    host,
    path: "/api/v1/site-context/assistant/conversations/",
    method: "DELETE",
    accessToken: token,
    requestId,
    timeoutMs: 12_000,
  });
  if (upstream.status === 204) {
    const empty = new NextResponse(null, { status: 204 });
    empty.headers.set("X-Request-ID", requestId);
    return empty;
  }
  const text = await readBody(upstream.stream);
  let parsed: unknown = { detail: "Conversations are unavailable." };
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { detail: "Conversations are unavailable." };
  }
  return NextResponse.json(parsed, { status: upstream.status });
}
