# Public Staff Directory

Host-resolved public Staff endpoints:

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/site-context/staff/` | Published profiles for the Host Site with search/filters. `Cache-Control: private, no-store`. |
| GET | `/api/v1/site-context/staff/{slug}/` | Published profile detail. Hidden contacts are omitted from JSON. |
| GET | `/api/v1/site-context/leadership/` | Current public leadership assignments. See [public-staff-leadership.md](./public-staff-leadership.md). |
| GET | `/api/v1/site-context/widgets/?source=staff\|leadership` | Loop Grid widget data. See [staff-menu-widgets.md](./staff-menu-widgets.md). |
| GET | `/api/v1/site-context/media/{asset_id}/` | Serves approved Staff photographs (same-Site or eligible cross-Site display). |

Search, organization filters, pagination, URL state and University Main aggregation behaviour are documented in [public-staff-directory.md](./public-staff-directory.md).

## Profile route resolution

Public detail accepts the canonical slug. The first 36 characters of the path segment may also be interpreted as a Staff profile UUID (`/{uuid}` or `/{uuid}-…`) and resolved **only** within the Host Site's eligible published set. Out-of-scope and unpublished profiles return a non-disclosing 404. The public web app redirects UUID-prefixed paths to `/staff/{canonical-slug}` on the current Site and sets host-local canonical metadata so multi-Site appearances do not invent conflicting global profile identities.

## Eligibility

Public listings require a published canonical profile **and** at least one active public Organization affiliation whose unit falls in the Host Site's directory organization scope (mapped Organization + descendants). University Main results are deduplicated by Staff profile ID while retaining multiple affiliation labels.

When a steward unpublishes a profile, directory listings, detail payloads, and UUID-prefixed slug resolution stop returning it immediately from the public API; hidden or expired affiliations also keep the profile out of public results even if the canonical record still exists.

## Privacy

`contact_visibility` flags control which photo/contact fields appear on public payloads. Private values are **absent** from the response body (not returned as `null`). Public search does not index Staff contact fields. Public staff responses are never shared-cacheable.

## Photographs

Photos must be READY images from the stewarding Site's Media Library. Clearing `photo_asset` on the profile does not delete the MediaAsset. When `photo` visibility is false or no photo is set, public UIs render a fallback avatar.

## Biography and credentials

Optional `biography`, `about_sections`, `teaching_interests`, `responsibilities`, `qualifications`, and `experiences` appear only when non-empty. About sections are titled rich-text blocks chosen by the editor. Biography HTML is sanitized server-side before storage; public UIs render the safe markup under semantic headings.

## Research

Optional `research_keywords`, `publications`, `orcid` / `orcid_url`, `google_scholar_url`, and `research_url` appear only when present. Publication descriptions are sanitized HTML; DOI and external URLs use http(s) only. Public UIs open external research links with `rel="noopener noreferrer"`. Unpublished profiles never expose research data.
