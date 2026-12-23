"""Capture coi.uog.edu.et page bodies for local CMS migration (development)."""

from __future__ import annotations

import json
import re
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

URLS = [
    "https://coi.uog.edu.et/",
    "https://coi.uog.edu.et/about-the-college/",
    "https://coi.uog.edu.et/deans-message/",
    "https://coi.uog.edu.et/facility-and-services/",
    "https://coi.uog.edu.et/faculty-administration/",
    "https://coi.uog.edu.et/msc-programs/",
    "https://coi.uog.edu.et/bsc-programs/",
    "https://coi.uog.edu.et/about-computer-science/",
    "https://coi.uog.edu.et/computer-science-programs/",
    "https://coi.uog.edu.et/about-information-technology/",
    "https://coi.uog.edu.et/information-technology-programs/",
    "https://coi.uog.edu.et/about-information-system/",
    "https://coi.uog.edu.et/information-system-programs/",
    "https://coi.uog.edu.et/about-information-science/",
    "https://coi.uog.edu.et/information-science-programs/",
    "https://coi.uog.edu.et/research/",
    "https://coi.uog.edu.et/community-services/",
    "https://coi.uog.edu.et/technology-transfer/",
    "https://coi.uog.edu.et/publications/",
]


class Extract(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = 0
        self.title = ""
        self.in_title = False
        self.imgs = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "title":
            self.in_title = True
        if tag in {"script", "style", "noscript"}:
            self.skip += 1
        if tag == "img" and attrs.get("src"):
            src = attrs["src"]
            if src.startswith("//"):
                src = "https:" + src
            elif src.startswith("/"):
                src = "https://coi.uog.edu.et" + src
            self.imgs.append({"src": src, "alt": attrs.get("alt", "")})

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        if tag in {"script", "style", "noscript"} and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        if self.skip:
            return
        text = " ".join(data.split())
        if text:
            self.parts.append(text)


def entry_html(raw: str) -> str:
    patterns = [
        r'<div[^>]*class="[^"]*entry-content[^"]*"[^>]*>([\s\S]*?)</div>\s*(?:</div>\s*){0,3}<footer',
        r'<div[^>]*class="[^"]*entry-content[^"]*"[^>]*>([\s\S]*?)</div>',
        r'<article[^>]*>([\s\S]*?)</article>',
    ]
    for pattern in patterns:
        match = re.search(pattern, raw, re.I)
        if match:
            chunk = match.group(1)
            chunk = re.sub(r"<script[\s\S]*?</script>", "", chunk, flags=re.I)
            chunk = re.sub(r"<style[\s\S]*?</style>", "", chunk, flags=re.I)
            # Keep simple tags for CMS editor
            chunk = re.sub(r"</?(?:div|span|section|figure|figcaption)[^>]*>", " ", chunk, flags=re.I)
            chunk = re.sub(r'\s+class="[^"]*"', "", chunk)
            chunk = re.sub(r"\s+style=\"[^\"]*\"", "", chunk)
            chunk = re.sub(r"\s{2,}", " ", chunk)
            return chunk.strip()[:50000]
    return ""


def paragraphs_from_text(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    # Drop chrome leftovers
    for noise in [
        "(+251) 588 940 290",
        "info@uog.edu.et",
        "Downloads",
        "Copyright ©",
        "University of Gondar| All Rights Reserved",
    ]:
        text = text.replace(noise, " ")
    text = " ".join(text.split())
    if not text:
        return "<p></p>"
    # Split roughly on sentence groups
    bits = re.split(r"(?<=[.!?])\s+(?=[A-Z“\"])", text)
    paras = []
    buf = []
    for bit in bits:
        buf.append(bit)
        if sum(len(x) for x in buf) > 280:
            paras.append(" ".join(buf))
            buf = []
    if buf:
        paras.append(" ".join(buf))
    return "".join(f"<p>{p}</p>" for p in paras[:40])


def main():
    out_dir = Path("docs/qa/coi-migration")
    out_dir.mkdir(parents=True, exist_ok=True)
    pages = []
    for url in URLS:
        req = urllib.request.Request(url, headers={"User-Agent": "UoG-CMS-Migration/1.0"})
        try:
            raw = urllib.request.urlopen(req, timeout=45).read().decode("utf-8", "replace")
        except Exception as exc:  # noqa: BLE001
            pages.append({"url": url, "error": str(exc)})
            print("FAIL", url, exc)
            continue
        parser = Extract()
        parser.feed(raw)
        html_body = entry_html(raw)
        if not html_body:
            joined = " ".join(parser.parts)
            html_body = paragraphs_from_text(joined)
        else:
            # Normalize remaining tags to p/h/ul/li/table/a/strong/em/br
            allowed = re.compile(
                r"</?(?:p|h[1-6]|ul|ol|li|table|thead|tbody|tr|th|td|a|strong|em|br|img)(?:\s[^>]*)?>",
                re.I,
            )
            # Strip disallowed tags but keep text
            cleaned = re.sub(r"<(?!/?(?:p|h[1-6]|ul|ol|li|table|thead|tbody|tr|th|td|a|strong|em|br|img)\b)[^>]+>", " ", html_body)
            cleaned = re.sub(r"\s{2,}", " ", cleaned)
            html_body = cleaned.strip()
            if "<p" not in html_body.lower() and "<h" not in html_body.lower() and "<table" not in html_body.lower():
                html_body = paragraphs_from_text(re.sub(r"<[^>]+>", " ", html_body))
        slug = url.rstrip("/").split("/")[-1] or "home"
        title = parser.title.split(" - ")[0].strip() or slug.replace("-", " ").title()
        pages.append(
            {
                "url": url,
                "slug": slug,
                "title": title,
                "html": html_body,
                "images": parser.imgs[:25],
            }
        )
        print(slug, len(html_body), title)

    (out_dir / "pages.json").write_text(json.dumps(pages, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", out_dir / "pages.json", "count", len(pages))


if __name__ == "__main__":
    main()
