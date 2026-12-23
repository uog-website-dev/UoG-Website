import { NextRequest, NextResponse } from "next/server";

import { getAccessToken } from "@/access-token";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const { siteId: raw } = await params;
  const siteId = Number(raw);
  if (!Number.isSafeInteger(siteId) || siteId < 1) {
    return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  }
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  try {
    const upstream = await fetch(`${base}/v1/sites/${siteId}/assistant/appearance/`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const parsed = await upstream.json().catch(() => ({ detail: "The assistant is unavailable." }));
    const response = NextResponse.json(parsed, { status: upstream.status });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 502 });
  }
}
