"""Scoped image bytes; no object keys, signed URLs or public originals."""
import hashlib
import tempfile

from django.http import Http404, HttpResponse
from django.core.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView
from rest_framework.renderers import BaseRenderer, JSONRenderer
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, OpenApiParameter

from apps.sites.selectors.modules import module_available_on_request
from .models import MediaAsset, MediaDerivative
from .processing import VARIANTS, render_variant, derivative_reference, original_matches
from .storage import ObjectStorage


class WebPImageRenderer(BaseRenderer):
    media_type = "image/webp"
    format = "webp"
    def render(self, data, accepted_media_type=None, renderer_context=None):
        return data if isinstance(data, bytes) else b""


class ImageDeliveryMixin:
    # Permit strict Accept: image/webp without turning error envelopes into images.
    renderer_classes = [WebPImageRenderer, JSONRenderer]
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if isinstance(response, Response) and response.status_code >= 400:
            response.accepted_renderer = JSONRenderer()
            response.accepted_media_type = "application/json"
        return response


def image_response(asset, variant, *, storage=None, eligible=None):
    from .uploads import inspect_upload, UploadTooLarge
    if asset.status != "READY" or asset.site.status == "ARCHIVED" or not asset.detected_mime.startswith("image/") or variant not in VARIANTS:
        raise Http404("Image unavailable.")
    job = getattr(asset, "processing", None)
    if job is not None and job.state != "READY":
        raise Http404("Image processing is not ready.")
    storage = storage or ObjectStorage()
    derivative = MediaDerivative.objects.filter(asset=asset, variant=variant).first()
    data = None
    fallback = False
    if derivative and derivative.storage_reference == derivative_reference(asset, variant):
        try:
            with storage.open(*derivative.storage_reference.split(":", 1)) as stream:
                from django.conf import settings
                candidate = stream.read(settings.MEDIA_DERIVATIVE_MAX_BYTES + 1)
            if len(candidate) == derivative.byte_count and hashlib.sha256(candidate).hexdigest() == derivative.checksum:
                data = candidate
        except Exception:
            # Provider outages never expose their exception text or object key.
            pass
    if data is None:
        fallback = True
        try:
            with storage.open(*asset.storage_reference.split(":", 1)) as incoming, tempfile.TemporaryFile() as spool:
                technical = inspect_upload(incoming, spool)
                if not original_matches(asset, technical):
                    raise Http404("Original verification failed.")
                data, _ = render_variant(spool, variant)
        except (ValidationError, UploadTooLarge, KeyError, Http404) as error:
            raise Http404("Image unavailable.") from error
        except Exception as error:
            from .uploads import StorageUnavailable
            raise StorageUnavailable() from error
    # Recheck lifecycle after I/O. Never reuse another Site's fallback/cache.
    if not MediaAsset.objects.filter(pk=asset.pk, site_id=asset.site_id, status="READY", deleted_at__isnull=True).exclude(site__status="ARCHIVED").exists():
        raise Http404("Image unavailable.")
    if eligible is not None and not eligible():
        raise Http404("Image unavailable.")
    response = HttpResponse(data, content_type="image/webp")
    response["Cache-Control"] = "private, no-store"
    response["Vary"] = "Host, Authorization, Cookie"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Disposition"] = 'inline; filename="image.webp"'
    response["X-Media-Fallback"] = "original-regenerated" if fallback else "stored-derivative"
    return response


def is_published(asset):
    from django.db.models import OuterRef, Subquery
    from apps.cms.models import PublishedContentSnapshot
    from apps.sites.selectors.modules import module_is_available
    from .models import MediaUsage
    if module_is_available(asset.site_id, "PAGES") and MediaUsage.objects.filter(
        asset=asset, site_id=asset.site_id, scope="PUBLIC", page__status="PUBLISHED",
        page__visibility__in=["PUBLIC", "UNLISTED"],
    ).exists():
        return True
    if module_is_available(asset.site_id, "POSTS"):
        from django.db.models import Q
        from django.db.models.fields.json import KT
        latest = PublishedContentSnapshot.objects.filter(content_id=OuterRef("content_id")).order_by("-version").values("pk")[:1]
        live = PublishedContentSnapshot.objects.filter(
            pk=Subquery(latest), content__site_id=asset.site_id,
            content__status="PUBLISHED", content__post__isnull=False,
        )
        if live.filter(approved_revision__media_references__asset=asset).exists():
            return True
        # In-place edits of a published post write a snapshot without an
        # approval revision. The snapshot payload is exactly what is public,
        # so an image it shows (featured or inline) is published media.
        asset_id = str(asset.pk)
        if live.annotate(featured=KT("payload__featured_media"), body=KT("payload__content")).filter(
            Q(featured__in=[f"sites/{asset.site_id}/assets/{asset_id}", f"sites/{asset.site_id}/assets/{asset.pk.hex}"])
            | Q(body__contains=f'data-asset-id="{asset_id}"')
        ).exists():
            return True
    if asset.who_portraits.filter(site_id=asset.site_id, status="PUBLISHED", published_at__isnull=False).exists():
        from apps.sites.selectors.modules import module_is_available
        if module_is_available(asset.site_id, "WHO_IS_WHO"):
            return True
    return is_event_public_media(asset) or is_staff_public_media(asset) or is_menu_public_media(asset)


def is_menu_public_media(asset):
    """True when the asset is attached to an item in a published Site menu."""
    from apps.cms.menu_models import Menu, MenuItem
    from apps.sites.selectors.modules import module_is_available

    if not module_is_available(asset.site_id, "MENUS"):
        return False
    if MenuItem.objects.filter(
        site_id=asset.site_id,
        image_id=asset.pk,
        is_active=True,
        menu__site_id=asset.site_id,
        menu__is_active=True,
    ).exists():
        # Prefer the live published snapshot so draft-only placements stay private.
        for menu in Menu.objects.filter(site_id=asset.site_id, is_active=True).only("published_items"):
            rows = menu.published_items
            if rows is None:
                continue
            for row in rows:
                if str(row.get("image_id") or "") == str(asset.pk):
                    return True
        # Legacy menus without a snapshot publish live items until first activate.
        return Menu.objects.filter(
            site_id=asset.site_id,
            is_active=True,
            published_items__isnull=True,
            items__image_id=asset.pk,
            items__is_active=True,
        ).exists()
    return False


def is_staff_public_media(asset):
    """True when the asset is the public photo of a published Staff profile."""
    from apps.cms.staff_profile_domain import contact_is_public
    from apps.cms.staff_profile_models import StaffProfile, StaffProfileStatus
    from apps.sites.selectors.modules import module_is_available
    from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE

    if not module_is_available(asset.site_id, STAFF_DIRECTORY_MODULE_CODE):
        return False
    rows = StaffProfile.objects.filter(
        home_site_id=asset.site_id,
        photo_asset_id=asset.pk,
        status=StaffProfileStatus.PUBLISHED,
    )
    return any(contact_is_public(row, "photo") for row in rows)


def is_staff_public_media_for_viewer(asset, *, viewer_site):
    """Allow Host Sites to display approved canonical photos without edit access.

    The owning Site retains Media Library stewardship. Viewer Sites only receive
    binary delivery when the profile is published, photo visibility is public,
    and the profile is in the viewer Site's directory scope (including Main aggregation).
    """
    from apps.cms.staff_profile_domain import contact_is_public, profiles_visible_for_site
    from apps.cms.staff_profile_models import StaffProfileStatus
    from apps.sites.selectors.modules import module_is_available
    from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE

    if viewer_site is None or not module_is_available(viewer_site.pk, STAFF_DIRECTORY_MODULE_CODE):
        return False
    profile = profiles_visible_for_site(viewer_site).filter(
        photo_asset_id=asset.pk,
        status=StaffProfileStatus.PUBLISHED,
    ).first()
    return profile is not None and contact_is_public(profile, "photo")


def is_event_public_media(asset):
    """True when the asset is used on a publicly listed Event surface."""
    from apps.cms.event_gallery_models import EventGalleryImage
    from apps.cms.event_models import Event, EventStatus
    from apps.cms.event_person_models import EventPerson
    from apps.cms.event_session_models import SessionVisibility
    from apps.sites.selectors.modules import module_is_available

    if not module_is_available(asset.site_id, "EVENTS"):
        return False
    public_statuses = [EventStatus.PUBLISHED, EventStatus.CANCELLED]
    if Event.objects.filter(
        site_id=asset.site_id, banner_asset_id=asset.pk, status__in=public_statuses,
    ).exists():
        return True
    if EventPerson.objects.filter(
        event__site_id=asset.site_id,
        event__status__in=public_statuses,
        profile_photo_id=asset.pk,
        removed_at__isnull=True,
        visibility=SessionVisibility.PUBLIC,
    ).exists():
        return True
    return EventGalleryImage.objects.filter(
        site_id=asset.site_id,
        media_asset_id=asset.pk,
        removed_at__isnull=True,
        is_published=True,
        published_at__isnull=False,
        event__status__in=public_statuses,
    ).exists()


class PublicMediaImage(ImageDeliveryMixin, APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host, Authorization, Cookie"
        return response

    @extend_schema(tags=["Media"], parameters=[OpenApiParameter("variant", str, enum=list(VARIANTS))], responses={(200, "image/webp"): {"type": "string", "format": "binary"}}, description="Host-resolved Site delivery for READY published images. Same-Site MEDIA references and approved Staff profile photos (including eligible cross-Site display) are allowed. No public original or storage keys. No-store, Vary Host.")
    def get(self, request, asset_id):
        site = getattr(request, "site", None)
        if site is None:
            raise Http404("Image unavailable.")
        asset = MediaAsset.objects.select_related("site", "processing").filter(
            pk=asset_id, status="READY", deleted_at__isnull=True,
        ).first()
        if asset is None:
            raise Http404("Image unavailable.")

        def eligible():
            if asset.site_id == site.pk:
                if module_available_on_request(request, "MEDIA") and is_published(asset):
                    return True
                return is_staff_public_media(asset) or is_menu_public_media(asset)
            return is_staff_public_media_for_viewer(asset, viewer_site=site)

        if not eligible():
            raise Http404("Image unavailable.")
        return image_response(
            asset,
            request.query_params.get("variant", "display"),
            eligible=eligible,
        )
