"use client";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { PageHeader } from "@/page-header";
import { getSite } from "@/app/sites/actions";
import { getWhoProfile, type WhoProfile } from "@/app/sites/whoswho-actions";
import { APP_BASE_PATH } from "@/base-path";
import { useSiteAdmin } from "@/sites/site-admin-frame";
import { whoswhoAdminHref } from "@/sites/site-admin";
import { logoAssetId } from "@/sites/validation";

const ROW_LABELS: Record<string, string> = {
  qualification: "Qualification",
  field_of_study: "Field of study",
  institution: "Institution",
  country: "Country",
  start_year: "Start year",
  end_year: "Completion year",
  year: "Year",
  description: "Description",
  position: "Position",
  organization: "Organization",
  department: "Department",
  location: "Location",
  start_date: "Start date",
  end_date: "End date",
  years: "Years",
  responsibilities: "Responsibilities",
  title: "Title",
  publication_type: "Type",
  authors: "Authors",
  publisher: "Publisher or journal",
  doi: "DOI",
  url: "URL",
};

const FALLBACK_LOGO = `${APP_BASE_PATH}/brand/uog-primary.png`;

function text(value: unknown) {
  return value == null ? "" : String(value).trim();
}

function formatDay(value: string | null | undefined) {
  const raw = text(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return raw;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return raw;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(date);
}

function hasContent(values: unknown[]) {
  return values.some((value) => text(value));
}

function Detail({ label, value, wide = false }: { label: string; value: unknown; wide?: boolean }) {
  const content = text(value);
  if (!content) return null;
  return (
    <Box sx={{ minWidth: 0, gridColumn: wide ? "1 / -1" : undefined, py: 0.75, borderBottom: "1px solid", borderColor: "divider" }}>
      <Typography variant="caption" sx={{ display: "block", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 700, color: "text.secondary" }}>
        {label}
      </Typography>
      <Typography sx={{ mt: 0.35, whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.45 }}>{content}</Typography>
    </Box>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box sx={{ mt: 2.75, breakInside: "avoid", pageBreakInside: "avoid" }}>
      <Typography component="h2" sx={{ mb: 0.5, pb: 0.75, fontWeight: 800, fontSize: "1.02rem", letterSpacing: "0.02em", borderBottom: "2px solid", borderColor: "primary.main" }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", columnGap: 3, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, "@media print": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" } }}>
      {children}
    </Box>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" sx={{ display: "block", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 700, color: "text.secondary" }}>{label}</Typography>
      <Typography sx={{ mt: 0.25, fontWeight: 750, overflowWrap: "anywhere" }}>{value}</Typography>
    </Box>
  );
}

const ENTRY_ORDER: Record<string, string[]> = {
  Education: ["qualification", "field_of_study", "institution", "country", "start_year", "end_year", "description"],
  Career: ["position", "organization", "department", "location", "start_date", "end_date", "responsibilities"],
  Publications: ["title", "publication_type", "authors", "publisher", "year", "doi", "url", "description"],
  Awards: ["title", "organization", "year", "description"],
};

function EntryList({ title, items }: { title: string; items: Record<string, string>[] | undefined }) {
  const rows = (items ?? []).filter((item) => Object.values(item).some((value) => text(value)));
  if (!rows.length) return null;
  const preferred = ENTRY_ORDER[title] ?? Object.keys(ROW_LABELS);
  const keys = Array.from(new Set(rows.flatMap((item) => Object.keys(item).filter((key) => rows.some((row) => text(row[key]))))))
    .sort((left, right) => {
      const leftIndex = preferred.indexOf(left);
      const rightIndex = preferred.indexOf(right);
      return (leftIndex === -1 ? preferred.length : leftIndex) - (rightIndex === -1 ? preferred.length : rightIndex);
    });
  return (
    <Section title={title}>
      <Box sx={{ display: "grid", gap: 1.75, mt: 1.25 }}>
        {rows.map((item, index) => (
          <Box key={`${title}-${index}`} sx={{ breakInside: "avoid", pageBreakInside: "avoid" }}>
            <Typography sx={{ mb: 0.5, fontWeight: 750 }}>{title} {index + 1}</Typography>
            <Grid>
              {keys.map((key) => (
                <Detail key={key} label={ROW_LABELS[key] ?? key.replaceAll("_", " ")} value={item[key]} wide={key === "description" || key === "responsibilities"} />
              ))}
            </Grid>
          </Box>
        ))}
      </Box>
    </Section>
  );
}

function printApplication() {
  const previous = document.title;
  document.title = "Who's Who Application";
  const restore = () => {
    document.title = previous;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  window.print();
}

export function SiteWhoWhoReview({ profileId }: { profileId: string }) {
  const { site, permissions } = useSiteAdmin();
  const canManage = permissions.includes("sites.update");
  const [row, setRow] = useState<WhoProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [siteName, setSiteName] = useState(site.name);
  const [logoSrc, setLogoSrc] = useState(FALLBACK_LOGO);

  useEffect(() => {
    void getWhoProfile(site.id, profileId).then((result) => {
      if (!result.ok) {
        setError(result.error && typeof result.error === "object" && "message" in result.error ? String(result.error.message) : "The application could not be loaded.");
        return;
      }
      setRow(result.data);
    });
  }, [profileId, site.id]);

  useEffect(() => {
    let active = true;
    setSiteName(site.name);
    setLogoSrc(FALLBACK_LOGO);
    void getSite(site.id).then((result) => {
      if (!active || !result.ok) return;
      const current = result.data.data;
      if (current.id !== site.id) return;
      const display = current.configuration.identity.display_name?.trim();
      setSiteName(display || current.name || site.name);
      const assetId = logoAssetId(current.configuration.identity.logo_ref);
      setLogoSrc(assetId ? `${APP_BASE_PATH}/sites/${site.id}/media/${assetId}/image?variant=display` : FALLBACK_LOGO);
    });
    return () => {
      active = false;
    };
  }, [site.id, site.name]);

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!row) return <Typography>Loading application…</Typography>;

  const composedName = [row.first_name, row.middle_name, row.last_name].map(text).filter(Boolean).join(" ");
  const applicant = text(row.full_name) || composedName || "Applicant";
  const reference = text(row.reference_number) || "Not assigned";
  const status = text(row.status_label) || text(row.status);
  const submitted = formatDay(row.submitted_at);

  return (
    <Stack spacing={2}>
      <Box className="whoswho-print-hide">
        <PageHeader
          title="Who's Who application review"
          description="Print the full application, including the application number used to track status."
          actions={(
            <Stack direction="row" spacing={1}>
              <Button variant="contained" onClick={() => printApplication()}>Print application</Button>
              {canManage ? <Button component={Link} href={whoswhoAdminHref(site.id, `/${row.id}/edit`)}>Edit</Button> : null}
              <Button component={Link} href={whoswhoAdminHref(site.id)}>Back to profiles</Button>
            </Stack>
          )}
        />
      </Box>
      <Box id="whoswho-application-sheet" sx={{ bgcolor: "transparent" }}>
        <style>{`
          @media print {
            @page { size: A4; margin: 16mm; }
            html, body, #main-content {
              background: #fff !important;
              margin: 0 !important;
              padding: 0 !important;
              overflow: visible !important;
              height: auto !important;
              width: auto !important;
            }
            body * { visibility: hidden; }
            #whoswho-application-sheet, #whoswho-application-sheet * { visibility: visible; }
            #whoswho-application-sheet {
              position: absolute !important;
              left: 0 !important;
              right: 0 !important;
              top: 0 !important;
              width: auto !important;
              max-width: none !important;
              margin: 0 !important;
              padding: 8mm 10mm !important;
              box-sizing: border-box !important;
              overflow: visible !important;
              color: #142033;
              print-color-adjust: exact;
              -webkit-print-color-adjust: exact;
            }
            .whoswho-print-hide, button, header, footer, nav { display: none !important; }
          }
        `}</style>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, pb: 1.5, borderBottom: "3px solid", borderColor: "primary.main" }}>
          <Box
            component="img"
            src={logoSrc}
            alt={`${siteName} logo`}
            onError={() => setLogoSrc(FALLBACK_LOGO)}
            sx={{ width: 78, height: 78, objectFit: "contain", flex: "0 0 auto" }}
          />
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 800, fontSize: { xs: "1.15rem", sm: "1.35rem" }, lineHeight: 1.2 }}>{siteName}</Typography>
            <Typography sx={{ mt: 0.35, color: "text.secondary", fontWeight: 650 }}>Who's Who Directory</Typography>
          </Box>
        </Box>

        <Box sx={{ mt: 2.25 }}>
          <Typography variant="overline" color="primary" sx={{ fontWeight: 800, letterSpacing: "0.14em" }}>Official application record</Typography>
          <Typography component="h1" sx={{ mt: 0.25, fontWeight: 800, fontSize: { xs: "1.55rem", sm: "1.85rem" }, lineHeight: 1.15 }}>
            Who's Who Application
          </Typography>
          <Typography sx={{ mt: 0.75, fontWeight: 700 }}>{applicant}</Typography>
          {text(row.professional_title) || text(row.affiliation) || text(row.organization) ? (
            <Typography color="text.secondary" sx={{ mt: 0.25 }}>
              {[row.professional_title, row.affiliation || row.organization].map(text).filter(Boolean).join(" · ")}
            </Typography>
          ) : null}
        </Box>

        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" }, mt: 2, py: 1.5, borderTop: "1px solid", borderBottom: "1px solid", borderColor: "divider" }}>
          <Meta label="Application number" value={reference} />
          <Meta label="Status" value={status} />
          <Meta label="Submitted" value={submitted || "Not submitted"} />
        </Box>

        {hasContent([row.full_name, composedName, row.professional_title, row.category_label, row.gender, row.nationality, row.date_of_birth, row.headline]) ? (
          <Section title="Personal details">
            <Grid>
              <Detail label="Full name" value={row.full_name} />
              <Detail label="Name" value={composedName} />
              <Detail label="Professional title" value={row.professional_title} />
              <Detail label="Category" value={row.category_label} />
              <Detail label="Gender" value={row.gender} />
              <Detail label="Nationality" value={row.nationality} />
              <Detail label="Date of birth" value={formatDay(row.date_of_birth)} />
              <Detail label="Headline" value={row.headline} wide />
            </Grid>
          </Section>
        ) : null}

        {hasContent([row.applicant_email, row.applicant_phone, row.alternate_phone, row.country, row.city, row.organization, row.affiliation, row.college, row.faculty, row.department, row.former_position, row.current_position]) ? (
          <Section title="Contact and affiliation">
            <Grid>
              <Detail label="Email" value={row.applicant_email} />
              <Detail label="Telephone" value={row.applicant_phone} />
              <Detail label="Alternative telephone" value={row.alternate_phone} />
              <Detail label="Country" value={row.country} />
              <Detail label="City" value={row.city} />
              <Detail label="Organization" value={row.organization} />
              <Detail label="Affiliation" value={row.affiliation} />
              <Detail label="College" value={row.college} />
              <Detail label="Faculty or school" value={row.faculty} />
              <Detail label="Department" value={row.department} />
              <Detail label="Former position" value={row.former_position} />
              <Detail label="Current position" value={row.current_position} />
            </Grid>
          </Section>
        ) : null}

        {hasContent([row.short_biography, row.biography, row.research_interests, row.personal_statement]) ? (
          <Section title="Biography">
            <Grid>
              <Detail label="Short biography" value={row.short_biography} wide />
              <Detail label="Biography" value={row.biography} wide />
              <Detail label="Research interests" value={row.research_interests} wide />
              <Detail label="Personal statement" value={row.personal_statement} wide />
            </Grid>
          </Section>
        ) : null}

        {hasContent([row.achievements, row.contributions, row.memberships]) ? (
          <Section title="Achievements">
            <Grid>
              <Detail label="Achievements" value={row.achievements} wide />
              <Detail label="Contributions" value={row.contributions} wide />
              <Detail label="Memberships" value={row.memberships} wide />
            </Grid>
          </Section>
        ) : null}

        <EntryList title="Education" items={row.education as Record<string, string>[]} />
        <EntryList title="Career" items={row.career as Record<string, string>[]} />
        <EntryList title="Publications" items={row.publications as Record<string, string>[]} />
        <EntryList title="Awards" items={row.awards as Record<string, string>[]} />

        <Section title="Supporting documents">
          {(row.documents ?? []).length === 0 ? (
            <Typography sx={{ mt: 1 }}>No documents attached.</Typography>
          ) : (
            <Box component="ol" sx={{ m: 0, mt: 1, pl: 2.5 }}>
              {row.documents.map((document) => (
                <Typography component="li" key={document.id} sx={{ mt: 0.5 }}>
                  {document.document_type_label}:{" "}
                  <a href={`/admin/api/sites/${site.id}/whoswho/${row.id}/documents/${document.id}/file`}>{document.original_filename}</a>
                </Typography>
              ))}
            </Box>
          )}
        </Section>

        {text(row.review_notes) ? (
          <Section title="Review notes">
            <Grid>
              <Detail label="Notes" value={row.review_notes} wide />
            </Grid>
          </Section>
        ) : null}

        <Box sx={{ mt: 3, pt: 1.5, borderTop: "1px solid", borderColor: "divider" }}>
          <Typography variant="body2" color="text.secondary">
            {siteName} · Who's Who Application · {reference}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.35 }}>
            Keep the application number and the applicant email to track review, approval, and publication.
          </Typography>
        </Box>
      </Box>
    </Stack>
  );
}
