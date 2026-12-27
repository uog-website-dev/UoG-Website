import { NextRequest, NextResponse } from "next/server";

import { getAccessToken } from "@/access-token";

export async function GET(request: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const query = request.nextUrl.searchParams.get("q") ?? "";
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  const upstream = await fetch(`${base}/v1/sites/${siteId}/assistant/conversations/?q=${encodeURIComponent(query)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  const parsed = await upstream.json().catch(() => ({ detail: "Conversations are unavailable." }));
  return NextResponse.json(parsed, { status: upstream.status });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  const upstream = await fetch(`${base}/v1/sites/${siteId}/assistant/conversations/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (upstream.status === 204) return new NextResponse(null, { status: 204 });
  const parsed = await upstream.json().catch(() => ({ detail: "Conversations are unavailable." }));
  return NextResponse.json(parsed, { status: upstream.status });
}
