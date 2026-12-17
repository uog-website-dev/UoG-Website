"""Published widget data and visitor contact receipts inside the resolved Site."""
import hashlib
import ipaddress
import socket
import time
from functools import lru_cache
from uuid import UUID
from urllib.parse import urlsplit

from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema, OpenApiParameter
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound, PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from apps.api.models import Category, Post, Tag
from apps.media.delivery import image_response, ImageDeliveryMixin, WebPImageRenderer
from apps.media.models import MediaAsset
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.api.access import Conflict
from apps.sites.api.serializers import StrictFields
from apps.sites.selectors.modules import module_is_available
from apps.sites.models import Site
from ..contact_models import ContactSubmission
from ..layout_contract import iter_nodes
from ..models import ContentStatus, Page, PublishedContentSnapshot, Visibility
from .public import _locale, _post_snapshot_data, _snapshot_data, _resolved_site
from ..selectors.pages import public_pages


class WidgetQuery(StrictFields, serializers.Serializer):
    source = serializers.ChoiceField(
        choices=(
            "identity", "posts", "pages", "taxonomy", "menu", "breadcrumbs",
            "documents", "events", "staff", "leadership", "jobs", "programs", "courses",
        ),
    )
    page_id = serializers.UUIDField(required=False)
    menu_code = serializers.ChoiceField(choices=("header","footer","sidebar","primary","secondary"),default="header")
    limit = serializers.IntegerField(default=12, min_value=1, max_value=50)
    locale = serializers.CharField(required=False, max_length=35)
    category = serializers.SlugField(required=False, max_length=128)
    tag = serializers.SlugField(required=False, max_length=128)
    taxonomy_code = serializers.ChoiceField(choices=("categories", "category", "tags", "tag"), default="categories")
    document_categories = serializers.CharField(required=False, max_length=2000)
    document_sort = serializers.ChoiceField(choices=("newest", "oldest", "title"), default="newest")
    lifecycle = serializers.ChoiceField(
        choices=("upcoming", "past", "in_progress", "directory_upcoming"),
        required=False,
        default="upcoming",
    )
    organization = serializers.IntegerField(required=False, min_value=1)
    degree_level = serializers.CharField(required=False, max_length=32)
    program = serializers.CharField(required=False, max_length=64)
    role = serializers.CharField(required=False, max_length=32)
    sort = serializers.CharField(required=False, max_length=32)
    profile_ids = serializers.CharField(required=False, max_length=2000)
    featured = serializers.BooleanField(required=False)
    status = serializers.ChoiceField(
        choices=("OPEN", "UPCOMING", "ALL", "open", "upcoming", "all"),
        required=False,
    )

    def to_internal_value(self, data):
        if hasattr(data, "getlist") and any(len(data.getlist(key)) != 1 for key in data):
            raise serializers.ValidationError({"query": ["Supply each query parameter once."]})
        return super().to_internal_value(dict(data.items()))


class WidgetPayload(serializers.Serializer):
    site = serializers.IntegerField()
    source = serializers.CharField()
    results = serializers.ListField(child=serializers.DictField())


def logo_asset(site):
    reference = site.configuration["identity"]["logo_ref"]
    try:
        identifier = UUID(reference) if reference else None
    except (ValueError, TypeError):
        return None
    if not identifier or not module_is_available(site.pk, "MEDIA"):
        return None
    return MediaAsset.objects.filter(pk=identifier, site_id=site.pk, status="READY", deleted_at__isnull=True,
                                     detected_mime__in=("image/png", "image/jpeg", "image/webp")).exclude(
        processing__state__in=("QUEUED", "PROCESSING", "RETRY", "FAILED")).first()


def widget_data(site, parameters):
    source = parameters["source"]
    limit = parameters["limit"]
    if source == "menu":
        from ..selectors.menu_delivery import compose_location
        if not module_is_available(site.pk,"MENUS"):
            raise NotFound()
        return {"site":site.pk,"source":source,"results":compose_location(site.pk,parameters["menu_code"])}
    if source == "identity":
        asset = logo_asset(site)
        return {"site": site.pk, "source": source, "results": [{
            "name": site.configuration["identity"]["display_name"] or site.name,
            "logo_asset_id": str(asset.pk) if asset else None,
            "logo_url": "/api/v1/site-context/identity/logo/" if asset else None,
        }]}
    if source in {"programs", "courses"}:
        from apps.sites.api.public_course_catalog import (
            _public_program_queryset, _public_course_directory_data,
        )
        from apps.sites.course_catalog import public_catalog_settings_payload

        settings_payload = public_catalog_settings_payload(site)
        if settings_payload is None:
            raise NotFound()
        organization_id = parameters.get("organization")
        degree_level = parameters.get("degree_level")
        program_filter = parameters.get("program")
        if source == "programs":
            rows, _ = _public_program_queryset(site, settings_payload)
            if organization_id:
                rows = rows.filter(organization_unit_id=organization_id)
            if degree_level:
                rows = rows.filter(academic_level=degree_level)
            ordering = ("-title", "stable_id") if parameters.get("sort") == "TITLE_DESC" else ("title", "stable_id")
            results = [{
                "id": str(row.stable_id), "code": row.code, "title": row.title,
                "summary": row.summary or "", "academic_level": row.academic_level,
                "organization": row.organization_unit.name,
                "href": row.canonical_url or f"/academics/programs/{row.stable_id}",
            } for row in rows.order_by(*ordering)[:min(limit, 20)]]
        else:
            courses, program_rows, associations, _owned_ids, _ = _public_course_directory_data(site, settings_payload)
            if organization_id:
                courses = [row for row in courses if row.organization_unit_id == organization_id]
            if program_filter:
                try:
                    from uuid import UUID
                    program_uuid = UUID(program_filter)
                except (ValueError, TypeError):
                    raise serializers.ValidationError({"program": ["Choose a published Program identifier."]})
                program_ids = {row.pk for row in program_rows.values() if row.stable_id == program_uuid}
                courses = [row for row in courses if any(a.program_id in program_ids for a in associations.get(row.pk, []))]
            if degree_level:
                matching_program_ids = {row.pk for row in program_rows.values() if row.academic_level == degree_level}
                courses = [row for row in courses if any(a.program_id in matching_program_ids for a in associations.get(row.pk, []))]
            reverse_sort = parameters.get("sort") == "TITLE_DESC"
            results = [{
                "id": str(row.stable_id), "code": row.code, "title": row.title,
                "summary": row.description or "", "owner": row.organization_unit.name,
                "href": row.canonical_url or f"/academics/courses/{row.slug}",
                "programs": [{"title": a.program.title, "href": a.program.canonical_url or f"/academics/programs/{a.program.stable_id}"}
                             for a in associations.get(row.pk, [])],
            } for row in sorted(courses, key=lambda item: (item.title.casefold(), str(item.stable_id)), reverse=reverse_sort)[:min(limit, 20)]]
        return {"site": site.pk, "source": source, "results": results}
    locale = _locale(site, parameters.get("locale"))
    if source == "breadcrumbs":
        if not module_is_available(site.pk,"PAGES") or not parameters.get("page_id"):
            raise NotFound()
        current=parameters["page_id"];seen=set();crumbs=[]
        while current and current not in seen and len(crumbs)<16:
            seen.add(current)
            page=public_pages(site.pk,locale).filter(pk=current).first()
            if page is None:break
            snapshot=PublishedContentSnapshot.objects.filter(content_id=page.pk).order_by("-version").first()
            if snapshot is None:break
            payload=snapshot.payload
            crumbs.append({"site":site.pk,"title":payload["title"],"path":payload["path"]})
            current=payload.get("parent_id")
        return {"site":site.pk,"source":source,"results":list(reversed(crumbs))}
    if source == "documents":
        if not module_is_available(site.pk, "DOCUMENTS"):
            raise NotFound()
        from ..models import Document
        from apps.media.models import MediaAsset
        rows = Document.objects.filter(site_id=site.pk, status=ContentStatus.PUBLISHED,
            published_at__lte=timezone.now(), visibility=Visibility.PUBLIC, visible_to_public=True)
        category_ids = [value for value in parameters.get("document_categories", "").split(",") if value]
        if category_ids:
            rows = rows.filter(categories__site_id=site.pk, categories__kind=Category.Kind.DOCUMENTS,
                               categories__is_active=True, categories__pk__in=category_ids)
        sort = parameters.get("document_sort", "newest")
        ordering = {"newest": ("-published_at", "pk"), "oldest": ("published_at", "pk"), "title": ("title", "pk")}[sort]
        rows = rows.distinct().order_by(*ordering)[:min(limit, 50)]
        results = []
        for document in rows:
            asset_id = document.file_reference.rsplit("/", 1)[-1]
            asset = MediaAsset.objects.filter(pk=asset_id, site_id=site.pk, status=MediaAsset.Status.READY,
                deleted_at__isnull=True, processing__state="READY").first()
            if asset is None:
                continue
            results.append({"id": str(document.pk), "site": site.pk, "title": document.title,
                "description": document.description, "file_type": asset.detected_mime,
                "file_size": asset.byte_count, "download_url": f"/api/v1/site-context/documents/{document.pk}/file/",
                "require_login_to_download": document.require_login_to_download})
        return {"site": site.pk, "source": source, "results": results}
    if source == "pages":
        if not module_is_available(site.pk, "PAGES"):
            raise NotFound()
        if parameters.get("category") or parameters.get("tag"):
            raise serializers.ValidationError({"source": "Taxonomy filters apply to Posts."})
        data = _snapshot_data(list(public_pages(site.pk, locale)[:limit]))
        return {"site": site.pk, "source": source, "results": data}
    if source == "events":
        from apps.cms.api.events import serialize_event
        from apps.cms.event_domain import filter_public_events, public_events_for_site
        from apps.cms.event_models import EventLifecycle
        from apps.sites.events import EVENTS_MODULE_CODE, ensure_event_settings

        if not module_is_available(site.pk, EVENTS_MODULE_CODE):
            raise NotFound()
        if parameters.get("tag"):
            raise serializers.ValidationError({"tag": ["Event widgets do not support tag filters."]})
        rows = public_events_for_site(site)
        category = parameters.get("category")
        if category:
            from uuid import UUID
            try:
                rows = rows.filter(category_id=UUID(str(category)))
            except (TypeError, ValueError, AttributeError):
                rows = rows.filter(category__slug=category, category__site_id=site.pk)
        lifecycle = parameters.get("lifecycle") or "upcoming"
        settings = ensure_event_settings(site)
        try:
            rows = filter_public_events(
                rows,
                lifecycle=lifecycle,
                tz_name=settings.timezone,
            )
        except ValueError:
            rows = filter_public_events(rows, lifecycle="upcoming", tz_name=settings.timezone)
        if lifecycle in {"directory_upcoming", "upcoming", EventLifecycle.UPCOMING, "in_progress"}:
            rows = rows.order_by("starts_at", "id")
        else:
            rows = rows.order_by("-starts_at", "id")
        data = []
        for event in rows[: min(limit, 20)]:
            payload = serialize_event(event, public=True)
            data.append({
                "id": str(payload["id"]),
                "site": payload["site"],
                "title": payload["title"],
                "slug": payload["slug"],
                "summary": payload.get("summary") or "",
                "starts_at": payload.get("starts_at"),
                "ends_at": payload.get("ends_at"),
                "venue": payload.get("venue") or "",
                "category_name": payload.get("category_name"),
                "banner_url": payload.get("banner_url"),
                "lifecycle": payload.get("lifecycle"),
                "href": f"/events/{payload['slug']}",
            })
        return {"site": site.pk, "source": source, "results": data}
    if source in {"staff", "leadership"}:
        from django.core.exceptions import ValidationError as DjangoValidationError
        from apps.cms.staff_widget_public import leadership_widget_results, staff_widget_results

        if parameters.get("tag"):
            raise serializers.ValidationError({"tag": ["Staff widgets do not support tag filters."]})
        try:
            if source == "staff":
                return staff_widget_results(site, parameters)
            return leadership_widget_results(site, parameters)
        except DjangoValidationError as error:
            raise serializers.ValidationError(getattr(error, "message_dict", error.messages)) from error
    if source == "jobs":
        from django.core.exceptions import ValidationError as DjangoValidationError
        from apps.cms.job_widget_public import jobs_widget_results

        try:
            return jobs_widget_results(site, parameters)
        except DjangoValidationError as error:
            raise serializers.ValidationError(getattr(error, "message_dict", error.messages)) from error
    if not module_is_available(site.pk, "POSTS"):
        raise NotFound()
    from ..selectors.posts import published_posts
    if source == "taxonomy":
        eligible = published_posts(site.pk,locale).order_by().values("pk")
        model = Tag if parameters["taxonomy_code"] in ("tag", "tags") else Category
        terms = model.objects.filter(site_id=site.pk, locale=locale, is_active=True,
                                     posts__site_id=site.pk, posts__pk__in=eligible).distinct().order_by("name", "pk")
        data = list(terms.values("id", "code", "name", "slug")[:limit])
    else:
        posts = list(published_posts(site.pk,locale,category=parameters.get("category"),tag=parameters.get("tag"))[:min(limit,20)])
        data = _post_snapshot_data(posts, detail=False)
    return {"site": site.pk, "source": source, "results": data}


class PublicWidgetData(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(tags=["Public widgets"], parameters=[WidgetQuery], responses=WidgetPayload,
                   description="Resolve published widget data within the trusted Host Site. Taxonomy options include active terms used by published Posts. Responses contain public fields and canonical asset IDs.")
    def get(self, request):
        site = _resolved_site(request)
        query = WidgetQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        return Response(widget_data(site, query.validated_data), headers={"Cache-Control": "public, max-age=0, must-revalidate", "Vary": "Host"})


class PublicSiteLogo(ImageDeliveryMixin, APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    renderer_classes = [WebPImageRenderer]

    @extend_schema(tags=["Public widgets"], responses={(200, "image/webp"): {"type": "string", "format": "binary"}})
    def get(self, request):
        asset = logo_asset(_resolved_site(request))
        if asset is None:
            raise NotFound()
        return image_response(asset, "display")


class ContactInput(StrictFields, serializers.Serializer):
    request_id = serializers.UUIDField()
    name = serializers.CharField(max_length=200)
    email = serializers.EmailField(max_length=254)
    message = serializers.CharField(max_length=5000)


class ContactReceipt(serializers.Serializer):
    id = serializers.UUIDField()
    status = serializers.CharField()


@lru_cache(maxsize=2)
def nginx_addresses(time_window):
    """Refresh the trusted Compose proxy address each minute."""
    try:
        return set(socket.gethostbyname_ex("nginx")[2])
    except OSError:
        return set()


class ContactThrottle(SimpleRateThrottle):
    scope = "contact_submission"
    rate = "5/min"

    def get_cache_key(self, request, view):
        site = getattr(request, "site", None)
        peer = request.META.get("REMOTE_ADDR", "")
        address = request.META.get("HTTP_X_REAL_IP", peer) if peer in nginx_addresses(int(time.monotonic() // 60)) else peer
        try:
            address = str(ipaddress.ip_address(address))
        except ValueError:
            address = peer
        visitor = hashlib.sha256(address.encode()).hexdigest()
        return f"cms:contact:{site.pk if site else 'none'}:{visitor}"


class ContactBodyTooLarge(APIException):
    status_code = 413
    default_detail = "The contact message exceeds the request limit."


class PublicContact(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ContactThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host, Origin"
        return response

    @extend_schema(tags=["Public widgets"], request=ContactInput, responses={202: ContactReceipt}, parameters=[
        OpenApiParameter("page_id", UUID, OpenApiParameter.PATH),
        OpenApiParameter("form_code", str, OpenApiParameter.PATH)],
        description="Accept a bounded inquiry for a Contact Form in the current published Page snapshot. Same request_id and payload replay the receipt. Conflicting reuse returns 409. Site/IP limit is five requests per minute. Visitor data remains Site-owned.")
    def post(self, request, page_id, form_code):
        site = _resolved_site(request)
        if not module_is_available(site.pk, "PAGES"):
            raise NotFound()
        origin = request.headers.get("Origin")
        if origin and urlsplit(origin).netloc.lower() != request.get_host().lower():
            raise PermissionDenied("Submit the form from this Site.")
        if int(request.META.get("CONTENT_LENGTH") or 0) > 32768:
            raise ContactBodyTooLarge()
        payload = ContactInput(data=request.data)
        payload.is_valid(raise_exception=True)
        with hierarchy_write(), transaction.atomic():
            if not Site.objects.filter(pk=site.pk, status=Site.Status.ACTIVE).exists() or not module_is_available(site.pk, "PAGES"):
                raise NotFound()
            page = Page.objects.filter(pk=page_id, site_id=site.pk, status=ContentStatus.PUBLISHED,
                                       visibility__in=(Visibility.PUBLIC, Visibility.UNLISTED)).first()
            if page is None:
                raise NotFound()
            snapshot = PublishedContentSnapshot.objects.filter(content_id=page.pk).order_by("-version").first()
            layout = snapshot.payload.get("metadata", {}).get("visual_layout") if snapshot else None
            if not layout or not any(node.get("type") == "contact_form" and node["props"]["form_code"] == form_code
                                     for node, _path in iter_nodes(layout)):
                raise NotFound()
            values = {"page_id": page.pk, "form_code": form_code,
                      **{key: value for key, value in payload.validated_data.items() if key != "request_id"}}
            row, created = ContactSubmission.objects.get_or_create(site=site, request_id=payload.validated_data["request_id"], defaults=values)
            if not created and any(getattr(row, key) != value for key, value in values.items()):
                raise Conflict("This request ID was already used for another message.")
        return Response({"id": row.pk, "status": "ACCEPTED"}, status=202)
