"use client";

import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  publicFetchInit,
  usePublicSiteBranding,
  PublicDirectoryPage,
  PublicDirectorySearch,
  PublicDirectoryViewToggle,
  PublicDirectoryLoading,
  PublicDirectoryError,
  PublicDirectoryEmpty,
  PublicDirectoryResults,
  PublicDirectoryItem,
  PublicDirectoryPagination,
  parsePublicDirectoryPresentation,
} from "@uog/ui";
import type { PublicDirectoryPresentation } from "@uog/ui";
import { PublicShareButton } from "@/public-share";

interface PublicCategory { id: string; name: string; slug: string }
interface PublicDocument {
  id: string; title: string; slug: string; description: string; version: string;
  effective_date: string | null; published_at: string; require_login_to_download: boolean;
  file_type: string; file_size: number; file_url: string; categories: PublicCategory[];
}
interface PageResult { count: number; next: string | null; previous: string | null; results: PublicDocument[] }
const FILE_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/zip": "ZIP",
};

function safePage(value: unknown): PageResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!Number.isInteger(row.count) || Number(row.count) < 0 || !Array.isArray(row.results)) return null;
  const results: PublicDocument[] = [];
  for (const item of row.results) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const doc = item as Record<string, unknown>;
    if (typeof doc.id !== "string" || typeof doc.title !== "string" || typeof doc.file_url !== "string" || !doc.file_url.startsWith("/api/v1/site-context/documents/") || typeof doc.file_type !== "string" || !FILE_TYPES[doc.file_type] || !Number.isSafeInteger(doc.file_size) || Number(doc.file_size) < 0) return null;
    results.push({
      id: doc.id, title: doc.title, slug: typeof doc.slug === "string" ? doc.slug : "",
      description: typeof doc.description === "string" ? doc.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "",
      version: typeof doc.version === "string" ? doc.version : "",
      effective_date: typeof doc.effective_date === "string" ? doc.effective_date : null,
      published_at: typeof doc.published_at === "string" ? doc.published_at : "",
      require_login_to_download: doc.require_login_to_download === true,
      file_type: doc.file_type,
      file_size: Number(doc.file_size),
      file_url: `/api/documents/${encodeURIComponent(doc.id)}/file/`,
      categories: Array.isArray(doc.categories) ? doc.categories.filter((category): category is PublicCategory => !!category && typeof category === "object" && typeof (category as PublicCategory).id === "string" && typeof (category as PublicCategory).name === "string" && typeof (category as PublicCategory).slug === "string") : [],
    });
  }
  return { count: Number(row.count), next: typeof row.next === "string" ? row.next : null, previous: typeof row.previous === "string" ? row.previous : null, results };
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB", "GB"];
  let value = size / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

function responseFilename(disposition: string | null, fallback: string) {
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try { return decodeURIComponent(encoded.replace(/^\"|\"$/g, "")); } catch { /* fall through to plain filename */ }
  }
  return disposition?.match(/filename=\"?([^\";]+)\"?/i)?.[1] || fallback;
}

/** "1989-05-05" → "5 May 1989"; other values are shown as given. */
function formatEffectiveDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

function DocumentTypeBadge({ label }: { label: string }) {
  return (
    <Box
      component="span"
      role="img"
      aria-label={`${label} file`}
      sx={{
        width: 48,
        height: 56,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        color: "text.secondary",
        bgcolor: "grey.50",
        display: "inline-flex",
        alignItems: "flex-end",
        justifyContent: "center",
        pb: 0.75,
        fontSize: "0.7rem",
        fontWeight: 800,
        letterSpacing: "0.04em",
        position: "relative",
        "&::before": {
          content: '""',
          position: "absolute",
          right: 0,
          top: 0,
          width: 12,
          height: 12,
          bgcolor: "background.paper",
          borderLeft: 1,
          borderBottom: 1,
          borderColor: "divider",
          borderBottomLeftRadius: 1,
        },
      }}
    >
      {label}
    </Box>
  );
}

function DocumentRow({
  document,
  presentation,
}: {
  document: PublicDocument;
  presentation: PublicDirectoryPresentation;
}) {
  const [error, setError] = useState("");
  const [signInHref, setSignInHref] = useState("");
  const isPdf = document.file_type === "application/pdf";
  const typeLabel = FILE_TYPES[document.file_type];
  const extension = typeLabel.toLowerCase();
  const attachmentUrl = `/api/documents/${encodeURIComponent(document.id)}/file/`;
  const inlineUrl = `${attachmentUrl}?inline=1`;
  const meta = [
    typeLabel,
    formatFileSize(document.file_size),
    document.version ? `Version ${document.version}` : null,
    document.effective_date ? `Effective ${formatEffectiveDate(document.effective_date)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  async function accessFile(event: MouseEvent<HTMLAnchorElement>, inline: boolean) {
    event.preventDefault();
    setError("");
    setSignInHref("");
    const previewWindow = inline ? window.open("about:blank", "_blank") : null;
    if (previewWindow) previewWindow.opener = null;
    if (inline && !previewWindow) {
      setError("Your browser blocked the new tab. Use Download PDF instead.");
      return;
    }
    try {
      const response = await fetch(inline ? inlineUrl : attachmentUrl, { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) {
        previewWindow?.close();
        setError("Sign in is required to access this document.");
        const callbackUrl = `${window.location.pathname}${window.location.search}`;
        setSignInHref(`/api/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      if (!response.ok) {
        previewWindow?.close();
        setError("This document file is currently unavailable. Please try again later.");
        return;
      }
      const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (contentType !== document.file_type || (inline && contentType !== "application/pdf")) {
        previewWindow?.close();
        setError("The file could not be opened safely because its type did not match the document.");
        return;
      }
      const blobUrl = URL.createObjectURL(await response.blob());
      if (inline && previewWindow) {
        previewWindow.location.replace(blobUrl);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      } else {
        const anchor = window.document.createElement("a");
        anchor.href = blobUrl;
        anchor.download = responseFilename(response.headers.get("content-disposition"), `${document.slug || "document"}.${extension}`);
        window.document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1_000);
      }
    } catch {
      previewWindow?.close();
      setError("This document file is currently unavailable. Please try again later.");
    }
  }

  return (
    <PublicDirectoryItem
      presentation={presentation}
      eyebrow={document.categories.map((item) => item.name).join(" · ") || undefined}
      title={document.title}
      description={document.description || undefined}
      meta={meta}
      media={<DocumentTypeBadge label={typeLabel} />}
      actions={
        <>
          <Link
            href={isPdf ? inlineUrl : attachmentUrl}
            target={isPdf ? "_blank" : undefined}
            rel={isPdf ? "noopener noreferrer" : undefined}
            download={!isPdf ? true : undefined}
            onClick={(event) => void accessFile(event, isPdf)}
            underline="hover"
            color="inherit"
            sx={{ fontWeight: 600 }}
            aria-label={`${isPdf ? "View PDF" : `Download ${typeLabel}`}${document.require_login_to_download ? " (sign in required)" : ""}: ${document.title}`}
          >
            {isPdf ? "View PDF" : `Download ${typeLabel}`}
            {document.require_login_to_download ? " (sign in required)" : ""}
          </Link>
          {isPdf ? (
            <Link
              href={attachmentUrl}
              download
              onClick={(event) => void accessFile(event, false)}
              underline="hover"
              color="inherit"
              aria-label={`Download PDF: ${document.title}`}
            >
              Download PDF
            </Link>
          ) : null}
          <PublicShareButton
            url={attachmentUrl}
            title={document.title}
            label="Share"
            ariaLabel={`Share ${document.title}`}
          />
          {error ? (
            <Alert severity="error" role="alert" variant="outlined" sx={{ width: "100%" }}>
              {error}
              {signInHref ? (
                <>
                  {" "}
                  <Link href={signInHref}>Sign in</Link> to continue.
                </>
              ) : null}
            </Alert>
          ) : null}
        </>
      }
    />
  );
}

export function PublicDocumentsPage() {
  const site = usePublicSiteBranding();
  const router = useRouter();
  const search = useSearchParams();
  const category = search.get("category") ?? "";
  const query = search.get("search") ?? "";
  const fileType = search.get("file_type") ?? "";
  const page = Math.max(1, Number(search.get("page") ?? "1") || 1);
  const presentation = parsePublicDirectoryPresentation(search.get("layout"), "cards");
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [draftCategory, setDraftCategory] = useState(category);
  const [draftQuery, setDraftQuery] = useState(query);
  const [draftFileType, setDraftFileType] = useState(fileType);
  const [state, setState] = useState<{ key: string; loading: boolean; data: PageResult | null; error: string }>({ key: "", loading: true, data: null, error: "" });
  const heading = useRef<HTMLHeadingElement>(null);
  const identity = `${site.id}:${search.toString()}`;

  useEffect(() => {
    setDraftCategory(category); setDraftQuery(query); setDraftFileType(fileType);
    if (!site.modules.documents || site.id == null) {
      setCategories([]);
      setState({ key: identity, loading: false, data: null, error: "" });
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setState({ key: identity, loading: true, data: null, error: "" });
    const params = new URLSearchParams(search.toString());
    params.set("page", String(page));
    if (!params.has("page_size")) params.set("page_size", "20");
    Promise.all([
      fetch(`/api/v1/site-context/documents/?${params}`, { ...publicFetchInit(), signal: controller.signal }),
      fetch("/api/v1/site-context/documents/categories/", { ...publicFetchInit(), signal: controller.signal }),
    ]).then(async ([documentsResponse, categoriesResponse]) => {
      if (!documentsResponse.ok || !categoriesResponse.ok) throw new Error("Documents are temporarily unavailable. Please try again.");
      const [documentsBody, categoriesBody] = await Promise.all([documentsResponse.json(), categoriesResponse.json()]);
      const data = safePage(documentsBody);
      if (!data) throw new Error("Documents could not be loaded safely.");
      const categoryRows = Array.isArray(categoriesBody) ? categoriesBody.filter((row): row is PublicCategory => !!row && typeof row === "object" && typeof row.id === "string" && typeof row.name === "string" && typeof row.slug === "string") : [];
      if (!cancelled) {
        setCategories(categoryRows);
        setState({ key: identity, loading: false, data, error: "" });
      }
    }).catch(error => {
      if (!cancelled && error?.name !== "AbortError") setState({ key: identity, loading: false, data: null, error: error instanceof Error ? error.message : "Documents are temporarily unavailable." });
    });
    return () => { cancelled = true; controller.abort(); };
  }, [identity, site, category, query, fileType, page, search]);

  function navigate(nextPage = 1, clear = false, layout = presentation) {
    const params = new URLSearchParams();
    const selectedCategory = clear ? "" : draftCategory.trim();
    const selectedQuery = clear ? "" : draftQuery.trim();
    const selectedFileType = clear ? "" : draftFileType;
    if (selectedCategory) params.set("category", selectedCategory);
    if (selectedQuery) params.set("search", selectedQuery);
    if (selectedFileType) params.set("file_type", selectedFileType);
    if (layout === "list") params.set("layout", "list");
    if (nextPage > 1) params.set("page", String(nextPage));
    router.push(params.size ? `/documents?${params}` : "/documents", { scroll: false });
    requestAnimationFrame(() => heading.current?.focus());
  }

  const current = state.key === identity ? state : null;
  const result = current?.data;
  const loading = !current || current.loading;
  const hasFilters = Boolean(category || query || fileType);
  return (
    <PublicDirectoryPage
      title="Documents"
      description="Policies, forms, reports and other official documents."
      headingRef={heading}
      headingId="documents-heading"
      wide
    >
      {!site.modules.documents || site.id == null ? (
        <Typography role="status">Documents are not available on this site.</Typography>
      ) : (
        <>
          <PublicDirectorySearch
            label="Search documents"
            value={draftQuery}
            onChange={setDraftQuery}
            placeholder="Title or description"
            clearEnabled={hasFilters || Boolean(draftQuery.trim())}
            onClear={() => navigate(1, true)}
            onSubmit={() => navigate(1)}
          >
            <TextField select label="File type" value={draftFileType} onChange={(event) => setDraftFileType(event.target.value)} size="small" fullWidth>
              <MenuItem value="">All file types</MenuItem>
              {Object.entries(FILE_TYPES).map(([mime, label]) => (
                <MenuItem value={label.toLowerCase()} key={mime}>{label}</MenuItem>
              ))}
            </TextField>
          </PublicDirectorySearch>
          {categories.length ? (
            <Box component="nav" aria-label="Document categories" sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center" }}>
              <Chip
                component="button"
                clickable
                label="All"
                variant={category ? "outlined" : "filled"}
                color="default"
                aria-pressed={!category}
                onClick={() => {
                  setDraftCategory("");
                  const params = new URLSearchParams(search.toString());
                  params.delete("category");
                  params.delete("page");
                  router.push(params.size ? `/documents?${params}` : "/documents", { scroll: false });
                  requestAnimationFrame(() => heading.current?.focus());
                }}
              />
              {categories.map((row) => (
                <Chip
                  key={row.id}
                  component="button"
                  clickable
                  label={row.name}
                  variant={category === row.slug ? "filled" : "outlined"}
                  color="default"
                  aria-pressed={category === row.slug}
                  onClick={() => {
                    setDraftCategory(row.slug);
                    const params = new URLSearchParams(search.toString());
                    params.set("category", row.slug);
                    params.delete("page");
                    router.push(`/documents?${params}`, { scroll: false });
                    requestAnimationFrame(() => heading.current?.focus());
                  }}
                />
              ))}
            </Box>
          ) : null}
          {result?.results.length ? (
            <PublicDirectoryViewToggle
              value={presentation}
              onChange={(next) => navigate(page, false, next)}
            />
          ) : null}
          {loading ? (
            <PublicDirectoryLoading label="Loading documents…" rows={3} presentation={presentation} />
          ) : null}
          {current?.error ? <PublicDirectoryError message={current.error} onRetry={() => navigate(page)} /> : null}
          {result && result.count === 0 ? (
            <PublicDirectoryEmpty
              title={hasFilters ? "No matching documents" : "No published documents yet"}
              description={
                hasFilters
                  ? "Try a different search or clear filters."
                  : "Published documents for this site will appear here."
              }
            />
          ) : null}
          {result?.results.length ? (
            <PublicDirectoryResults label="Published documents" presentation={presentation}>
              {result.results.map((document) => (
                <DocumentRow key={document.id} document={document} presentation={presentation} />
              ))}
            </PublicDirectoryResults>
          ) : null}
          <PublicDirectoryPagination
            page={page}
            count={result?.count ?? 0}
            pageSize={20}
            label="Document pagination"
            onPageChange={(nextPage) => navigate(nextPage)}
          />
        </>
      )}
    </PublicDirectoryPage>
  );
}
