import { NextRequest, NextResponse } from "next/server";
import { backendRequest, readBody, validHost } from "@/assistant-backend";

export async function GET(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!validHost(host)) {
    return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  }
  try {
    const upstream = await backendRequest({
      host,
      path: "/api/v1/site-context/assistant/appearance/",
      method: "GET",
      timeoutMs: 12_000,
    });
    const text = await readBody(upstream.stream);
    let parsed: unknown = { display_name: "", color: "", panel_width: 360 };
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { display_name: "", color: "", panel_width: 360 };
    }
    const response = NextResponse.json(parsed, { status: upstream.status });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ display_name: "", color: "", panel_width: 360 });
  }
}
