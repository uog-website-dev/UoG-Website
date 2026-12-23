import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

import { backendRequest, readBody, validHost } from "@/assistant-backend";

function cleanName(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 80);
}

export async function GET(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!validHost(host)) {
    return NextResponse.json({ signed_in: false, name: "" }, { status: 404 });
  }
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  const session = secret ? await getToken({ req: request, secret }) : null;
  const accessToken = typeof session?.accessToken === "string" ? session.accessToken : null;
  if (!accessToken) {
    const response = NextResponse.json({ signed_in: false, name: "" });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  try {
    const upstream = await backendRequest({
      host,
      path: "/api/me/",
      method: "GET",
      accessToken,
      timeoutMs: 12_000,
    });
    const text = await readBody(upstream.stream);
    const body = upstream.status === 200 ? JSON.parse(text) as { name?: unknown; username?: unknown } : null;
    const name = cleanName(body?.name) || cleanName(body?.username);
    const response = NextResponse.json({ signed_in: Boolean(name) || upstream.status === 200, name });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    const response = NextResponse.json({ signed_in: false, name: "" });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
