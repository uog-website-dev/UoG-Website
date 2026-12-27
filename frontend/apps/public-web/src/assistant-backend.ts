import http from "node:http";

export function backendRequest(options: {
  host: string;
  path: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  body?: string;
  accessToken?: string | null;
  accept?: string;
  requestId?: string;
  clientIp?: string;
  timeoutMs?: number;
}) {
  const body = options.body ?? "";
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; stream: http.IncomingMessage }>((resolve, reject) => {
    const request = http.request(
      {
        hostname: "backend",
        port: 8000,
        path: options.path,
        method: options.method,
        headers: {
          Host: options.host,
          Accept: options.accept ?? "application/json",
          ...(body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {}),
          ...(options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
          ...(options.requestId ? { "X-Request-ID": options.requestId } : {}),
          ...(options.clientIp ? { "X-Real-IP": options.clientIp } : {}),
        },
        timeout: options.timeoutMs ?? 35_000,
      },
      (response) => resolve({ status: response.statusCode ?? 502, headers: response.headers, stream: response }),
    );
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

export function readBody(stream: http.IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", reject);
  });
}

export function validHost(host: string) {
  return /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host);
}

export function clientAddress(request: { headers: { get(name: string): string | null } }) {
  const real = request.headers.get("x-real-ip")?.trim() ?? "";
  if (isIp(real)) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return isIp(forwarded) ? forwarded : "";
}

function isIp(value: string) {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) || value.includes(":");
}
