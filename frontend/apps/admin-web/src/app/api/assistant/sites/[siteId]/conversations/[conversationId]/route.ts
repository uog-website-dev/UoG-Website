import { NextRequest, NextResponse } from "next/server";

import { getAccessToken } from "@/access-token";

async function proxy(request: NextRequest, siteId: string, conversationId: string, method: "GET" | "PATCH" | "DELETE") {
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  const upstream = await fetch(`${base}/v1/sites/${siteId}/assistant/conversations/${conversationId}/`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(method === "PATCH" ? { "Content-Type": "application/json" } : {}),
    },
    body: method === "PATCH" ? await request.text() : undefined,
    cache: "no-store",
  });
  if (upstream.status === 204) return new NextResponse(null, { status: 204 });
  const parsed = await upstream.json().catch(() => ({ detail: "The conversation is unavailable." }));
  return NextResponse.json(parsed, { status: upstream.status });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ siteId: string; conversationId: string }> }) {
  const { siteId, conversationId } = await params;
  return proxy(request, siteId, conversationId, "GET");
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ siteId: string; conversationId: string }> }) {
  const { siteId, conversationId } = await params;
  return proxy(request, siteId, conversationId, "PATCH");
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ siteId: string; conversationId: string }> }) {
  const { siteId, conversationId } = await params;
  return proxy(request, siteId, conversationId, "DELETE");
}
