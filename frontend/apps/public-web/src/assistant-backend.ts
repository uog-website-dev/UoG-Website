import http from "node:http";

export function backendRequest(options: {
  host: string;
  path: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  body?: string;
  accessToken?: string | null;
  accept?: string;
  requestId?: string;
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
