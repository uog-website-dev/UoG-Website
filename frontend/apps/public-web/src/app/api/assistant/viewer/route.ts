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
    if (upstream.status === 401 || upstream.status === 403) {
      const response = NextResponse.json({ signed_in: false, name: "" });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if (upstream.status !== 200) throw new Error("Identity unavailable");
    const body = JSON.parse(text) as { name?: unknown; username?: unknown };
    const name = cleanName(body?.name) || cleanName(body?.username);
    const response = NextResponse.json({ signed_in: true, name, identity: cleanName(body?.username) });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    // The identity could not be confirmed (timeout, backend error). Say so
    // instead of reporting "signed out", so the client keeps its known viewer.
    const response = NextResponse.json({ detail: "Identity unavailable." }, { status: 503 });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
