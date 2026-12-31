"""Import uog.edu.et pages, news, images, and menus into the University Site."""

from __future__ import annotations

import hashlib
import ipaddress
import json
import re
import socket
import uuid
from html import unescape
from html.parser import HTMLParser
from io import BytesIO
from itertools import count
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urljoin, urlsplit, urlunsplit
from urllib.request import Request, urlopen

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from PIL import Image

from apps.api.models import Category, Post
from apps.api.post_editor import normalize_document
from apps.api.post_media import validate_post_images
from apps.audit.context import audit_context
from apps.cms.authorization import cms_administrator_allows
from apps.cms.blocks import sanitize_rich_text
from apps.cms.layout_contract import validate_layout
from apps.cms.menu_models import CUSTOM_PATH, Menu, MenuItem, validate_external_url
from apps.cms.models import Page, normalize_slug
from apps.cms.services.menu_locations import location_state, write_location
from apps.cms.services.menus import create_menu, create_menu_item, menu_etag, set_menu_active
from apps.cms.services.pages import create_page
from apps.cms.services.workflow import transition_content
from apps.cms.services.working_drafts import content_etag, save_visual_draft
from apps.media.models import MediaAsset
from apps.media.selectors import READY_IMAGE_TYPES
from apps.media.services import update_asset
from apps.media.uploads import process_asset, upload_asset
from apps.sites.footer import footer_etag, footer_values, publish_footer, save_footer
from apps.sites.models import Site
from apps.sites.models.footer import SiteFooter

SOURCE = "https://uog.edu.et"
SITE_CODE = "UOG"
CACHE = Path("/tmp/uog-uogedu-import")
UA = {"User-Agent": "UoG-CMS-Migration/1.0"}
PROTECTED_PATHS = {"/home-page", "/about-us", "/president-s-message"}
PROTECTED_SLUGS = {"home-page", "about-us", "president-s-message"}
SYSTEM_SLUGS = {
    "login", "register", "logout", "my-account", "cart", "checkout", "shop",
    "sample-page", "lost-password", "wp-login", "account",
}
IMAGE_TOKEN = "UOGIMGTOKEN{index}END"
SOURCE_HOSTS = {"uog.edu.et", "www.uog.edu.et"}


def fetch_bytes(url, *, timeout=90, limit=None):
    request = Request(url, headers=UA)
    with urlopen(request, timeout=timeout) as response:
        data = response.read() if limit is None else response.read(limit + 1)
        final = response.geturl()
    if limit is not None and len(data) > limit:
        raise ValueError("response exceeds the download limit")
    return data, final


def fetch_json(url):
    data, _final = fetch_bytes(url)
    return json.loads(data.decode("utf-8"))


def fetch_json_headers(url):
    request = Request(url, headers=UA)
    with urlopen(request, timeout=90) as response:
        payload = json.loads(response.read().decode("utf-8"))
        return payload, {key.lower(): value for key, value in response.headers.items()}


def plain_text(value):
    text = unescape(re.sub(r"<[^>]+>", " ", value or ""))
    return " ".join(text.split())


def source_path(url):
    parts = urlsplit(url)
    path = unquote(parts.path or "/")
    if not path.startswith("/"):
        path = "/" + path
    if path != "/":
        path = path.rstrip("/")
    return path or "/"


def safe_slug(value, fallback, *, limit=64):
    slug = normalize_slug(unquote(value or ""))
    slug = slug[:limit].strip("-")
    if not slug or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
        slug = fallback
    return slug[:limit].strip("-") or fallback


class MenuTreeParser(HTMLParser):
    def __init__(self, wanted):
        super().__init__()
        self.wanted = wanted
        self.menus = []
        self.ul_stack = []
        self.item_stack = []
        self.capture = False
        self.href = ""
        self.buf = []
        self.active = False
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = attrs.get("class", "")
        ident = attrs.get("id", "")
        if tag == "ul" and self.wanted(ident, classes) and not self.active:
            self.active = True
            self.depth = 1
            node = {"id": ident, "class": classes, "items": []}
            self.menus.append(node)
            self.ul_stack.append(node)
            return
        if not self.active:
            return
        if tag == "ul":
            self.depth += 1
            node = {"id": ident, "class": classes, "items": []}
            if self.item_stack:
                self.item_stack[-1].setdefault("children", []).append(node)
            self.ul_stack.append(node)
        elif tag == "li" and self.ul_stack:
            item = {"label": "", "href": "", "children": []}
            self.ul_stack[-1]["items"].append(item)
            self.item_stack.append(item)
        elif tag == "a" and self.item_stack and not self.capture:
            self.capture = True
            self.href = attrs.get("href", "")
            self.buf = []

    def handle_endtag(self, tag):
        if not self.active:
            return
        if tag == "a" and self.capture:
            label = plain_text("".join(self.buf))
            if self.item_stack and not self.item_stack[-1]["label"]:
                self.item_stack[-1]["label"] = label
                self.item_stack[-1]["href"] = self.href
            self.capture = False
        elif tag == "li" and self.item_stack:
            self.item_stack.pop()
        elif tag == "ul" and self.ul_stack:
            self.ul_stack.pop()
            self.depth -= 1
            if self.depth <= 0:
                self.active = False

    def handle_data(self, data):
        if self.capture:
            self.buf.append(data)


def parse_menu(html, wanted):
    parser = MenuTreeParser(wanted)
    parser.feed(html)
    return parser.menus[0]["items"] if parser.menus else []


def utility_links(html):
    start = html.find("downloads-2")
    end = html.find("announcements/", start if start >= 0 else 0)
    region = html[max(0, start - 400): end + 200] if start >= 0 else html
    links = []
    seen = set()
    for href, label in re.findall(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', region, flags=re.I | re.S):
        text = plain_text(label)
        if text in {"Documents", "TV", "Radio", "Announcements", "Mail"} and text not in seen:
            links.append((text, unescape(href)))
            seen.add(text)
    return links


def host_allowed(url):
    parts = urlsplit(url)
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        return False
    host = parts.hostname.lower()
    if host == "uog.edu.et" or host.endswith(".uog.edu.et"):
        return True
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, None)
        except socket.gaierror:
            return False
        for info in infos:
            address = ipaddress.ip_address(info[4][0])
            if address.is_private or address.is_loopback or address.is_link_local or address.is_reserved:
                return False
        return True
    return not (address.is_private or address.is_loopback or address.is_link_local or address.is_reserved)


class Command(BaseCommand):
    help = "Import uog.edu.et pages, 20 news posts, images, and menus into the UOG Site (DEBUG only)."

    def add_arguments(self, parser):
        parser.add_argument("--actor", default="devuser")
        parser.add_argument("--limit", type=int, default=0, help="Import only the first N pages. 0 means all.")
        parser.add_argument("--news", type=int, default=20)
        parser.add_argument("--skip-pages", action="store_true")
        parser.add_argument("--skip-news", action="store_true")
        parser.add_argument("--skip-menus", action="store_true")
        parser.add_argument("--rebuild-menus", action="store_true")

    def handle(self, **options):
        if not settings.DEBUG:
            raise CommandError("Development only")
        actor = get_user_model().objects.filter(username=options["actor"], is_active=True).first()
        site = Site.objects.filter(code=SITE_CODE).first()
        if actor is None or site is None:
            raise CommandError("Actor or UOG Site was not found.")
        if not cms_administrator_allows(actor, site.pk):
            raise CommandError("Site Administrator required for UOG")
        CACHE.mkdir(parents=True, exist_ok=True)
        self.actor = actor
        self.rebuild_menus = options["rebuild_menus"]
        self.site = site
        self.assets = {}
        self.skipped_images = []
        self.page_failures = []
        self.post_failures = []
        self.path_map = {"/": "/"}
        self.front_page_ids = set()
        self.page_by_path = {}
        self.post_by_slug = {}
        for page in Page.objects.filter(site=site).exclude(status="ARCHIVED"):
            self.page_by_path[page.path] = page
            self.path_map[page.path] = page.path
            source = ((page.metadata or {}).get("uog_import") or {}).get("source")
            if source:
                mapped = "/" if source_path(source) == "/" else page.path
                self.path_map[source_path(source)] = mapped
        for post in Post.objects.filter(site=site).exclude(status="ARCHIVED"):
            source = ((post.metadata or {}).get("uog_import") or {}).get("source")
            if source:
                self.path_map[source_path(source)] = f"/posts/{post.slug}"
                self.post_by_slug[post.slug] = post.slug

        home_html = self._cached_text("home.html", SOURCE + "/")
        if not options["skip_pages"]:
            self._import_pages(limit=options["limit"])
        if not options["skip_news"]:
            self._import_news(options["news"])
        if not options["skip_menus"]:
            self._import_menus(home_html)
        self.stdout.write(json.dumps({
            "pages": Page.objects.filter(site=site).exclude(status="ARCHIVED").count(),
            "posts": Post.objects.filter(site=site).exclude(status="ARCHIVED").count(),
            "assets": MediaAsset.objects.filter(site=site, status="READY", deleted_at__isnull=True).count(),
            "skipped_images": len(self.skipped_images),
            "page_failures": self.page_failures,
            "post_failures": self.post_failures,
            "skipped_image_samples": self.skipped_images[:12],
        }, ensure_ascii=False))

    def _cached_text(self, name, url):
        path = CACHE / name
        if path.exists():
            return path.read_text(encoding="utf-8")
        data, _final = fetch_bytes(url)
        text = data.decode("utf-8", "replace")
        path.write_text(text, encoding="utf-8")
        return text

    def _import_pages(self, *, limit):
        pages = []
        page_number = 1
        while True:
            url = f"{SOURCE}/wp-json/wp/v2/pages?per_page=50&page={page_number}&status=publish&_fields=id,slug,parent,link,title,content"
            try:
                batch, headers = fetch_json_headers(url)
            except HTTPError as error:
                if error.code == 400:
                    break
                raise
            if not batch:
                break
            pages.extend(batch)
            total_pages = int(headers.get("x-wp-totalpages") or page_number)
            self.stdout.write(f"fetched pages {len(pages)}")
            if page_number >= total_pages:
                break
            page_number += 1
        pages = [row for row in pages if safe_slug(row.get("slug"), f"uog-{row['id']}") not in SYSTEM_SLUGS]
        by_id = {row["id"]: row for row in pages}
        planned = self._plan_pages(pages, by_id)
        if limit:
            planned = planned[:limit]
            keep = {row["id"] for row in planned}
            planned = [row for row in planned if row["parent"] in {0, None} or row["parent"] in keep or row["parent"] not in by_id]
        self.stdout.write(f"importing {len(planned)} pages")
        created = {}
        for index, row in enumerate(planned, start=1):
            try:
                page = self._upsert_page(row, created)
                created[row["id"]] = page
                mapped_path = "/" if source_path(row["link"]) == "/" else page.path
                self.path_map[source_path(row["link"])] = mapped_path
                if mapped_path == "/":
                    self.path_map[page.path] = "/"
                self.page_by_path[page.path] = page
            except Exception as error:  # noqa: BLE001 - keep the rest of the import moving
                self.page_failures.append({"id": row["id"], "slug": row.get("slug"), "error": str(error)[:300]})
                self.stdout.write(f"page failed {row['id']}: {error}")
            if index % 25 == 0 or index == len(planned):
                self.stdout.write(f"pages {index}/{len(planned)}")

    def _plan_pages(self, pages, by_id):
        remaining = {row["id"]: row for row in pages}
        ordered = []
        while remaining:
            progressed = False
            for page_id, row in list(remaining.items()):
                parent_id = row.get("parent") or 0
                if parent_id and parent_id in remaining:
                    continue
                ordered.append(row)
                remaining.pop(page_id)
                progressed = True
            if not progressed:
                ordered.extend(remaining.values())
                break
        used = {}
        for page in Page.objects.filter(site=self.site).exclude(status="ARCHIVED"):
            used.setdefault(page.parent_id, set()).add(page.slug)
        planned = []
        local_parent = {}
        for row in ordered:
            parent_wp = row.get("parent") or 0
            parent_local_id = local_parent.get(parent_wp)
            slug = safe_slug(row.get("slug"), f"uog-{row['id']}")
            protected = parent_wp == 0 and slug in PROTECTED_SLUGS
            if protected:
                existing = Page.objects.filter(site=self.site, path=f"/{slug}").exclude(status="ARCHIVED").first()
                if existing:
                    self.path_map[source_path(row["link"])] = existing.path
                    local_parent[row["id"]] = existing.pk
                    continue
            siblings = used.setdefault(parent_local_id, set())
            candidate = slug
            suffix = 2
            while candidate in siblings:
                candidate = f"{slug[:58]}-{row['id'] if suffix == 2 else suffix}"[:64].strip("-")
                suffix += 1
            siblings.add(candidate)
            row = dict(row)
            row["local_slug"] = candidate
            row["local_parent_wp"] = parent_wp
            planned.append(row)
            local_parent[row["id"]] = ("pending", row["id"])
        # Parent ids are resolved after create. Store planned parent slug chain for path map later.
        return planned

    def _upsert_page(self, row, created):
        existing = Page.objects.filter(site=self.site, metadata__uog_import__wp_id=row["id"]).exclude(status="ARCHIVED").first()
        parent = None
        parent_wp = row.get("local_parent_wp") or 0
        if parent_wp:
            parent = created.get(parent_wp)
            if parent is None:
                parent_row = Page.objects.filter(site=self.site, metadata__uog_import__wp_id=parent_wp).exclude(status="ARCHIVED").first()
                parent = parent_row
        title = plain_text(row.get("title", {}).get("rendered") or "")[:255] or f"Page {row['id']}"
        if existing is None:
            existing = Page.objects.filter(site=self.site, slug=row["local_slug"], parent=parent).exclude(status="ARCHIVED").first()
            if existing and existing.path in PROTECTED_PATHS:
                self.path_map[source_path(row["link"])] = existing.path
                return existing
        if existing is None:
            existing = create_page(
                site=self.site,
                title=title,
                slug=row["local_slug"],
                parent=parent,
                actor=self.actor,
                blocks=[],
                metadata={"uog_import": {"wp_id": row["id"], "source": row.get("link")}},
            )
        elif existing.path in PROTECTED_PATHS:
            self.path_map[source_path(row["link"])] = existing.path
            return existing
        html = (row.get("content") or {}).get("rendered") or ""
        layout = self._page_layout(title, html, row.get("link") or SOURCE)
        existing.metadata = {**(existing.metadata or {}), "uog_import": {"wp_id": row["id"], "source": row.get("link")}}
        existing.title = title
        existing.updated_by = self.actor
        existing.save(update_fields=["metadata", "title", "updated_by"])
        existing = save_visual_draft(
            site_id=self.site.pk,
            page_id=existing.pk,
            actor=self.actor,
            if_match=content_etag(existing),
            visual_layout=layout,
        )
        if existing.status != "PUBLISHED":
            existing = transition_content(
                existing.pk,
                action="publish",
                actor=self.actor,
                expected_revision=existing.revision_number,
                comment="Imported from uog.edu.et",
            )
        return existing

    def _page_layout(self, title, html, base):
        widgets = [self._widget("headline", text=title[:400], level=2)]
        widgets.extend(self._content_widgets(html, base, title))
        if len(widgets) == 1:
            widgets.append(self._widget("editor", html=f"<p>{title}</p>"))
        rows = []
        uid = self._ids()
        # Rebuild ids through the row helper so every node id is unique.
        packed = []
        for widget in widgets:
            packed.append(widget)
        # Column children max 50, layout nodes max 200.
        chunks = [packed[index:index + 48] for index in range(0, len(packed), 48)]
        kept = []
        nodes = 0
        for chunk in chunks:
            cost = 2 + len(chunk)
            if nodes + cost > 200 or len(kept) >= 50:
                break
            kept.append(chunk)
            nodes += cost
        if not kept:
            kept = [[self._widget("editor", html=f"<p>{title}</p>")]]
        for chunk in kept:
            rows.append(self._row(uid, chunk))
        layout = {
            "schema_version": 1,
            "settings": {"show_title": False, "content_width": "wide"},
            "rows": rows,
        }
        validate_layout(layout)
        return layout

    def _content_widgets(self, html, base, title):
        prepared, images = self._extract_images(html or "", base)
        prepared = self._rewrite_links(prepared, base)
        prepared = re.sub(r"<h1\b", "<h2", prepared, flags=re.I)
        prepared = re.sub(r"</h1>", "</h2>", prepared, flags=re.I)
        prepared = re.sub(r"<h[56]\b", "<h4", prepared, flags=re.I)
        prepared = re.sub(r"</h[56]>", "</h4>", prepared, flags=re.I)
        cleaned = sanitize_rich_text(prepared)
        parts = re.split(r"(UOGIMGTOKEN\d+END)", cleaned)
        widgets = []
        text_bits = []

        def flush():
            blob = "".join(text_bits).strip()
            text_bits.clear()
            if not blob or not plain_text(blob):
                return
            for chunk in self._split_html(blob):
                widgets.append(self._widget("editor", html=chunk))

        for part in parts:
            match = re.fullmatch(r"UOGIMGTOKEN(\d+)END", part or "")
            if not match:
                text_bits.append(part)
                continue
            flush()
            image = images[int(match.group(1))]
            asset_id = self._ensure_image(image["url"], image["alt"] or title)
            if asset_id:
                widgets.append(self._widget("image", asset_id=asset_id, alt=(image["alt"] or title)[:255]))
        flush()
        return widgets

    def _extract_images(self, html, base):
        images = []

        def replace(match):
            tag = match.group(0)
            src = ""
            for attr in ("src", "data-src", "data-lazy-src", "data-orig-file"):
                found = re.search(rf'{attr}=["\']([^"\']+)["\']', tag, flags=re.I)
                if found and not found.group(1).startswith("data:"):
                    src = found.group(1)
                    break
            if not src:
                srcset = re.search(r'srcset=["\']([^"\']+)["\']', tag, flags=re.I)
                if srcset:
                    src = srcset.group(1).split(",")[0].strip().split(" ")[0]
            alt_match = re.search(r'alt=["\']([^"\']*)["\']', tag, flags=re.I)
            alt = plain_text(alt_match.group(1)) if alt_match else ""
            if not src:
                return ""
            images.append({"url": urljoin(base, unescape(src)), "alt": alt})
            return f"<p>{IMAGE_TOKEN.format(index=len(images) - 1)}</p>"

        stripped = re.sub(r"<img\b[^>]*>", replace, html, flags=re.I)
        return stripped, images

    def _rewrite_links(self, html, base):
        def replace(match):
            href = unescape(match.group(1))
            absolute = urljoin(base, href)
            mapped = self._map_url(absolute)
            return f'href="{mapped}"'

        return re.sub(r'href=["\']([^"\']+)["\']', replace, html, flags=re.I)

    def _map_url(self, url):
        parts = urlsplit(url)
        if parts.scheme and parts.scheme not in {"http", "https"}:
            return url
        host = (parts.hostname or "").lower()
        if host and host not in SOURCE_HOSTS:
            return url
        path = source_path(url)
        if path in self.path_map:
            mapped = self.path_map[path]
            if parts.fragment:
                mapped += "#" + parts.fragment
            return mapped
        slug = path.rsplit("/", 1)[-1]
        if slug in self.post_by_slug:
            return f"/posts/{self.post_by_slug[slug]}"
        if not host:
            return path or "/"
        return urlunsplit((parts.scheme or "https", parts.netloc, parts.path, parts.query, parts.fragment))

    def _split_html(self, html):
        if len(html) <= 19000:
            return [html]
        chunks = []
        current = ""
        pieces = re.split(r"(</p>|</ul>|</ol>|</table>|</h2>|</h3>|</h4>|</blockquote>)", html)
        assembled = []
        for index in range(0, len(pieces), 2):
            assembled.append(pieces[index] + (pieces[index + 1] if index + 1 < len(pieces) else ""))
        for piece in assembled:
            if len(current) + len(piece) > 19000 and current:
                chunks.append(current)
                current = piece
            else:
                current += piece
        if current.strip():
            chunks.append(current)
        return [chunk for chunk in chunks if plain_text(chunk)]

    def _ensure_image(self, url, alt):
        if url in self.assets:
            return self.assets[url]
        if not host_allowed(url):
            self.skipped_images.append({"url": url, "reason": "blocked host"})
            self.assets[url] = None
            return None
        try:
            try:
                data, final = fetch_bytes(url, timeout=60, limit=settings.MEDIA_IMAGE_MAX_BYTES)
            except HTTPError as error:
                original = re.sub(r"-\d+x\d+(?=\.(?:jpe?g|png|webp|gif)$)", "", url, flags=re.I)
                if error.code != 404 or original == url:
                    raise
                data, final = fetch_bytes(original, timeout=60, limit=settings.MEDIA_IMAGE_MAX_BYTES)
            if not host_allowed(final):
                raise ValueError("redirected to a blocked host")
            filename, payload = self._image_payload(final or url, data)
            checksum = hashlib.sha256(payload).hexdigest()
            asset = MediaAsset.objects.filter(
                site_id=self.site.pk, checksum=checksum, status="READY", deleted_at__isnull=True,
            ).first()
            if asset is None:
                asset = upload_asset(
                    self.actor,
                    self.site.pk,
                    BytesIO(payload),
                    filename=filename,
                    request_key=uuid.uuid5(uuid.NAMESPACE_URL, f"{self.site.pk}:{checksum}"),
                    expected_length=len(payload),
                )
                if asset.status == "PENDING":
                    process_asset(asset.pk)
                    asset.refresh_from_db()
            if asset.status != "READY" or asset.detected_mime not in READY_IMAGE_TYPES:
                raise ValueError(f"asset status {asset.status}")
            update_asset(
                self.actor,
                self.site.pk,
                asset.pk,
                changes={
                    "alt_text": (alt or filename)[:1000],
                    "display_name": filename[:255],
                    "categories": ["UoG import"],
                },
            )
            self.assets[url] = str(asset.pk)
            return str(asset.pk)
        except Exception as error:  # noqa: BLE001 - skip one image and continue
            self.skipped_images.append({"url": url, "reason": str(error)[:180]})
            self.assets[url] = None
            return None

    def _image_payload(self, url, data):
        name = unquote(urlsplit(url).path.rsplit("/", 1)[-1] or "image")
        name = re.sub(r"[^A-Za-z0-9._-]+", "-", name).strip("-.") or "image"
        lowered = name.lower()
        if lowered.endswith((".png", ".jpg", ".jpeg", ".webp")) and not lowered.endswith(".gif"):
            if "." not in name:
                name += ".jpg"
            return name[:180], data
        image = Image.open(BytesIO(data))
        image = image.convert("RGBA") if image.mode in {"P", "RGBA", "LA"} else image.convert("RGB")
        output = BytesIO()
        image.save(output, format="PNG")
        stem = name.rsplit(".", 1)[0][:160] or "image"
        return f"{stem}.png", output.getvalue()

    def _import_news(self, count_wanted):
        category, _created = Category.objects.get_or_create(
            site=self.site,
            code="UOG_NEWS",
            defaults={"name": "UoG News", "slug": "uog-news", "created_by": self.actor, "updated_by": self.actor},
        )
        if category.status != "PUBLISHED":
            category = transition_content(category.pk, action="publish", actor=self.actor, comment="Imported UoG News category")
        posts = fetch_json(
            f"{SOURCE}/wp-json/wp/v2/posts?categories=83&per_page={max(count_wanted, 1)}&_embed=1"
            "&_fields=id,slug,link,title,excerpt,content,featured_media,date,_embedded"
        )
        self.stdout.write(f"importing {len(posts)} news posts")
        for row in posts[:count_wanted]:
            try:
                post = self._upsert_post(row, category)
                self.post_by_slug[safe_slug(row.get("slug"), f"uog-news-{row['id']}")] = post.slug
                self.post_by_slug[post.slug] = post.slug
                self.path_map[source_path(row["link"])] = f"/posts/{post.slug}"
            except Exception as error:  # noqa: BLE001
                self.post_failures.append({"id": row["id"], "error": str(error)[:300]})
                self.stdout.write(f"post failed {row['id']}: {error}")

    def _upsert_post(self, row, category):
        title = plain_text(row.get("title", {}).get("rendered") or "")[:255] or f"News {row['id']}"
        existing = Post.objects.filter(site=self.site, metadata__uog_import__wp_id=row["id"]).exclude(status="ARCHIVED").first()
        if existing is None:
            existing = Post.objects.filter(site=self.site, title=title).exclude(status="ARCHIVED").first()
        slug = safe_slug(row.get("slug"), f"uog-news-{row['id']}", limit=128)
        if existing is None and Post.objects.filter(site=self.site, slug=slug).exclude(status="ARCHIVED").exists():
            slug = f"{slug[:110]}-{row['id']}"[:128]
        if (
            existing is not None
            and (existing.metadata or {}).get("uog_import", {}).get("wp_id") == row["id"]
            and existing.slug != slug
            and not Post.objects.filter(site=self.site, slug=slug).exclude(pk=existing.pk).exists()
        ):
            if existing.status == "PUBLISHED":
                transition_content(existing.pk, action="unpublish", actor=self.actor, comment="Correct imported news permalink")
                existing = transition_content(existing.pk, action="restore", actor=self.actor, comment="Correct imported news permalink")
            existing.slug = slug
            existing.save(update_fields=["slug"])
        html, featured = self._article_html(row, title)
        excerpt = plain_text((row.get("excerpt") or {}).get("rendered") or "")[:500]
        if existing is None:
            post = Post(
                site=self.site,
                title=title,
                slug=slug,
                excerpt=excerpt,
                content=plain_text(html)[:20000] or title,
                author=self.actor,
                featured_media=featured,
                metadata={
                    "post_editor": {"schema_version": 1, "html": html},
                    "post_media": {"featured_alt": title[:255]} if featured else {},
                    "uog_import": {"wp_id": row["id"], "source": row.get("link"), "date": row.get("date")},
                },
                created_by=self.actor,
                updated_by=self.actor,
            )
            validate_post_images(post, actor=self.actor)
            with audit_context(actor_kind="USER", actor_id=str(self.actor.pk)):
                post.save(taxonomy={"categories": [category]})
            existing = post
        elif (
            existing is not None
            and existing.status != "PUBLISHED"
            and (existing.metadata or {}).get("uog_import", {}).get("wp_id") == row["id"]
        ):
            existing.title = title
            existing.excerpt = excerpt
            existing.content = plain_text(html)[:20000] or title
            existing.featured_media = featured or existing.featured_media
            existing.metadata = {
                **(existing.metadata or {}),
                "post_editor": {"schema_version": 1, "html": html},
                "post_media": {"featured_alt": title[:255]} if (featured or existing.featured_media) else existing.metadata.get("post_media", {}),
                "uog_import": {"wp_id": row["id"], "source": row.get("link"), "date": row.get("date")},
            }
            existing.updated_by = self.actor
            validate_post_images(existing, actor=self.actor)
            with audit_context(actor_kind="USER", actor_id=str(self.actor.pk)):
                existing.save()
        if existing.status != "PUBLISHED":
            existing = transition_content(
                existing.pk,
                action="publish",
                actor=self.actor,
                comment="Imported from uog.edu.et",
            )
        return existing

    def _article_html(self, row, title):
        base = row.get("link") or SOURCE
        html = (row.get("content") or {}).get("rendered") or ""
        prepared, images = self._extract_images(html, base)
        prepared = self._rewrite_links(prepared, base)
        prepared = re.sub(r"<h1\b", "<h2", prepared, flags=re.I)
        prepared = re.sub(r"</h1>", "</h2>", prepared, flags=re.I)
        replacements = {}
        for index, image in enumerate(images):
            asset_id = self._ensure_image(image["url"], image["alt"] or title)
            if not asset_id:
                replacements[IMAGE_TOKEN.format(index=index)] = ""
                continue
            alt = (image["alt"] or title)[:200] or title[:200]
            node = str(uuid.uuid4())
            replacements[IMAGE_TOKEN.format(index=index)] = (
                f'<img data-asset-id="{asset_id}" data-node-id="{node}" alt="{alt}">'
            )
        for token, markup in replacements.items():
            prepared = prepared.replace(token, markup)
        if not plain_text(prepared):
            excerpt = plain_text((row.get("excerpt") or {}).get("rendered") or "")
            prepared = f"{prepared}<p>{excerpt or title}</p>"
        document = normalize_document({"schema_version": 1, "html": prepared})
        featured = ""
        embedded = ((row.get("_embedded") or {}).get("wp:featuredmedia") or [{}])[0]
        featured_url = embedded.get("source_url") or ""
        if featured_url:
            asset_id = self._ensure_image(featured_url, plain_text(embedded.get("alt_text") or "") or title)
            if asset_id:
                featured = f"sites/{self.site.pk}/assets/{asset_id}"
        return document["html"], featured

    def _import_menus(self, home_html):
        header_items = parse_menu(
            home_html,
            lambda ident, classes: "menu-main-menu" in classes.split(),
        )
        important = parse_menu(home_html, lambda ident, classes: ident == "menu-important-links")
        resource = parse_menu(home_html, lambda ident, classes: ident == "menu-resource")
        utility = utility_links(home_html)
        if not header_items:
            raise CommandError("The uog.edu.et header menu could not be read.")
        header = self._rebuild_menu("uog-header", "UoG header", header_items)
        links = self._rebuild_menu("uog-footer-links", "Important Links", important)
        resources = self._rebuild_menu("uog-footer-resource", "Resource", resource)
        utility_menu = self._rebuild_menu(
            "uog-utility",
            "UoG utility",
            [{"label": label, "href": href, "children": []} for label, href in utility],
        )
        self._assign("header", menu_id=header)
        self._assign("secondary", menu_id=utility_menu)
        self._assign("footer", menu_ids=[links, resources])
        self._publish_footer_columns(links, resources)
        self.stdout.write(f"menus header={len(header_items)} footer={len(important)}/{len(resource)} utility={len(utility)}")

    def _rebuild_menu(self, code, name, items):
        menu = Menu.objects.filter(site=self.site, code=code).first()
        if menu is None:
            menu = create_menu(actor=self.actor, site_id=self.site.pk, name=name, code=code, location="", is_active=False)
        elif menu.items.exists() and not self.rebuild_menus:
            if not menu.is_active:
                menu.refresh_from_db()
                set_menu_active(menu.pk, actor=self.actor, expected=menu_etag(menu), active=True)
            return str(menu.pk)
        elif menu.items.exists() and self.rebuild_menus:
            raise CommandError("Menu codes cannot be renamed. Update the existing menu items instead.")
        self._add_items(menu, items, parent=None, depth=1)
        menu.refresh_from_db()
        set_menu_active(menu.pk, actor=self.actor, expected=menu_etag(menu), active=True)
        return str(menu.pk)

    def _add_items(self, menu, items, *, parent, depth):
        if depth > 6:
            return
        for item in items:
            label = (item.get("label") or "").strip()[:255]
            if not label:
                continue
            fields = self._destination(label, item.get("href") or "")
            fields["label"] = label
            if parent is not None:
                fields["parent_id"] = parent.pk
            menu.refresh_from_db()
            try:
                created = create_menu_item(menu.pk, actor=self.actor, expected=menu_etag(menu), **fields)
            except ValidationError:
                created = create_menu_item(
                    menu.pk,
                    actor=self.actor,
                    expected=menu_etag(menu),
                    label=label,
                    item_type=MenuItem.ItemType.CUSTOM,
                    target="/",
                    **({"parent_id": parent.pk} if parent is not None else {}),
                )
            children = []
            for child_menu in item.get("children") or []:
                children.extend(child_menu.get("items") or [])
            if children:
                self._add_items(menu, children, parent=created, depth=depth + 1)

    def _destination(self, label, href):
        href = (href or "").strip()
        if not href or href == "#" or label.casefold() == "home":
            return {"item_type": MenuItem.ItemType.CUSTOM, "target": "/"}
        absolute = urljoin(SOURCE + "/", href)
        mapped = self._map_url(absolute)
        parts = urlsplit(mapped)
        if mapped.startswith("/posts/") and mapped.count("/") == 2:
            post = Post.objects.filter(site=self.site, slug=mapped.rsplit("/", 1)[-1], status="PUBLISHED").first()
            if post:
                return {"item_type": MenuItem.ItemType.POST, "post_id": post.pk}
        if mapped.startswith("/") and not mapped.startswith("//"):
            path = mapped.split("#", 1)[0].split("?", 1)[0]
            page = self.page_by_path.get(path) or Page.objects.filter(site=self.site, path=path, status="PUBLISHED").first()
            if page and page.status == "PUBLISHED":
                return {"item_type": MenuItem.ItemType.PAGE, "page_id": page.pk}
            if CUSTOM_PATH.fullmatch(path):
                return {"item_type": MenuItem.ItemType.CUSTOM, "target": path}
        if parts.scheme in {"http", "https"}:
            try:
                validate_external_url(mapped)
                return {"item_type": MenuItem.ItemType.EXTERNAL, "target": mapped}
            except ValidationError:
                return {"item_type": MenuItem.ItemType.CUSTOM, "target": "/"}
        return {"item_type": MenuItem.ItemType.CUSTOM, "target": "/"}

    def _assign(self, location, **kwargs):
        state = next(row for row in location_state(self.site) if row["location"] == location)
        row = write_location(self.site.pk, location, actor=self.actor, expected=state["version"], replace=True, **kwargs)
        write_location(self.site.pk, location, actor=self.actor, expected=row["version"], publish=True)

    def _publish_footer_columns(self, links_id, resource_id):
        row = SiteFooter.objects.filter(site=self.site).first()
        expected = footer_etag(self.site.pk, row)
        save_footer(
            self.site.pk,
            {
                "columns": [
                    {"menu": links_id, "heading": "Important Links", "description": ""},
                    {"menu": resource_id, "heading": "Resource", "description": ""},
                ],
            },
            actor=self.actor,
            expected=expected,
        )
        row = SiteFooter.objects.get(site=self.site)
        publish_footer(self.site.pk, actor=self.actor, expected=footer_etag(self.site.pk, row))

    def _ids(self):
        counter = count(1)

        def uid(prefix="uog"):
            return f"uog-{prefix}-{next(counter):04d}"

        return uid

    def _widget(self, kind, **props):
        return {"id": f"tmp-{kind}-{uuid.uuid4().hex[:12]}", "type": kind, "props": props}

    def _row(self, uid, children):
        normalized = []
        for child in children:
            normalized.append({**child, "id": uid(child["type"][:8])})
        return {
            "id": uid("row"),
            "type": "section",
            "ratios": [100],
            "style": {"content_width": "wide", "padding": "md"},
            "columns": [{"id": uid("col"), "type": "column", "children": normalized}],
            "responsive": {"mobile": {"stack": True, "gap": "md"}},
        }
