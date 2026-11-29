# Public Staff Directory

Host-resolved public Staff endpoints:

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/site-context/staff/` | Published profiles for the Host Site with search/filters. `Cache-Control: private, no-store`. |
| GET | `/api/v1/site-context/staff/{slug}/` | Published profile detail. Hidden contacts are omitted from JSON. |
| GET | `/api/v1/site-context/media/{asset_id}/` | Serves approved Staff photographs (same-Site or eligible cross-Site display). |

Search, organization filters, pagination, URL state and University Main aggregation behaviour are documented in [public-staff-directory.md](./public-staff-directory.md).

## Eligibility

Public listings require a published canonical profile **and** at least one active public Organization affiliation whose unit falls in the Host Site's directory organization scope (mapped Organization + descendants). University Main results are deduplicated by Staff profile ID while retaining multiple affiliation labels.

## Privacy

`contact_visibility` flags control which photo/contact fields appear on public payloads. Private values are **absent** from the response body (not returned as `null`). Public search does not index Staff contact fields. Public staff responses are never shared-cacheable.

## Photographs

Photos must be READY images from the stewarding Site's Media Library. Clearing `photo_asset` on the profile does not delete the MediaAsset. When `photo` visibility is false or no photo is set, public UIs render a fallback avatar.

## Biography and credentials

Optional `biography`, `teaching_interests`, `responsibilities`, `qualifications`, and `experiences` appear only when non-empty. Biography HTML is sanitized server-side before storage; public UIs render the safe markup under semantic headings.

## Research

Optional `research_keywords`, `publications`, `orcid` / `orcid_url`, `google_scholar_url`, and `research_url` appear only when present. Publication descriptions are sanitized HTML; DOI and external URLs use http(s) only. Public UIs open external research links with `rel="noopener noreferrer"`. Unpublished profiles never expose research data.
