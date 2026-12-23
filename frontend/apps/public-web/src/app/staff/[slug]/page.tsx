import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PublicStaffDetailPage } from "@/public-staff-detail";
import { publicStaffPayload, staffRouteMetadata, staffStructuredData } from "@/public-metadata";
import type { PublicStaffProfile } from "@uog/types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return staffRouteMetadata(slug);
}

function seedProfile(payload: Awaited<ReturnType<typeof publicStaffPayload>>): PublicStaffProfile | null {
  if (!payload || payload.status !== 200 || !payload.body || typeof payload.body !== "object") return null;
  const row = payload.body as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.slug !== "string" || typeof row.full_name !== "string") {
    return null;
  }
  if ("contact_visibility" in row || "institutional_identifier" in row) return null;
  return row as unknown as PublicStaffProfile;
}

export default async function StaffDetailRoute({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const payload = await publicStaffPayload(slug);
  const initialProfile = seedProfile(payload);
  if (!initialProfile) notFound();
  if (slug !== initialProfile.slug) {
    redirect(`/staff/${encodeURIComponent(initialProfile.slug)}`);
  }
  const structured = await staffStructuredData(initialProfile as unknown as Record<string, unknown>);
  return (
    <>
      {structured ? (
        <script
          type="application/ld+json"
          // JSON with "<" escaped cannot close the script element.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, "\\u003c") }}
        />
      ) : null}
      <Suspense fallback={<p role="status">Loading staff profile…</p>}>
        <PublicStaffDetailPage slug={slug} initialProfile={initialProfile} />
      </Suspense>
    </>
  );
}
