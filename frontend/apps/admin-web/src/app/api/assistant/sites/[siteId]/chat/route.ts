import { NextRequest, NextResponse } from "next/server";

import { getAccessToken } from "@/access-token";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function siteIdOf(value: string) {
  const siteId = Number(value);
  return Number.isSafeInteger(siteId) && siteId > 0 ? siteId : null;
}

function requestIdOf(request: NextRequest) {
  const supplied = request.headers.get("x-request-id") ?? "";
  return UUID.test(supplied) ? supplied : crypto.randomUUID();
}

function clientAddress(request: NextRequest) {
  const real = request.headers.get("x-real-ip")?.trim() ?? "";
  if (isIp(real)) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return isIp(forwarded) ? forwarded : "";
}

function isIp(value: string) {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) || value.includes(":");
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const requestId = requestIdOf(request);
  const { siteId: raw } = await params;
  const siteId = siteIdOf(raw);
  if (!siteId) return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload.message !== "string") {
    return NextResponse.json({ detail: "Enter a question." }, { status: 400 });
  }
  const stream = payload.stream === true;
  const body = JSON.stringify({
    message: payload.message,
    history: Array.isArray(payload.history) ? payload.history.slice(-12) : [],
    conversation_id: typeof payload.conversation_id === "string" ? payload.conversation_id : "",
    stream,
  });
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  try {
    const upstream = await fetch(`${base}/v1/sites/${siteId}/assistant/chat/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: stream ? "text/event-stream" : "application/json",
        "X-Request-ID": requestId,
        ...(clientAddress(request) ? { "X-Real-IP": clientAddress(request) } : {}),
      },
      body,
      cache: "no-store",
      signal: request.signal,
    });
    const contentType = upstream.headers.get("content-type") || "";
    const returnedId = upstream.headers.get("x-request-id");
    const echoedId = returnedId && UUID.test(returnedId) ? returnedId : requestId;
    if (stream && upstream.ok && contentType.includes("text/event-stream") && upstream.body) {
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "private, no-store",
          "X-Accel-Buffering": "no",
          "X-Request-ID": echoedId,
        },
      });
    }
    const parsed = await upstream.json().catch(() => ({ detail: "The assistant could not answer just now." }));
    const response = NextResponse.json(parsed, { status: upstream.ok && stream ? 502 : upstream.status });
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Request-ID", echoedId);
    return response;
  } catch {
    return NextResponse.json({ detail: "The assistant could not answer just now." }, { status: 503 });
  }
}
