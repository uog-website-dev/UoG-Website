import { NextResponse } from "next/server";

import { getAccessToken } from "@/access-token";

function cleanName(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 80);
}

export async function GET() {
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ signed_in: false, name: "" }, { status: 401 });
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  try {
    const upstream = await fetch(`${base}/me/`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const body = upstream.ok ? await upstream.json().catch(() => null) as { name?: unknown; username?: unknown } | null : null;
    const name = cleanName(body?.name) || cleanName(body?.username);
    const response = NextResponse.json({ signed_in: upstream.ok, name });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json({ signed_in: true, name: "" }, { status: 502 });
  }
}
