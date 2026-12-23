"""Capture COI program curricula from coi.uog.edu.et into docs/qa/coi-migration/programs.json."""

from __future__ import annotations

import json
import re
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5}

PROGRAM_PAGES = [
    {
        "code": "BSC-CS",
        "slug": "bsc-computer-science",
        "title": "BSc in Computer Science",
        "level": "UNDERGRADUATE",
        "degree_award": "Bachelor of Science in Computer Science",
        "url": "https://coi.uog.edu.et/cs-bsc-programs/",
        "department": "Computer Science",
        "study_modes": ["FULL_TIME", "PART_TIME", "SUMMER"],
        "duration_years": 4,
    },
    {
        "code": "BSC-IT",
        "slug": "bsc-information-technology",
        "title": "BSc in Information Technology",
        "level": "UNDERGRADUATE",
        "degree_award": "Bachelor of Science in Information Technology",
        "url": "https://coi.uog.edu.et/it-bsc-programs/",
        "department": "Information Technology",
        "study_modes": ["FULL_TIME", "PART_TIME", "SUMMER"],
        "duration_years": 4,
    },
    {
        "code": "BSC-IS",
        "slug": "bsc-information-systems",
        "title": "BSc in Information Systems",
        "level": "UNDERGRADUATE",
        "degree_award": "Bachelor of Science in Information Systems",
        "url": "https://coi.uog.edu.et/information-system-programs/",
        "department": "Information Systems",
        "study_modes": ["FULL_TIME", "PART_TIME", "SUMMER"],
        "duration_years": 4,
        "listing_only": True,
    },
    {
        "code": "BSC-INSC",
        "slug": "bsc-information-science",
        "title": "BSc in Information Science",
        "level": "UNDERGRADUATE",
        "degree_award": "Bachelor of Science in Information Science",
        "url": "https://coi.uog.edu.et/information-science-programs/",
        "department": "Information Science",
        "study_modes": ["FULL_TIME", "PART_TIME", "SUMMER"],
        "duration_years": 4,
        "listing_only": True,
    },
    {
        "code": "MSC-CS",
        "slug": "msc-computer-science",
        "title": "MSc in Computer Science",
        "level": "POSTGRADUATE",
        "degree_award": "Master of Science in Computer Science",
        "url": "https://coi.uog.edu.et/cs-msc-programs/",
        "department": "Computer Science",
        "study_modes": ["FULL_TIME", "PART_TIME"],
        "duration_years": 2,
    },
    {
        "code": "MSC-IT",
        "slug": "msc-information-technology",
        "title": "MSc in Information Technology",
        "level": "POSTGRADUATE",
        "degree_award": "Master of Science in Information Technology",
        "url": "https://coi.uog.edu.et/it-msc-programs/",
        "department": "Information Technology",
        "study_modes": ["FULL_TIME", "PART_TIME", "SUMMER"],
        "duration_years": 2,
    },
    {
        "code": "MSC-IS",
        "slug": "msc-information-systems",
        "title": "MSc in Information Systems",
        "level": "POSTGRADUATE",
        "degree_award": "Master of Science in Information Systems",
        "url": "https://coi.uog.edu.et/information-system-programs/",
        "department": "Information Systems",
        "study_modes": ["FULL_TIME", "PART_TIME"],
        "duration_years": 2,
        "listing_only": True,
    },
    {
        "code": "MSC-DSA",
        "slug": "msc-data-science-and-analytics",
        "title": "MSc in Data Science and Analytics",
        "level": "POSTGRADUATE",
        "degree_award": "Master of Science in Data Science and Analytics",
        "url": "https://coi.uog.edu.et/msc-in-data-science-and-analytics/",
        "department": "Information Science",
        "study_modes": ["FULL_TIME", "PART_TIME"],
        "duration_years": 2,
    },
]


class CurriculumParser(HTMLParser):
    """Walk HTML and keep Year/Semester context for each table."""

    def __init__(self):
        super().__init__()
        self.in_table = False
        self.in_row = False
        self.in_cell = False
        self.in_heading = False
        self.in_li = False
        self.heading_parts: list[str] = []
        self.cell_parts: list[str] = []
        self.current_row: list[str] = []
        self.current_table: list[list[str]] = []
        self.current_year = 0
        self.current_term = 0
        self.section_label = ""
        self.tables: list[dict] = []
        self.admission: list[str] = []
        self.capture_admission = False
        self.li_parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in {"h1", "h2", "h3", "h4", "h5", "p", "strong"}:
            # Many COI pages use plain paragraphs for "Year I Semester I".
            if tag != "p" and tag != "strong":
                self.in_heading = True
                self.heading_parts = []
            elif tag == "p":
                self.in_heading = True
                self.heading_parts = []
        if tag == "table":
            self.in_table = True
            self.current_table = []
        elif self.in_table and tag == "tr":
            self.in_row = True
            self.current_row = []
        elif self.in_table and tag in {"td", "th"}:
            self.in_cell = True
            self.cell_parts = []
        elif tag == "li" and self.capture_admission:
            self.in_li = True
            self.li_parts = []

    def handle_endtag(self, tag):
        if tag in {"h1", "h2", "h3", "h4", "h5", "p"} and self.in_heading:
            self.in_heading = False
            text = " ".join("".join(self.heading_parts).split())
            # Ignore year/semester markers nested inside table cells.
            if not self.in_table:
                self._maybe_set_term(text)
                if "admission" in text.lower():
                    self.capture_admission = True
        if self.in_cell and tag in {"td", "th"}:
            self.in_cell = False
            self.current_row.append(" ".join("".join(self.cell_parts).split()))
        if self.in_row and tag == "tr":
            self.in_row = False
            if any(c.strip() for c in self.current_row):
                self.current_table.append(self.current_row)
        if self.in_table and tag == "table":
            self.in_table = False
            if self.current_table:
                self.tables.append(
                    {
                        "year": self.current_year,
                        "term": self.current_term,
                        "section": self.section_label,
                        "rows": self.current_table,
                    }
                )
        if self.in_li and tag == "li":
            self.in_li = False
            item = " ".join("".join(self.li_parts).split())
            if item:
                self.admission.append(item)

    def handle_data(self, data):
        if self.in_heading:
            self.heading_parts.append(data)
        if self.in_cell:
            self.cell_parts.append(data)
        if self.in_li:
            self.li_parts.append(data)
        # Also detect year/semester inside table caption-like first cells / preceding text blobs
        text = " ".join(data.split())
        if text and not self.in_table:
            self._maybe_set_term(text)

    def _maybe_set_term(self, text: str) -> None:
        m = re.search(
            r"Year\s+([IVX]+|\d+)\s+Semester\s+([IVX]+|\d+)",
            text,
            re.I,
        )
        if m:
            self.current_year = _to_int(m.group(1))
            self.current_term = _to_int(m.group(2))
            self.section_label = text
            self.capture_admission = False
            return
        # DSA-style "Semester I" alone after Year I was set
        m2 = re.search(r"\bSemester\s+([IVX]+|\d+)\b", text, re.I)
        m3 = re.search(r"\bYear\s+([IVX]+|\d+)\b", text, re.I)
        if m3:
            self.current_year = _to_int(m3.group(1))
            self.section_label = text
        if m2:
            self.current_term = _to_int(m2.group(1))
            self.section_label = text
        lower = text.lower()
        if any(k in lower for k in ("general courses", "core courses", "elective", "bridge courses", "list of courses")):
            self.section_label = text


def _to_int(value: str) -> int:
    value = value.strip().upper()
    if value.isdigit():
        return int(value)
    return ROMAN.get(value, 0)


CODE_RE = re.compile(
    r"\b([A-Za-z]{2,}[\s\-]*[A-Za-z]{0,6}[\s\-]*\d{3,4}[A-Za-z]?|CoScXXXX|ITec414[xX]|Elective)\b",
    re.I,
)


def normalize_code(raw: str, *, elective_counter: list[int] | None = None) -> str | None:
    text = " ".join((raw or "").split())
    if not text:
        return None
    if re.search(r"sub\s*total|^total$|credit hours|general courses|core courses|bridge courses|elective courses", text, re.I):
        return None
    if re.fullmatch(r"[\d./]+", text):
        return None
    if re.search(r"elective|coscxxxx|itec414", text, re.I) and not re.search(r"\d{3,4}", text):
        elective_counter = elective_counter if elective_counter is not None else [0]
        elective_counter[0] += 1
        return f"ELECTIVE{elective_counter[0]}"
    match = CODE_RE.search(text)
    if not match:
        return None
    token = match.group(1)
    if re.search(r"coscxxxx|itec414[xX]", token, re.I):
        elective_counter = elective_counter if elective_counter is not None else [0]
        elective_counter[0] += 1
        base = re.sub(r"[^A-Za-z0-9]", "", token).upper().replace("X", "")
        return f"{base}ELEC{elective_counter[0]}"[:64]
    code = re.sub(r"[^A-Za-z0-9]", "", token).upper()
    if not re.fullmatch(r"[A-Z][A-Z0-9_]{0,63}", code):
        return None
    return code


def parse_int(value: str) -> int:
    match = re.search(r"\d+", value or "")
    return int(match.group(0)) if match else 0


def parse_plain_number(value: str) -> int:
    """Only accept a cell that is essentially a number (not a course code)."""
    text = (value or "").strip()
    if re.fullmatch(r"\d{1,3}(?:\.\d+)?", text):
        return int(float(text))
    return 0


def parse_hours(value: str) -> tuple[int, int, int]:
    text = (value or "").strip()
    m = re.match(r"(\d+)\s*\(\s*(\d+)\s*\+\s*(\d+)\s*\)", text)
    if m:
        return int(m.group(2)), int(m.group(3)), 0
    return parse_plain_number(text), 0, 0


def row_year_term(cells: list[str], fallback_year: int, fallback_term: int) -> tuple[int, int]:
    year, term = fallback_year, fallback_term
    for cell in cells:
        m = re.search(r"Year\s+([IVX]+|\d+)", cell, re.I)
        if m:
            year = _to_int(m.group(1))
        m2 = re.search(r"Semester\s+([IVX]+|\d+)", cell, re.I)
        if m2:
            term = _to_int(m2.group(1))
    return year, term


def table_to_courses(table: dict, elective_counter: list[int]) -> list[dict]:
    rows = table["rows"]
    if not rows:
        return []
    header = [c.lower() for c in rows[0]]
    joined = " ".join(header)
    has_header = any(k in joined for k in ("course", "code", "title", "name", "ects", "cr"))
    body = rows[1:] if has_header else rows

    def col(*names: str) -> int | None:
        for i, h in enumerate(header):
            if any(n in h for n in names):
                return i
        return None

    idx_code = col("course code", "code") if has_header else None
    idx_title = col("course title", "course name", "course tittle", "title", "name") if has_header else None
    idx_ects = col("ects") if has_header else None
    idx_cr = col("cr. hrs", "cr.hrs", "crh", "cr.hr", "credit", "cr hr") if has_header else None
    idx_lec = col("lec") if has_header else None
    idx_lab = col("lab") if has_header else None
    idx_tut = col("tut") if has_header else None

    classification = "ELECTIVE" if "elective" in (table.get("section") or "").lower() else "CORE"
    year = table.get("year") or 0
    term = table.get("term") or 0
    # DSA-style breakdown tables encode Year/Semester in the header row.
    if has_header:
        year, term = row_year_term(rows[0], year, term)

    courses: list[dict] = []
    for row in body:
        cells = [c.strip() for c in row]
        if not any(cells):
            continue
        year, term = row_year_term(cells, year, term)
        if any(re.search(r"sub\s*total|^total$|credit hours|general courses|core courses|bridge|remark", c, re.I) for c in cells):
            joined_row = " ".join(cells).lower()
            if "elective" in joined_row:
                classification = "ELECTIVE"
            elif "bridge" in joined_row:
                classification = "CORE"
            elif "core" in joined_row or "general" in joined_row:
                classification = "CORE"
            continue

        code = None
        if idx_code is not None and idx_code < len(cells):
            code = normalize_code(cells[idx_code], elective_counter=elective_counter)
        if code is None:
            for cell in cells:
                code = normalize_code(cell, elective_counter=elective_counter)
                if code:
                    break
        title = ""
        if idx_title is not None and idx_title < len(cells):
            title = cells[idx_title]
        if not title:
            candidates = [
                c
                for c in cells
                if c
                and normalize_code(c, elective_counter=[0]) != code
                and not re.fullmatch(r"[\d./\s()+PF/-]+", c, re.I)
                and not re.fullmatch(r"\d+\.", c)
                and not re.search(r"^(Year|Semester)\b", c, re.I)
            ]
            title = max(candidates, key=len) if candidates else (code or "")
        title = re.sub(r"\s+", " ", title).strip()
        if not code:
            if title and len(title) > 8 and not re.fullmatch(r"[\d./\s()+-]+", title):
                elective_counter[0] += 1
                code = f"BRIDGE{elective_counter[0]}"
            else:
                continue
        if not title or title.upper() == code:
            continue

        ects = 0
        lecture = lab = tutorial = 0
        if idx_ects is not None and idx_ects < len(cells):
            ects = parse_plain_number(cells[idx_ects])
        if idx_lec is not None and idx_lec < len(cells):
            lecture = parse_plain_number(cells[idx_lec])
        if idx_lab is not None and idx_lab < len(cells):
            lab = parse_plain_number(cells[idx_lab])
        if idx_tut is not None and idx_tut < len(cells):
            tutorial = parse_plain_number(cells[idx_tut])
        credit = 0
        if idx_cr is not None and idx_cr < len(cells):
            lec, la, tu = parse_hours(cells[idx_cr])
            if not lecture and not lab:
                lecture, lab, tutorial = lec, la, tu or tutorial
            credit = parse_plain_number(cells[idx_cr]) or lec
        if not ects:
            nums = [parse_plain_number(c) for c in cells if parse_plain_number(c)]
            # Prefer ECTS-sized values (typically <= 12); ignore large totals
            plausible = [n for n in nums if 1 <= n <= 12]
            if plausible:
                ects = plausible[-1]
            elif credit and credit <= 12:
                ects = credit
        if not ects and credit:
            ects = credit if credit <= 12 else 3
        if ects > 120:
            ects = 3
        if "thesis" in title.lower() and ects < 6:
            ects = 6

        semester = ((year - 1) * 2 + term) if year and term else None
        row_class = classification
        if "elective" in title.lower() or code.startswith("ELECTIVE") or "ELEC" in code:
            row_class = "ELECTIVE"

        courses.append(
            {
                "code": code,
                "title": title[:255],
                "ects": ects or 3,
                "lecture": lecture,
                "lab": lab,
                "tutorial": tutorial,
                "year": year or None,
                "term": term or None,
                "semester": semester,
                "classification": row_class,
            }
        )
    return courses


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "UoG-CMS-Migration/1.0"})
    with urllib.request.urlopen(req, timeout=90) as response:
        return response.read().decode("utf-8", "replace")


def parse_program(program: dict) -> dict:
    print("fetch", program["url"])
    html = fetch(program["url"])
    parser = CurriculumParser()
    parser.feed(html)
    elective_counter = [0]
    courses: list[dict] = []
    for table in parser.tables:
        courses.extend(table_to_courses(table, elective_counter))

    # Merge master-list rows (credits/titles) with semester-breakdown placement when both exist.
    by_code: dict[str, dict] = {}
    for course in courses:
        if program.get("listing_only"):
            continue
        code = course["code"]
        existing = by_code.get(code)
        if existing is None:
            by_code[code] = course
            continue
        # Prefer realistic ECTS and non-empty placement
        if (existing.get("ects") or 0) > 30 and (course.get("ects") or 0) <= 30:
            existing["ects"] = course["ects"]
        if (course.get("ects") or 0) <= 30 and (course.get("ects") or 0) > (existing.get("ects") or 0):
            existing["ects"] = course["ects"]
        if course.get("semester") and not existing.get("semester"):
            existing["year"] = course.get("year")
            existing["term"] = course.get("term")
            existing["semester"] = course.get("semester")
        if len(course.get("title") or "") > len(existing.get("title") or ""):
            existing["title"] = course["title"]
        if course.get("classification") == "ELECTIVE":
            existing["classification"] = "ELECTIVE"
        for key in ("lecture", "lab", "tutorial"):
            if course.get(key) and not existing.get(key):
                existing[key] = course[key]
    unique = list(by_code.values())

    admission = " ".join(parser.admission)
    if not admission:
        plain = re.sub(r"<script[\s\S]*?</script>|<style[\s\S]*?</style>|<[^>]+>", " ", html, flags=re.I)
        plain = re.sub(r"&nbsp;", " ", plain)
        plain = re.sub(r"&#8217;", "'", plain)
        plain = re.sub(r"\s+", " ", plain)
        m = re.search(
            r"Admission Criteria\s*(.{20,1200}?)(?:\s+Year\s+(?:[IVX]+|\d+)\s+Semester|\s+List of Courses|\s+Copyright|\s+About the Department|\s+Computer Science About|\s+Information Technology About|\s+Public and International)",
            plain,
            re.I,
        )
        if m:
            admission = " ".join(m.group(1).split())
    # Drop obvious chrome that sometimes leaks in.
    admission = re.split(
        r"\b(?:About the Department|Staff Profile|Public and International|Important Links|Course Breakdown|Information Technology|Computer Science)\b",
        admission,
        maxsplit=1,
    )[0].strip()
    admission = admission[:2000]

    # For listing-only pages that mention program names only, keep empty courses
    if program.get("listing_only"):
        unique = []

    print(f"  {program['code']}: {len(unique)} course rows, {len(parser.tables)} tables")
    return {
        **program,
        "admission_requirements": admission,
        "courses": unique,
        "table_count": len(parser.tables),
    }


def main() -> None:
    out_dir = Path("docs/qa/coi-migration")
    out_dir.mkdir(parents=True, exist_ok=True)

    # Avoid double-fetching the same listing URL for IS BSc+MSc
    results = []
    all_courses: dict[str, dict] = {}
    fetched_by_url: dict[str, dict] = {}

    for program in PROGRAM_PAGES:
        if program.get("listing_only") and program["url"] in fetched_by_url:
            base = fetched_by_url[program["url"]]
            results.append(
                {
                    **program,
                    "admission_requirements": base.get("admission_requirements", ""),
                    "courses": [],
                    "table_count": 0,
                }
            )
            print(f"  {program['code']}: listing (shared page)")
            continue
        try:
            parsed = parse_program(program)
        except Exception as exc:  # noqa: BLE001
            print(" FAIL", program["code"], exc)
            parsed = {**program, "error": str(exc), "courses": [], "admission_requirements": "", "table_count": 0}
        fetched_by_url[program["url"]] = parsed
        results.append(parsed)
        for course in parsed.get("courses") or []:
            all_courses.setdefault(course["code"], {k: course[k] for k in ("code", "title", "ects", "lecture", "lab", "tutorial")})

    payload = {"source": "https://coi.uog.edu.et/", "programs": results, "courses": list(all_courses.values())}
    path = out_dir / "programs.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", path, "programs", len(results), "unique courses", len(all_courses))


if __name__ == "__main__":
    main()
