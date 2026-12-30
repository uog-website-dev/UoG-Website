"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Alert, Box, Button, Typography } from "@mui/material";
import { SiteSection, useSiteAdmin } from "@/sites/site-admin-frame";
import { getSiteDocument } from "@/app/sites/document-actions";
import { unwrap } from "@/organizations/contract";
import { useSiteQuery } from "@/data/query-cache";
import { APP_BASE_PATH } from "@/base-path";

export default function DocumentPreviewPage() {
  const { site, permissions } = useSiteAdmin();
  const { documentId } = useParams<{ documentId: string }>();
  const canView = permissions.includes("content.documents.view");
  const result = useSiteQuery(
    site.id,
    "document-preview",
    { id: documentId },
    async () => unwrap(await getSiteDocument(site.id, documentId)),
    { enabled: canView },
  );
  const fileUrl = `${APP_BASE_PATH}/api/sites/${site.id}/documents/${documentId}/file`;
  const inlineUrl = `${fileUrl}?inline=1`;
  const [previewError, setPreviewError] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    if (!canView || !result.data || result.data.file_type !== "application/pdf") {
      setPreviewError("");
      setPreviewUrl("");
      return;
    }
    const controller = new AbortController();
    let objectUrl = "";
    let cancelled = false;
    setPreviewError("");
    setPreviewUrl("");
    fetch(inlineUrl, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        if (!response.ok || contentType !== "application/pdf") {
          throw new Error("This document file is currently unavailable.");
        }
        const blob = await response.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        setPreviewError(error instanceof Error ? error.message : "This document file is currently unavailable.");
      });
    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [canView, inlineUrl, result.data]);

  return (
    <SiteSection sectionKey="documents">
      <Box sx={{ p: 3, display: "grid", gap: 2 }}>
        <Typography variant="h4">Document Preview</Typography>
        {!canView && <Alert severity="error">This document is unavailable.</Alert>}
        {canView && result.error && <Alert severity="error">This document is unavailable.</Alert>}
        {canView && result.data && <>
          <Typography variant="h6">{result.data.title}</Typography>
          <Typography>{result.data.description.replace(/<[^>]*>/g, "")}</Typography>
          {previewError && <Alert severity="error">{previewError}</Alert>}
          {result.data.file_type === "application/pdf"
            ? previewUrl
              ? <iframe title={`Preview ${result.data.original_filename}`} src={previewUrl} style={{ width: "100%", height: "70vh", border: "1px solid #ccc" }} />
              : !previewError ? <Typography role="status">Loading preview…</Typography> : null
            : <Typography>Inline preview is not available for this file type.</Typography>}
          <Button target="_blank" rel="noreferrer" href={fileUrl}>Download {result.data.original_filename}</Button>
        </>}
      </Box>
    </SiteSection>
  );
}
