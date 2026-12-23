import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { backendRequest, readBody, validHost } from "@/assistant-backend";

async function accessToken(request: NextRequest) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  const session = secret ? await getToken({ req: request, secret }) : null;
  return typeof session?.accessToken === "string" ? session.accessToken : null;
}

async function proxy(request: NextRequest, conversationId: string, method: "GET" | "PATCH" | "DELETE") {
  const host = request.headers.get("host") ?? "";
  if (!validHost(host)) return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  const token = await accessToken(request);
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const supplied = request.headers.get("x-request-id") ?? "";
  const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(supplied) ? supplied : crypto.randomUUID();
  const upstream = await backendRequest({
    host,
    path: `/api/v1/site-context/assistant/conversations/${conversationId}/`,
    method,
    body: method === "PATCH" ? await request.text() : "",
    accessToken: token,
    requestId,
    timeoutMs: 12_000,
  });
  const returnedId = String(upstream.headers["x-request-id"] || "");
  const echoedId = /^[0-9a-f-]{36}$/i.test(returnedId) ? returnedId : requestId;
  if (upstream.status === 204) {
    const empty = new NextResponse(null, { status: 204 });
    empty.headers.set("X-Request-ID", echoedId);
    return empty;
  }
  const text = await readBody(upstream.stream);
  let parsed: unknown = { detail: "The conversation is unavailable." };
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { detail: "The conversation is unavailable." };
  }
  const response = NextResponse.json(parsed, { status: upstream.status });
  response.headers.set("X-Request-ID", echoedId);
  return response;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  return proxy(request, conversationId, "GET");
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  return proxy(request, conversationId, "PATCH");
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  return proxy(request, conversationId, "DELETE");
}
