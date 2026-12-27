import { NextRequest, NextResponse } from "next/server";
import { backendRequest, clientAddress, readBody, validHost } from "@/assistant-backend";

export async function POST(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!validHost(host)) {
    return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  }
  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") {
    return NextResponse.json({ detail: "Choose like or dislike." }, { status: 400 });
  }
  try {
    const upstream = await backendRequest({
      host,
      path: "/api/v1/site-context/assistant/feedback/",
      method: "POST",
      body: JSON.stringify(payload),
      clientIp: clientAddress(request),
      timeoutMs: 12_000,
    });
    const text = await readBody(upstream.stream);
    let parsed: unknown = { detail: "The rating could not be saved." };
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { detail: "The rating could not be saved." };
    }
    const response = NextResponse.json(parsed, { status: upstream.status });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ detail: "The rating could not be saved." }, { status: 503 });
  }
}
