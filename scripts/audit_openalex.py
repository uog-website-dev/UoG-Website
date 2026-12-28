"""Read-only University of Gondar OpenAlex pilot. Python 3.10+, no dependencies."""
import json
import os
import sys
from datetime import datetime, timezone
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

SITE = "I8764889"
BASE = "https://api.openalex.org/"
SCOPE = "institutions.id:" + SITE


def fetch(endpoint, **params):
    url = BASE + endpoint + ("?" + urlencode(params) if params else "")
    key = os.getenv("OPENALEX_API_KEY")
    if key:
        url += ("&" if params else "?") + urlencode({"api_key": key})
    try:
        with urlopen(url, timeout=45) as response:
            return json.load(response)
    except HTTPError as error:
        raise RuntimeError(f"{endpoint} {params} returned HTTP {error.code}") from None


def sample(page_size=100, **params):
    rows = fetch("works", per_page=page_size, select="id,doi,authorships,cited_by_count", **params)["results"]
    people, linked, units = set(), set(), set()
    unmatched = 0
    for row in rows:
        local = [a for a in row["authorships"] if any(
            i["id"].split("/")[-1] == SITE for i in a["institutions"]
        )]
        unmatched += not local
        for a in local:
            author = a["author"]
            if not author["id"] or author["id"].endswith("/A9999999999"):
                continue
            people.add(author["id"])
            if author["orcid"]:
                linked.add(author["id"])
            if any("department" in s.lower() or "college" in s.lower()
                   for s in a["raw_affiliation_strings"]):
                units.add(author["id"])
    return dict(query=params, works=len(rows), missing_doi=sum(not r["doi"] for r in rows),
                at_least_100_authorships=sum(len(r["authorships"]) >= 100 for r in rows),
                no_visible_local_author=unmatched, distinct_local_author_ids=len(people),
                with_orcid=len(linked), with_unit_keyword=len(units),
                work_ids=[r["id"].split("/")[-1] for r in rows])


def audit():
    org = fetch("institutions/" + SITE)
    if org["ror"] != "https://ror.org/0595gz585" or org["country_code"] != "ET":
        raise ValueError("Institution identity changed. Review the ROR and country.")
    h = org["summary_stats"]["h_index"]
    counts = {}
    for expression in [SCOPE, SCOPE + ",is_oa:true",
                       SCOPE + ",type:article", SCOPE + ",is_retracted:true",
                       SCOPE + ",countries_distinct_count:>1", SCOPE + ",cited_by_count:>9",
                       SCOPE + f",cited_by_count:>{h-1}", SCOPE + f",cited_by_count:>{h}",
                       "last_known_institutions.id:" + SITE, "affiliations.institution.id:" + SITE]:
        endpoint = "works" if expression.startswith("institutions.") else "authors"
        print(expression, flush=True)
        counts[endpoint + "?filter=" + expression] = fetch(
            endpoint, filter=expression, per_page=1, select="id")["meta"]["count"]
    return dict(fetched_utc=datetime.now(timezone.utc).isoformat(),
                institution={k: org[k] for k in ("id", "ror", "display_name", "homepage_url",
                             "updated_date", "works_count", "cited_by_count", "summary_stats", "counts_by_year")},
                counts=counts,
                sample_2025=sample(filter=SCOPE + ",publication_year:2025", sample=100, seed=42),
                most_cited=sample(page_size=10, filter=SCOPE, sort="cited_by_count:desc"))


if __name__ == "__main__":
    result = audit()
    with open(sys.argv[1], "x", encoding="utf-8") as out:
        json.dump(result, out, indent=2, ensure_ascii=False)
        out.write("\n")
