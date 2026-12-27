import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/access-token";
import { serverApiFetch } from "@/performance/server-fetch";

const FILTERS = ["q", "status", "provider", "service", "category", "date_from", "date_to"];

function unavailable(status: number, detail = "Export unavailable.") {
  const response = NextResponse.json({ detail }, { status });
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

/** Signed-in CSV export of UoGPay transactions; the backend enforces access. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const site = Number(siteId);
  if (!Number.isSafeInteger(site) || site < 1) return unavailable(404);
  const token = await getAccessToken();
  if (!token) return unavailable(401, "Authentication required.");
  const search = new URLSearchParams();
  for (const key of FILTERS) {
    const value = request.nextUrl.searchParams.get(key);
    if (value) search.set(key, value.slice(0, 120));
  }
  const base = process.env.API_BASE_URL ?? "http://backend:8000/api";
  try {
    const file = await serverApiFetch(`${base}/v1/sites/${site}/pay/transactions/export/?${search}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "text/csv" }, cache: "no-store", redirect: "manual",
    });
    if (!file.ok) return unavailable(file.status);
    return new Response(file.body, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": file.headers.get("content-disposition") ?? 'attachment; filename="uogpay-transactions.csv"',
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return unavailable(502);
  }
}
