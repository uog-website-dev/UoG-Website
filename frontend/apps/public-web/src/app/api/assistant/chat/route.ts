import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { backendRequest, clientAddress, readBody, validHost } from "@/assistant-backend";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requestIdOf(request: NextRequest) {
  const supplied = request.headers.get("x-request-id") ?? "";
  return UUID.test(supplied) ? supplied : crypto.randomUUID();
}

async function accessToken(request: NextRequest) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  const session = secret ? await getToken({ req: request, secret }) : null;
  return typeof session?.accessToken === "string" ? session.accessToken : null;
}

export async function POST(request: NextRequest) {
  const requestId = requestIdOf(request);
  const host = request.headers.get("host") ?? "";
  if (!validHost(host)) {
    return NextResponse.json({ detail: "The assistant is unavailable." }, { status: 404 });
  }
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
  try {
    const upstream = await backendRequest({
      host,
      path: "/api/v1/site-context/assistant/chat/",
      method: "POST",
      body,
      accessToken: await accessToken(request),
      accept: stream ? "text/event-stream" : "application/json",
      requestId,
      clientIp: clientAddress(request),
      timeoutMs: 45_000,
    });
    const returnedId = String(upstream.headers["x-request-id"] || "");
    const echoedId = UUID.test(returnedId) ? returnedId : requestId;
    if (stream && upstream.status === 200 && String(upstream.headers["content-type"] || "").includes("text/event-stream")) {
      const readable = new ReadableStream({
        start(controller) {
          upstream.stream.on("data", (chunk) => controller.enqueue(chunk));
          upstream.stream.on("end", () => controller.close());
          upstream.stream.on("error", (error) => controller.error(error));
          request.signal.addEventListener("abort", () => upstream.stream.destroy());
        },
        cancel() {
          upstream.stream.destroy();
        },
      });
      return new NextResponse(readable, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "private, no-store",
          "X-Accel-Buffering": "no",
          "X-Request-ID": echoedId,
        },
      });
    }
    const text = await readBody(upstream.stream);
    let parsed: unknown = { detail: "The assistant could not answer just now." };
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { detail: "The assistant could not answer just now." };
    }
    const response = NextResponse.json(parsed, { status: upstream.status === 200 && stream ? 502 : upstream.status });
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Request-ID", echoedId);
    return response;
  } catch {
    return NextResponse.json({ detail: "The assistant could not answer just now." }, { status: 503 });
  }
}
