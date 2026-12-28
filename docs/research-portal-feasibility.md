# University of Gondar Research Portal feasibility audit

**28 December 2026 · Proceed with a pilot. Hold public researcher rankings pending verification.**

The [OpenAlex institution](https://api.openalex.org/institutions/I8764889) matches the University of Gondar name, Ethiopian country code, university website and [ROR 0595gz585](https://ror.org/0595gz585). Use I8764889 as the initial institution filter. This audit did not establish coverage for separately indexed affiliates.

## Live results

| Measure | Result | Interpretation |
| --- | ---: | --- |
| Institution summary | 14,599 works · 405,689 citations | Source-reported lifetime figures |
| [Direct works filter](https://api.openalex.org/works?filter=institutions.id:I8764889&per_page=1&select=id) | 14,011 | Use this scope for the searchable catalogue and its facets |
| Open access | 12,467 (89.0%) | Share of direct works |
| Article type | 11,192 | Direct works include other types |
| More than one affiliated country | 3,918 (28.0%) | Collaboration indicator |
| Retracted | 32 | Flag in search and exclude from highlights |
| Institutional h-index | 182 | Exactly 182 works have at least 182 citations and 181 have at least 183 |
| i10-index | 6,623 summary · 6,607 direct | Works cited at least ten times |
| Author IDs with any UoG affiliation | 6,758 | Historical associations |
| Author IDs listing UoG among last known institutions | 5,540 | Unsuitable as a current employee count |

The summary exceeds direct search by 588 works. The cause remains unresolved. Display the catalogue count with its scope and timestamp. Keep source summary figures separately labelled. Do not combine the citation total with the direct denominator. The institutional series records 1,839 works in 2024, 1,975 in 2025 and 1,833 in 2026 through this snapshot. Avoid interpreting the incomplete year as a decline.

## Researcher matching

A seeded sample of 100 works published in 2025 returned 261 distinct UoG-linked author IDs. Of these, 201 had ORCID identifiers (77%) and 60 lacked them. One work lacked a DOI. For 244 author IDs at least one raw affiliation included “department” or “college”. That text may refer to another institution on a joint appointment. This sample measures identifier availability, not match accuracy.

All ten most-cited results contained at least 100 authorships. Four showed no UoG author in the returned list despite matching the institution filter. Fetch and verify complete authorships before awarding individual credit. Keep unresolved works in the institution catalogue. A larger request for 100 highly cited works returned incomplete JSON during testing. Use smaller batches and validate complete responses before recording progress.

## Reproduction

Run from the repository root with Python 3.10 or later and a fresh output filename.

```powershell
python scripts/audit_openalex.py research-rerun.json
```

The [audit script](../scripts/audit_openalex.py) uses read-only API requests. This run used no key. The [captured evidence](research-openalex-evidence.json) contains filters, counts, sample IDs and source timestamps. Counts can change between requests. No staff directory, credentials or private data were imported. This is a feasibility sample, not a complete synchronization test.

## Portal pilot

Use a dedicated Research Site with its own public hostname (proposed `research.uog.edu.et`), navigation and administrative workspace. Keep the existing hostname resolver, Keycloak login, Site memberships, audit log and publishing workflow. Start with one institutional dataset. Colleges can show approved subsets through the existing CMS. Do not start a separate application deployment or move other modules during the pilot.

### What each visitor sees

| Area | First release |
| --- | --- |
| Overview | Search, institutional counts with definitions and refresh date, output by year, open access share and international collaboration |
| Publications | Filter by year, type, subject, open access and verified unit. Show source links, DOI, citations and retraction notices. Count each work once across units. |
| Researchers | Search verified published profiles by name, unit and expertise. Show linked publications and distinguish career metrics from UoG-affiliated output. |
| Research highlights | Curated profiles plus sortable most-cited and most-published views with period, metric definition and ties. Do not present citation rank as a quality score. |
| Colleges and departments | Display reviewed affiliation mappings, with unmapped works retained in institutional totals. |

### Administration and data ownership

Reuse the [staff research contract](api/site-staff-research.md). Staff profile edits remain with the stewarding Site. Imported data must never override an edited biography, create staff accounts or expose unpublished staff details.

1. The platform operator provisions the hostname, integration credentials and allowed institution. The Research administrator sees the verified ROR, OpenAlex ID, refresh schedule, connection test, last run, quota and failure history. Keep credentials server-side and redact request query strings from logs.
2. Celery imports works into PostgreSQL using OpenAlex work IDs for repeatable updates. Store provenance, source update time, authorship affiliation and citation snapshots. Link to existing staff publications via reviewed associations. Flag possible DOI or title/year duplicates for review.
3. University research stewards review author candidates, starting with exact normalized ORCID matches. Show affiliation history and overlapping publications. Never merge on name alone. Keep an audited unlink and correction flow. Current employment and unit membership come from university records.
4. Build dashboard totals from a complete staged import. Verify unique counts and changes, then atomically promote the snapshot and invalidate its cache. On failure retain the previous snapshot with a freshness warning. Recheck profile visibility on publication, withdrawal and cache refresh.
5. Use a backend API key for cursor paging. Test checkpoint recovery, quota exhaustion, rate limiting and periodic reconciliation before scheduling daily sync. Public requests read local data. See [OpenAlex authentication and limits](https://help.openalex.org/api/authentication/).

### Pilot acceptance

- Reconcile a complete import against the same query window. Explain source drift, retractions and duplicate identifiers. Repeat the import and interrupt it midway to verify no duplicates or partial dashboard.
- Ask research staff from two units to verify a sample of 30 candidate matches including missing ORCIDs, common names and changes of affiliation. Record false links and unresolved cases. Require review of every public profile association.
- Test denied access from another Site, unpublished profiles, unknown hosts, mobile layouts, keyboard access and chart table alternatives.
- Ask the Research Office to approve the inclusion and ranking policy before exposing leaderboards. Evaluate the shared portal approach for Who’s Who only after the pilot passes.
