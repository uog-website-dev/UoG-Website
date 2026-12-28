"""Shared menu destination eligibility. Never return private target metadata."""
from types import SimpleNamespace
import re

from django.core.exceptions import ValidationError
from django.utils import timezone

from apps.sites.selectors.modules import available_module_codes

from .menu_models import CUSTOM_PATH, validate_external_url
from .models import ContentStatus, Page, PublishedContentSnapshot, Visibility

SNAPSHOT_FIELDS = (
    "id", "site_id", "label", "description", "presentation", "image_id", "item_type",
    "page_id", "post_id", "category_id", "target", "parent_id", "sort_order", "is_active",
)
PROGRAM_ROUTE = re.compile(r"^/academics/programs/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/?$")


def snapshot_items(menu):
    if hasattr(menu, "snapshot_item_rows"):
        rows = (
            {key: getattr(item, key) for key in SNAPSHOT_FIELDS}
            for item in menu.snapshot_item_rows
        )
    else:
        rows = menu.items.order_by("sort_order", "id").values(*SNAPSHOT_FIELDS)
    return [
        {
            key: str(value) if value is not None and (
                key.endswith("_id") and key != "site_id" or key == "id"
            ) else value
            for key, value in row.items()
        }
        for row in rows
    ]


def published_rows(menu):
    if menu.published_items is None:  # Trusted legacy system-created menus, until first publication.
        return list(menu.items.order_by("sort_order", "id"))
    return [
        SimpleNamespace(
            **{
                key: int(value) if key == "site_id" else value
                for key, value in row.items()
            },
            pk=row["id"],
        )
        for row in menu.published_items
    ]


def resolve_destination(item):
    return resolve_destinations((item,)).get(_item_key(item))


def resolve_destinations(items):
    """Resolve many destinations with a fixed query shape (not per-item)."""
    from apps.api.models import Category, Post

    now = timezone.now()
    items = list(items)
    resolved = {}
    page_ids, post_ids, category_ids = set(), set(), set()
    site_ids = set()
    program_routes = {}

    for item in items:
        kind = item.item_type
        if kind in {"external", "custom"}:
            match = PROGRAM_ROUTE.fullmatch(item.target or "") if kind == "custom" else None
            if match:
                program_routes.setdefault(item.site_id, []).append((item, match.group(1)))
            else:
                resolved[_item_key(item)] = _static_target(item)
            continue
        if kind in {"docs", "events", "staff", "jobs", "whoswho", "pay", "gebeya"}:
            site_ids.add(item.site_id)
            continue
        if kind == "jobcat":
            site_ids.add(item.site_id)
            continue
        if kind not in {"page", "post", "news", "category"}:
            resolved[_item_key(item)] = None
            continue
        site_ids.add(item.site_id)
        if kind == "page" and item.page_id:
            page_ids.add(item.page_id)
        elif kind == "category" and item.category_id:
            category_ids.add(item.category_id)
        elif kind == "post" and item.post_id:
            post_ids.add(item.post_id)

    for site_id, routes in program_routes.items():
        from apps.sites.models import Site
        from apps.sites.course_catalog import public_catalog_settings_payload
        from apps.sites.api.public_course_catalog import _public_program_queryset

        site = Site.objects.filter(pk=site_id, status=Site.Status.ACTIVE).first()
        settings_payload = public_catalog_settings_payload(site) if site else None
        if settings_payload is None:
            for item, _stable_id in routes:
                resolved[_item_key(item)] = None
            continue
        programs, _scope = _public_program_queryset(site, settings_payload)
        visible = {str(value) for value in programs.filter(
            stable_id__in=[stable_id for _item, stable_id in routes],
        ).values_list("stable_id", flat=True)}
        for item, stable_id in routes:
            resolved[_item_key(item)] = item.target if stable_id in visible else None

    modules_by_site = {
        site_id: available_module_codes(site_id) for site_id in site_ids
    }
    event_paths = {}
    events_sites = {
        item.site_id for item in items
        if item.item_type == "events" and "EVENTS" in modules_by_site.get(item.site_id, ())
    }
    if events_sites:
        from apps.sites.models.event_settings import SiteEventSettings

        for row in SiteEventSettings.objects.filter(site_id__in=events_sites).only("site_id", "public_list_path"):
            path = (row.public_list_path or "/events").strip() or "/events"
            event_paths[row.site_id] = path if CUSTOM_PATH.fullmatch(path) else "/events"
    staff_paths = {}
    staff_sites = {
        item.site_id for item in items
        if item.item_type == "staff" and "STAFF_DIRECTORY" in modules_by_site.get(item.site_id, ())
    }
    if staff_sites:
        from apps.sites.models.staff_directory_settings import SiteStaffDirectorySettings

        for row in SiteStaffDirectorySettings.objects.filter(site_id__in=staff_sites).only("site_id", "public_list_path"):
            path = (row.public_list_path or "/staff").strip() or "/staff"
            staff_paths[row.site_id] = path if CUSTOM_PATH.fullmatch(path) else "/staff"
    job_paths = {}
    jobs_sites = {
        item.site_id for item in items
        if item.item_type in {"jobs", "jobcat"}
        and "JOB_NOTICE_BOARD" in modules_by_site.get(item.site_id, ())
    }
    if jobs_sites:
        from apps.sites.models.job_notice_settings import SiteJobNoticeSettings

        for row in SiteJobNoticeSettings.objects.filter(site_id__in=jobs_sites).only("site_id", "public_list_path"):
            path = (row.public_list_path or "/jobs").strip() or "/jobs"
            job_paths[row.site_id] = path if CUSTOM_PATH.fullmatch(path) else "/jobs"
    for item in items:
        key = _item_key(item)
        if key in resolved:
            continue
        if item.item_type == "docs":
            resolved[key] = (
                "/documents" if "DOCUMENTS" in modules_by_site.get(item.site_id, ()) else None
            )
        elif item.item_type == "events":
            resolved[key] = (
                event_paths.get(item.site_id, "/events")
                if "EVENTS" in modules_by_site.get(item.site_id, ())
                else None
            )
        elif item.item_type == "staff":
            resolved[key] = (
                staff_paths.get(item.site_id, "/staff")
                if "STAFF_DIRECTORY" in modules_by_site.get(item.site_id, ())
                else None
            )
        elif item.item_type == "jobs":
            resolved[key] = (
                job_paths.get(item.site_id, "/jobs")
                if "JOB_NOTICE_BOARD" in modules_by_site.get(item.site_id, ())
                else None
            )
        elif item.item_type == "whoswho":
            resolved[key] = (
                "/whoswho" if "WHO_IS_WHO" in modules_by_site.get(item.site_id, ()) else None
            )
        elif item.item_type == "pay":
            resolved[key] = "/uogpay" if "PAYMENTS" in modules_by_site.get(item.site_id, ()) else None
        elif item.item_type == "gebeya":
            resolved[key] = "/gebeya" if "GEBEYA" in modules_by_site.get(item.site_id, ()) else None
    pages = {
        str(row.pk): row
        for row in (
            Page.objects.filter(pk__in=page_ids, status=ContentStatus.PUBLISHED)
            if page_ids else ()
        )
    }
    posts = {
        str(row.pk): row
        for row in (
            Post.objects.filter(pk__in=post_ids, status=ContentStatus.PUBLISHED)
            if post_ids else ()
        )
    }
    categories = {
        str(row.pk): row
        for row in (
            Category.objects.filter(
                pk__in=category_ids, status=ContentStatus.PUBLISHED,
            )
            if category_ids else ()
        )
    }
    job_category_ids = {
        item.category_id for item in items
        if item.item_type == "jobcat" and item.category_id
    }
    job_categories = {
        str(row.pk): row
        for row in (
            Category.objects.filter(
                pk__in=job_category_ids,
                kind=Category.Kind.JOBS,
                is_active=True,
            )
            if job_category_ids else ()
        )
    }
    content_ids = {
        *(row.pk for row in pages.values()),
        *(row.pk for row in posts.values()),
        *(row.pk for row in categories.values()),
    }
    snapshots = {}
    if content_ids:
        for row in (
            PublishedContentSnapshot.objects
            .filter(content_id__in=content_ids)
            .order_by("content_id", "-version")
            .distinct("content_id")
        ):
            snapshots[str(row.content_id)] = row

    for item in items:
        key = _item_key(item)
        if key in resolved:
            continue
        kind = item.item_type
        if kind == "jobcat":
            if "JOB_NOTICE_BOARD" not in modules_by_site.get(item.site_id, ()):
                resolved[key] = None
                continue
            obj = job_categories.get(str(item.category_id))
            if obj is None or obj.site_id != item.site_id:
                resolved[key] = None
                continue
            list_path = job_paths.get(item.site_id, "/jobs")
            resolved[key] = f"{list_path}?category={obj.slug}"
            continue
        module = "PAGES" if kind == "page" else "POSTS"
        if module not in modules_by_site.get(item.site_id, ()):
            resolved[key] = None
            continue
        if kind == "news":
            resolved[key] = "/posts"
            continue
        if kind == "page":
            obj = pages.get(str(item.page_id))
        elif kind == "category":
            obj = categories.get(str(item.category_id))
        else:
            obj = posts.get(str(item.post_id))
        if (
            obj is None
            or obj.site_id != item.site_id
            or (obj.published_at and obj.published_at > now)
        ):
            resolved[key] = None
            continue
        if kind == "category":
            resolved[key] = (
                "/posts/categories/" + obj.slug
                if obj.is_active and obj.published_at
                else None
            )
            continue
        if kind == "page" and obj.visibility not in {Visibility.PUBLIC, Visibility.UNLISTED}:
            resolved[key] = None
            continue
        publication = snapshots.get(str(obj.pk))
        payload = publication.payload if publication else {}
        if publication and publication.published_at > now:
            resolved[key] = None
            continue
        if kind == "page":
            resolved[key] = payload.get("path", obj.path)
        else:
            resolved[key] = "/posts/" + payload.get("slug", obj.slug)
    return resolved


def destination_state(item):
    return "ready" if resolve_destination(item) else "unavailable"


def menu_origin(site_id):
    from django.conf import settings
    from apps.sites.models import SiteDomain

    domain = SiteDomain.objects.filter(
        site_id=site_id, status="ACTIVE", is_primary=True,
    ).first()
    return (
        f"{'http' if settings.DEBUG else 'https'}://{domain.hostname}"
        if domain else None
    )


def _item_key(item):
    return getattr(item, "pk", None) or id(item)


def _static_target(item):
    kind = item.item_type
    try:
        if kind == "external":
            validate_external_url(item.target)
        elif not CUSTOM_PATH.fullmatch(item.target):
            return None
    except (ValidationError, TypeError):
        return None
    return item.target
