import { NextRequest, NextResponse } from "next/server";

import { getAccessToken } from "@/access-token";

function clientAddress(request: NextRequest) {
  const real = request.headers.get("x-real-ip")?.trim() ?? "";
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(real) || real.includes(":")) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(forwarded) || forwarded.includes(":") ? forwarded : "";
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const { siteId: raw } = await params;
  const siteId = Number(raw);
  if (!Number.isSafeInteger(siteId) || siteId < 1) {
    return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  }
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") {
    return NextResponse.json({ detail: "Choose like or dislike." }, { status: 400 });
  }
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  try {
    const upstream = await fetch(`${base}/v1/sites/${siteId}/assistant/feedback/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(clientAddress(request) ? { "X-Real-IP": clientAddress(request) } : {}),
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    const parsed = await upstream.json().catch(() => ({ detail: "The rating could not be saved." }));
    const response = NextResponse.json(parsed, { status: upstream.status });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ detail: "The rating could not be saved." }, { status: 502 });
  }
}
