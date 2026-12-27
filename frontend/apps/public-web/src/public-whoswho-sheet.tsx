"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useEffect, useState, type ReactNode } from "react";

import { usePublicSiteBranding } from "@uog/ui";
import { publicLogoSource } from "@uog/ui/public-site";

export interface WhoApplicationDocument {
  original_filename?: string;
  document_type?: string;
  document_type_label?: string;
}

export interface WhoApplicationRecord {
  reference_number?: string;
  status?: string;
  status_label?: string;
  full_name?: string;
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  professional_title?: string;
  gender?: string;
  nationality?: string;
  date_of_birth?: string | null;
  category_label?: string;
  category?: string;
  headline?: string;
  applicant_email?: string;
  applicant_phone?: string;
  alternate_phone?: string;
  country?: string;
  city?: string;
  organization?: string;
  affiliation?: string;
  college?: string;
  faculty?: string;
  department?: string;
  former_position?: string;
  current_position?: string;
  short_biography?: string;
  biography?: string;
  achievements?: string;
  contributions?: string;
  memberships?: string;
  research_interests?: string;
  personal_statement?: string;
  review_notes?: string;
  submitted_at?: string | null;
  education?: Record<string, string>[];
  career?: Record<string, string>[];
  publications?: Record<string, string>[];
  awards?: Record<string, string>[];
  documents?: WhoApplicationDocument[];
}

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

const PRINT_CSS = `
  @media print {
    @page { size: A4; margin: 16mm; }
    html, body {
      background: #fff !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: visible !important;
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
    .whoswho-print-section { break-inside: avoid; page-break-inside: avoid; }
  }
`;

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
    <Box className="whoswho-print-section" sx={{ mt: 2.75 }}>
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

function filledRows(items: Record<string, string>[] | undefined) {
  return (items ?? []).filter((item) => Object.values(item).some((value) => text(value)));
}

const ENTRY_ORDER: Record<string, string[]> = {
  Education: ["qualification", "field_of_study", "institution", "country", "start_year", "end_year", "description"],
  Career: ["position", "organization", "department", "location", "start_date", "end_date", "responsibilities"],
  Publications: ["title", "publication_type", "authors", "publisher", "year", "doi", "url", "description"],
  Awards: ["title", "organization", "year", "description"],
};

function EntryList({ title, items }: { title: string; items: Record<string, string>[] | undefined }) {
  const rows = filledRows(items);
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

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" sx={{ display: "block", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 700, color: "text.secondary" }}>{label}</Typography>
      <Typography sx={{ mt: 0.25, fontWeight: 750, overflowWrap: "anywhere" }}>{value}</Typography>
    </Box>
  );
}

export function printWhoApplication() {
  const previous = document.title;
  document.title = "Who's Who Application";
  const restore = () => {
    document.title = previous;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  window.print();
}

export function WhoApplicationSheet({ record }: { record: WhoApplicationRecord }) {
  const site = usePublicSiteBranding();
  const siteName = site.displayName || site.name || "University of Gondar";
  const preferredLogo = publicLogoSource(site) ?? "/brand/uog-primary.png";
  const [logoSrc, setLogoSrc] = useState(preferredLogo);
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => {
    setLogoSrc(preferredLogo);
    setLogoFailed(false);
  }, [preferredLogo]);

  const composedName = [record.first_name, record.middle_name, record.last_name].map(text).filter(Boolean).join(" ");
  const applicant = text(record.full_name) || composedName || "Applicant";
  const documents = record.documents ?? [];
  const reference = text(record.reference_number) || "Assigned on review";
  const status = text(record.status_label) || text(record.status) || "Draft";
  const submitted = formatDay(record.submitted_at);

  return (
    <Box
      id="whoswho-application-sheet"
      sx={{
        p: { xs: 0, sm: 0.5 },
        bgcolor: "transparent",
        color: "text.primary",
        "@media print": { p: 0 },
      }}
    >
      <style>{PRINT_CSS}</style>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, pb: 1.5, borderBottom: "3px solid", borderColor: "primary.main" }}>
        <Box
          component="img"
          src={logoFailed ? "/brand/uog-primary.png" : logoSrc}
          alt={`${siteName} logo`}
          onError={() => setLogoFailed(true)}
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
        {text(record.professional_title) || text(record.affiliation) || text(record.organization) ? (
          <Typography color="text.secondary" sx={{ mt: 0.25 }}>
            {[record.professional_title, record.affiliation || record.organization].map(text).filter(Boolean).join(" · ")}
          </Typography>
        ) : null}
      </Box>

      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" }, mt: 2, py: 1.5, borderTop: "1px solid", borderBottom: "1px solid", borderColor: "divider", "@media print": { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" } }}>
        <Meta label="Application number" value={reference} />
        <Meta label="Status" value={status} />
        <Meta label="Submitted" value={submitted || "Not submitted"} />
      </Box>

      {hasContent([record.full_name, composedName, record.professional_title, record.category_label, record.category, record.gender, record.nationality, record.date_of_birth, record.headline]) ? (
        <Section title="Personal details">
          <Grid>
            <Detail label="Full name" value={record.full_name} />
            <Detail label="Name" value={composedName} />
            <Detail label="Professional title" value={record.professional_title} />
            <Detail label="Category" value={record.category_label || record.category} />
            <Detail label="Gender" value={record.gender} />
            <Detail label="Nationality" value={record.nationality} />
            <Detail label="Date of birth" value={formatDay(record.date_of_birth)} />
            <Detail label="Headline" value={record.headline} wide />
          </Grid>
        </Section>
      ) : null}

      {hasContent([record.applicant_email, record.applicant_phone, record.alternate_phone, record.country, record.city, record.organization, record.affiliation, record.college, record.faculty, record.department, record.former_position, record.current_position]) ? (
        <Section title="Contact and affiliation">
          <Grid>
            <Detail label="Email" value={record.applicant_email} />
            <Detail label="Telephone" value={record.applicant_phone} />
            <Detail label="Alternative telephone" value={record.alternate_phone} />
            <Detail label="Country" value={record.country} />
            <Detail label="City" value={record.city} />
            <Detail label="Organization" value={record.organization} />
            <Detail label="Affiliation" value={record.affiliation} />
            <Detail label="College" value={record.college} />
            <Detail label="Faculty or school" value={record.faculty} />
            <Detail label="Department" value={record.department} />
            <Detail label="Former position" value={record.former_position} />
            <Detail label="Current position" value={record.current_position} />
          </Grid>
        </Section>
      ) : null}

      {hasContent([record.short_biography, record.biography, record.research_interests, record.personal_statement]) ? (
        <Section title="Biography">
          <Grid>
            <Detail label="Short biography" value={record.short_biography} wide />
            <Detail label="Biography" value={record.biography} wide />
            <Detail label="Research interests" value={record.research_interests} wide />
            <Detail label="Personal statement" value={record.personal_statement} wide />
          </Grid>
        </Section>
      ) : null}

      {hasContent([record.achievements, record.contributions, record.memberships]) ? (
        <Section title="Achievements">
          <Grid>
            <Detail label="Achievements" value={record.achievements} wide />
            <Detail label="Contributions" value={record.contributions} wide />
            <Detail label="Memberships" value={record.memberships} wide />
          </Grid>
        </Section>
      ) : null}

      <EntryList title="Education" items={record.education} />
      <EntryList title="Career" items={record.career} />
      <EntryList title="Publications" items={record.publications} />
      <EntryList title="Awards" items={record.awards} />

      {documents.length ? (
        <Section title="Supporting documents">
          <Box component="ol" sx={{ m: 0, mt: 1, pl: 2.5 }}>
            {documents.map((item, index) => (
              <Typography component="li" key={`${item.original_filename}-${index}`} sx={{ mt: 0.5 }}>
                {(item.document_type_label || item.document_type || "Document")}: {item.original_filename}
              </Typography>
            ))}
          </Box>
        </Section>
      ) : null}

      {text(record.review_notes) ? (
        <Section title="Review notes">
          <Grid>
            <Detail label="Notes" value={record.review_notes} wide />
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
  );
}
