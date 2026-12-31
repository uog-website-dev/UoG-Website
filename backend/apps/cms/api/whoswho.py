"""Who's Who administration, applications, and public directory APIs."""
import hashlib
import mimetypes
import secrets
from pathlib import Path
from tempfile import SpooledTemporaryFile

from django.core.cache import cache
from django.core.exceptions import ValidationError as FileValidationError
from django.core.files import File
from django.core.files.uploadhandler import FileUploadHandler, StopUpload

from django.db import transaction
from django.db.models import Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied, Throttled, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.renderers import BaseRenderer, JSONRenderer
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site
from apps.authorization.services import permission_granted
from apps.cms.whoswho_models import WhoDocument, WhoDocumentType, WhoProfile, WhoProfileCategory, WhoProfileStatus
from apps.core.client_ip import client_key
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available

MODULE = "WHO_IS_WHO"


def _audit_profile(action, profile, *, before=None):
    record_event(
        action=action,
        entity_type="cms.whoswho_profile",
        entity_id=str(profile.pk),
        before=before,
        after={"site_id": profile.site_id, "status": profile.status, "slug": profile.slug},
        changed_fields=["status"],
    )
EDITABLE = {WhoProfileStatus.DRAFT, WhoProfileStatus.RETURNED, WhoProfileStatus.IN_REVIEW, WhoProfileStatus.APPROVED}
APPLICANT_EDITABLE = {WhoProfileStatus.DRAFT, WhoProfileStatus.RETURNED}
CONTENT_FIELDS = (
    "full_name", "first_name", "middle_name", "last_name", "professional_title", "gender", "nationality",
    "category", "affiliation", "organization", "college", "faculty", "department", "former_position",
    "current_position", "country", "city", "headline", "short_biography", "biography", "achievements",
    "contributions", "memberships", "personal_statement", "research_interests",
    "applicant_email", "applicant_phone", "alternate_phone",
)
STATUS_LABELS = dict(WhoProfileStatus.choices)
ALLOWED_UPLOADS = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}
MAX_UPLOAD_BYTES = 3 * 1024 * 1024
MAX_DOCUMENTS = 8


def _require_module(site):
    if not module_is_available(site.pk, MODULE):
        raise PermissionDenied("Who's Who is not enabled for this Site.")


WORKFLOW = {
    "review": "whoswho.review", "return": "whoswho.review",
    "approve": "whoswho.approve", "reject": "whoswho.approve",
    "publish": "whoswho.publish", "unpublish": "whoswho.publish",
}


def _require_admin(user, site, *alternatives):
    _require_module(site)
    organization = effective_scope_for_site(site.pk)
    for code in ("sites.update", *alternatives):
        if permission_granted(user, code, site_id=site.pk, organization_id=organization, audit=False):
            return code
    raise PermissionDenied("Your Site role does not allow this Who's Who action.")


def _readable(user, site):
    grant = _require_admin(user, site, "whoswho.review", "whoswho.approve", "whoswho.publish")
    rows = WhoProfile.objects.filter(site=site)
    if grant == "whoswho.publish":
        rows = rows.filter(status__in=[WhoProfileStatus.APPROVED, WhoProfileStatus.PUBLISHED])
    return rows, grant


def _portrait(profile, data, user):
    if "portrait" not in data or profile.portrait_id == data["portrait"]:
        return
    if data["portrait"] is not None:
        from apps.media.models import MediaAsset
        from apps.media.selectors import READY_IMAGE_TYPES

        if not module_is_available(profile.site_id, "MEDIA") or not permission_granted(
            user, "content.media.view", site_id=profile.site_id,
            organization_id=effective_scope_for_site(profile.site_id), audit=False,
        ):
            raise PermissionDenied("Site media access is required to select a portrait.")
        if not MediaAsset.objects.select_for_update().filter(
            pk=data["portrait"], site_id=profile.site_id, status="READY",
            deleted_at__isnull=True, detected_mime__in=READY_IMAGE_TYPES,
        ).exists():
            raise ValidationError({"portrait": ["Select a ready image from this Site."]})
    profile.portrait_id = data["portrait"]


def _public_site(request):
    site = getattr(request, "site", None)
    if site is None or not module_is_available(site.pk, MODULE):
        raise NotFound()
    return site


RESERVED_SLUGS = {"directory", "about", "search", "apply", "contact", "track"}


def _unique_slug(site, name, slug="", exclude=None):
    base = slugify(slug or name)[:160] or "profile"
    if base in RESERVED_SLUGS:
        base = f"{base}-profile"
    candidate = base
    index = 2
    rows = WhoProfile.objects.filter(site=site)
    if exclude is not None:
        rows = rows.exclude(pk=exclude)
    while rows.filter(slug=candidate).exists():
        candidate = f"{base}-{index}"
        index += 1
    return candidate


def _clean_rows(value, keys):
    if value in (None, ""):
        return []
    if not isinstance(value, list) or len(value) > 20:
        raise ValidationError({"non_field_errors": ["Provide at most 20 entries in each list."]})
    rows = []
    for item in value:
        if not isinstance(item, dict):
            raise ValidationError({"non_field_errors": ["Each background entry must be an object."]})
        row = {key: str(item.get(key, "")).strip()[:4000] for key in keys}
        if any(row.values()):
            rows.append(row)
    return rows


def _token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _document_payload(document):
    return {
        "id": str(document.pk),
        "document_type": document.document_type,
        "document_type_label": document.get_document_type_display(),
        "original_filename": document.original_filename,
        "content_type": document.content_type,
        "file_size": document.file_size,
        "uploaded_at": document.uploaded_at.isoformat(),
    }


def _owned_draft(site, reference, email, token):
    profile = WhoProfile.objects.select_for_update().filter(
        site=site,
        reference_number=reference,
        applicant_email=email.strip().lower(),
        access_token_hash=_token_hash(token),
    ).first()
    if profile is None:
        raise NotFound()
    return profile


def _next_reference(site):
    year = timezone.now().year
    prefix = f"UOG-WW-{year}-"
    # Lock a stable parent even when no application exists for this year.
    # Read the latest number in a separate statement after acquiring the lock.
    Site.objects.select_for_update(no_key=True).only("pk").get(pk=site.pk)
    last = (
        WhoProfile.objects.filter(site=site, reference_number__startswith=prefix)
        .order_by("-reference_number")
        .first()
    )
    sequence = 1
    if last and last.reference_number[len(prefix):].isdigit():
        sequence = int(last.reference_number[len(prefix):]) + 1
    return f"{prefix}{sequence:06d}"


def _require_ready(profile):
    if not profile.full_name.strip():
        raise ValidationError({"full_name": ["Enter a full name."]})
    if not profile.short_biography.strip() and not profile.biography.strip():
        raise ValidationError({"biography": ["Add a biography before review."]})


def serialize_profile(profile, *, public=False, publication_only=False):
    payload = {
        "id": str(profile.pk),
        "full_name": profile.full_name,
        "slug": profile.slug,
        "professional_title": profile.professional_title,
        "category": profile.category,
        "category_label": profile.get_category_display(),
        "affiliation": profile.affiliation,
        "headline": profile.headline,
        "short_biography": profile.short_biography,
        "biography": profile.biography,
        "achievements": profile.achievements,
        "contributions": profile.contributions,
        "memberships": profile.memberships,
        "research_interests": profile.research_interests,
        "education": profile.education or [],
        "career": profile.career or [],
        "publications": profile.publications or [],
        "awards": profile.awards or [],
        "portrait_url": f"/api/v1/site-context/media/{profile.portrait_id}/?variant=display" if profile.portrait_id else None,
        "featured": profile.featured,
        "href": f"/whoswho/{profile.slug}",
    }
    if not public:
        payload.update({
            "first_name": profile.first_name,
            "middle_name": profile.middle_name,
            "last_name": profile.last_name,
            "gender": profile.gender,
            "nationality": profile.nationality,
            "date_of_birth": profile.date_of_birth.isoformat() if profile.date_of_birth else None,
            "organization": profile.organization,
            "college": profile.college,
            "faculty": profile.faculty,
            "department": profile.department,
            "former_position": profile.former_position,
            "current_position": profile.current_position,
            "country": profile.country,
            "city": profile.city,
            "personal_statement": profile.personal_statement,
            "status": profile.status,
            "status_label": STATUS_LABELS.get(profile.status, profile.status),
            "portrait": str(profile.portrait_id) if profile.portrait_id else None,
            "featured_order": profile.featured_order,
            "applicant_email": profile.applicant_email,
            "applicant_phone": profile.applicant_phone,
            "alternate_phone": profile.alternate_phone,
            "reference_number": profile.reference_number,
            "consent_to_publish": profile.consent_to_publish,
            "review_notes": profile.review_notes,
            "reviewed": bool(profile.reviewed_at),
            "documents": [_document_payload(row) for row in profile.documents.all()],
            "submitted_at": profile.submitted_at.isoformat() if profile.submitted_at else None,
            "reviewed_at": profile.reviewed_at.isoformat() if profile.reviewed_at else None,
            "approved_at": profile.approved_at.isoformat() if profile.approved_at else None,
            "published_at": profile.published_at.isoformat() if profile.published_at else None,
            "updated_at": profile.updated_at.isoformat(),
        })
    if publication_only:
        for field in ("applicant_email", "applicant_phone", "alternate_phone", "reference_number",
                      "personal_statement", "gender", "nationality", "review_notes"):
            payload[field] = ""
        payload["date_of_birth"] = None
        payload["documents"] = []
    return payload


class PublicWhoProfileSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    full_name = serializers.CharField()
    slug = serializers.SlugField()
    professional_title = serializers.CharField()
    category = serializers.CharField()
    category_label = serializers.CharField()
    affiliation = serializers.CharField()
    headline = serializers.CharField()
    short_biography = serializers.CharField()
    biography = serializers.CharField()
    achievements = serializers.CharField()
    contributions = serializers.CharField()
    memberships = serializers.CharField()
    research_interests = serializers.CharField()
    education = serializers.ListField(child=serializers.DictField())
    career = serializers.ListField(child=serializers.DictField())
    publications = serializers.ListField(child=serializers.DictField())
    awards = serializers.ListField(child=serializers.DictField())
    portrait_url = serializers.CharField(allow_null=True)
    featured = serializers.BooleanField()
    href = serializers.CharField()


class WhoDocumentSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    document_type = serializers.CharField()
    document_type_label = serializers.CharField()
    original_filename = serializers.CharField()
    content_type = serializers.CharField()
    file_size = serializers.IntegerField()
    uploaded_at = serializers.DateTimeField()


class WhoProfileSerializer(PublicWhoProfileSerializer):
    first_name = serializers.CharField(allow_blank=True)
    middle_name = serializers.CharField(allow_blank=True)
    last_name = serializers.CharField(allow_blank=True)
    gender = serializers.CharField(allow_blank=True)
    nationality = serializers.CharField(allow_blank=True)
    date_of_birth = serializers.DateField(allow_null=True)
    organization = serializers.CharField(allow_blank=True)
    college = serializers.CharField(allow_blank=True)
    faculty = serializers.CharField(allow_blank=True)
    department = serializers.CharField(allow_blank=True)
    former_position = serializers.CharField(allow_blank=True)
    current_position = serializers.CharField(allow_blank=True)
    country = serializers.CharField(allow_blank=True)
    city = serializers.CharField(allow_blank=True)
    personal_statement = serializers.CharField(allow_blank=True)
    status = serializers.CharField()
    status_label = serializers.CharField()
    portrait = serializers.UUIDField(allow_null=True)
    featured_order = serializers.IntegerField()
    applicant_email = serializers.EmailField(allow_blank=True)
    applicant_phone = serializers.CharField(allow_blank=True)
    alternate_phone = serializers.CharField(allow_blank=True)
    reference_number = serializers.CharField(allow_blank=True)
    consent_to_publish = serializers.BooleanField()
    review_notes = serializers.CharField(allow_blank=True)
    reviewed = serializers.BooleanField()
    documents = WhoDocumentSerializer(many=True)
    submitted_at = serializers.DateTimeField(allow_null=True)
    reviewed_at = serializers.DateTimeField(allow_null=True)
    approved_at = serializers.DateTimeField(allow_null=True)
    published_at = serializers.DateTimeField(allow_null=True)
    updated_at = serializers.DateTimeField()


class WhoCategorySerializer(serializers.Serializer):
    value = serializers.CharField()
    label = serializers.CharField()


class PublicWhoHomeSerializer(serializers.Serializer):
    featured = PublicWhoProfileSerializer(many=True)
    recent = PublicWhoProfileSerializer(many=True)
    categories = WhoCategorySerializer(many=True)


class PublicWhoListSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    results = PublicWhoProfileSerializer(many=True)


class PublicWhoStatusSerializer(serializers.Serializer):
    reference_number = serializers.CharField()
    status = serializers.CharField()
    status_label = serializers.CharField(required=False)


class PublicWhoApplicationReceiptSerializer(PublicWhoStatusSerializer):
    access_token = serializers.CharField(required=False)


class WhoProfileInput(serializers.Serializer):
    full_name = serializers.CharField(max_length=180, required=False, allow_blank=True)
    first_name = serializers.CharField(max_length=80, required=False, allow_blank=True)
    middle_name = serializers.CharField(max_length=80, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=80, required=False, allow_blank=True)
    slug = serializers.SlugField(max_length=180, required=False, allow_blank=True)
    professional_title = serializers.CharField(max_length=180, required=False, allow_blank=True)
    gender = serializers.ChoiceField(choices=(("Male", "Male"), ("Female", "Female")), required=False, allow_blank=True)
    nationality = serializers.CharField(max_length=80, required=False, allow_blank=True)
    date_of_birth = serializers.DateField(required=False, allow_null=True)
    category = serializers.ChoiceField(choices=WhoProfileCategory.choices, required=False)
    affiliation = serializers.CharField(max_length=180, required=False, allow_blank=True)
    organization = serializers.CharField(max_length=180, required=False, allow_blank=True)
    college = serializers.CharField(max_length=180, required=False, allow_blank=True)
    faculty = serializers.CharField(max_length=180, required=False, allow_blank=True)
    department = serializers.CharField(max_length=180, required=False, allow_blank=True)
    former_position = serializers.CharField(max_length=180, required=False, allow_blank=True)
    current_position = serializers.CharField(max_length=180, required=False, allow_blank=True)
    country = serializers.CharField(max_length=80, required=False, allow_blank=True)
    city = serializers.CharField(max_length=80, required=False, allow_blank=True)
    headline = serializers.CharField(max_length=240, required=False, allow_blank=True)
    short_biography = serializers.CharField(required=False, allow_blank=True)
    biography = serializers.CharField(required=False, allow_blank=True)
    achievements = serializers.CharField(required=False, allow_blank=True)
    contributions = serializers.CharField(required=False, allow_blank=True)
    memberships = serializers.CharField(required=False, allow_blank=True)
    personal_statement = serializers.CharField(required=False, allow_blank=True)
    research_interests = serializers.CharField(required=False, allow_blank=True)
    education = serializers.ListField(child=serializers.DictField(), required=False)
    career = serializers.ListField(child=serializers.DictField(), required=False)
    publications = serializers.ListField(child=serializers.DictField(), required=False)
    awards = serializers.ListField(child=serializers.DictField(), required=False)
    applicant_email = serializers.EmailField(required=False, allow_blank=True)
    applicant_phone = serializers.CharField(max_length=40, required=False, allow_blank=True)
    consent_to_publish = serializers.BooleanField(required=False)
    alternate_phone = serializers.CharField(max_length=40, required=False, allow_blank=True)
    portrait = serializers.UUIDField(required=False, allow_null=True)
    featured = serializers.BooleanField(required=False)
    featured_order = serializers.IntegerField(required=False, min_value=0)


class WhoWorkflowInput(serializers.Serializer):
    notes = serializers.CharField(required=False, allow_blank=True, max_length=2000)


class PublicWhoApplicationInput(WhoProfileInput):
    portrait = None
    featured = None
    featured_order = None
    applicant_email = serializers.EmailField()
    short_biography = serializers.CharField(required=False, allow_blank=True)
    biography = serializers.CharField(required=False, allow_blank=True)
    consent_to_publish = serializers.BooleanField(required=False)
    website = serializers.CharField(required=False, allow_blank=True, max_length=200)
    reference_number = serializers.CharField(required=False, allow_blank=True, max_length=32)
    access_token = serializers.CharField(required=False, allow_blank=True, max_length=80)


class PublicWhoStatusInput(serializers.Serializer):
    reference_number = serializers.CharField(max_length=32)
    applicant_email = serializers.EmailField()


class PublicWhoDocumentInput(serializers.Serializer):
    reference_number = serializers.CharField(max_length=32)
    applicant_email = serializers.EmailField()
    access_token = serializers.CharField(max_length=80)
    document_type = serializers.ChoiceField(choices=WhoDocumentType.choices, required=False)
    file = serializers.FileField()


def _apply(profile, data):
    for field in CONTENT_FIELDS:
        if field in data:
            setattr(profile, field, data[field].strip() if isinstance(data[field], str) else data[field])
    if "date_of_birth" in data:
        profile.date_of_birth = data["date_of_birth"]
    if "education" in data:
        profile.education = _clean_rows(data["education"], ("qualification", "field_of_study", "institution", "country", "start_year", "end_year", "year", "description"))
    if "career" in data:
        profile.career = _clean_rows(data["career"], ("position", "organization", "department", "location", "start_date", "end_date", "years", "responsibilities"))
    if "publications" in data:
        profile.publications = _clean_rows(data["publications"], ("title", "publication_type", "authors", "publisher", "year", "doi", "url", "description"))
    if "awards" in data:
        profile.awards = _clean_rows(data["awards"], ("title", "organization", "year", "description"))
    if "consent_to_publish" in data:
        profile.consent_to_publish = bool(data["consent_to_publish"])
    if "featured" in data:
        profile.featured = data["featured"]
    if "featured_order" in data:
        profile.featured_order = data["featured_order"]
    composed = " ".join(part for part in (profile.first_name, profile.middle_name, profile.last_name) if part).strip()
    if not profile.full_name and composed:
        profile.full_name = composed[:180]
    if not profile.full_name:
        raise ValidationError({"full_name": ["Enter a full name."]})


def _clear_review(profile):
    profile.reviewed_at = None
    profile.reviewed_by = None
    profile.approved_at = None
    profile.approved_by = None


class _WhoVisitorThrottle(SimpleRateThrottle):
    """Per-Site, per-visitor bucket keyed on the real client IP.

    Browser calls arrive through nginx, so keying on REMOTE_ADDR would put
    every visitor of a Site into one bucket. ``client_key`` trusts X-Real-IP
    only from settings.TRUSTED_PROXY_HOSTS. The key has no time component:
    SimpleRateThrottle already keeps its own sliding window.
    """

    bucket = "whoswho"

    def get_cache_key(self, request, view):
        site = getattr(request, "site", None)
        return f"cms:{self.bucket}:{site.pk if site else 'none'}:{client_key(request)}"


class WhoApplicationThrottle(_WhoVisitorThrottle):
    # Draft saves and the final submit. A normal application saves its draft
    # once per wizard step.
    scope = "whoswho_application"
    bucket = "whoswho-apply"
    rate = "20/min"


class WhoDocumentThrottle(_WhoVisitorThrottle):
    # Uploads have their own budget: one application may attach up to 8
    # documents in a burst, and a retry must not exhaust the draft budget.
    scope = "whoswho_application_documents"
    bucket = "whoswho-documents"
    rate = "30/min"


class WhoStatusThrottle(_WhoVisitorThrottle):
    scope = "whoswho_application_status"
    bucket = "whoswho-status"
    rate = "10/min"


# Failed status lookups allowed per applicant email per hour. Application
# numbers are sequential, so without this a known email could be tried
# against every number (from many addresses) to learn whether, and with what
# outcome, that person applied.
STATUS_MISS_LIMIT = 10
STATUS_MISS_WINDOW = 60 * 60


def _status_miss_key(site, email: str) -> str:
    digest = hashlib.sha256(email.encode()).hexdigest()
    return f"cms:whoswho-status-miss:{site.pk}:{digest}"


class SiteWhoProfiles(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_whoswho_list", tags=["Who's Who"], responses={200: WhoProfileSerializer(many=True)}, description="List Who's Who profiles for one Site. Requires a Who's Who role or sites.update and an enabled WHO_IS_WHO module.")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        rows, grant = _readable(request.user, site)
        rows = rows.prefetch_related("documents")
        query = (request.query_params.get("q") or "").strip()
        status = (request.query_params.get("status") or "").strip()
        if query:
            rows = rows.filter(Q(full_name__icontains=query) | Q(professional_title__icontains=query) | Q(affiliation__icontains=query) | Q(reference_number__icontains=query))
        if status in WhoProfileStatus.values:
            rows = rows.filter(status=status)
        return Response([serialize_profile(row, publication_only=grant == "whoswho.publish") for row in rows[:200]])

    @extend_schema(operation_id="v1_sites_whoswho_create", tags=["Who's Who"], request=WhoProfileInput, responses={201: WhoProfileSerializer}, description="Create a draft Who's Who profile. Requires sites.update and an enabled WHO_IS_WHO module.")
    @transaction.atomic
    def post(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _require_admin(request.user, site)
        form = WhoProfileInput(data=request.data)
        form.is_valid(raise_exception=True)
        profile = WhoProfile(site=site, created_by=request.user, updated_by=request.user)
        _portrait(profile, form.validated_data, request.user)
        _apply(profile, form.validated_data)
        profile.slug = _unique_slug(site, profile.full_name, form.validated_data.get("slug", ""))
        profile.save()
        _audit_profile("WHOSWHO_PROFILE_CREATED", profile)
        return Response(serialize_profile(profile), status=201)


class SiteWhoProfileDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    def _profile(self, request, site_pk, profile_id):
        site = get_object_or_404(Site, pk=site_pk)
        if request.method in {"GET", "HEAD"}:
            rows, grant = _readable(request.user, site)
            request.publication_only = grant == "whoswho.publish"
        else:
            _require_admin(request.user, site)
            rows = WhoProfile.objects.select_for_update().filter(site=site)
        profile = rows.filter(pk=profile_id).prefetch_related("documents").first()
        if profile is None:
            raise NotFound()
        return profile

    @extend_schema(operation_id="v1_sites_whoswho_retrieve", tags=["Who's Who"], responses={200: WhoProfileSerializer}, description="Read one Who's Who profile. Requires a Who's Who role or sites.update and an enabled WHO_IS_WHO module.")
    def get(self, request, site_pk, profile_id):
        profile = self._profile(request, site_pk, profile_id)
        return Response(serialize_profile(profile, publication_only=request.publication_only))

    @extend_schema(operation_id="v1_sites_whoswho_update", tags=["Who's Who"], request=WhoProfileInput, responses={200: WhoProfileSerializer}, description="Update one Who's Who profile. Requires sites.update and an enabled WHO_IS_WHO module.")
    @transaction.atomic
    def patch(self, request, site_pk, profile_id):
        profile = self._profile(request, site_pk, profile_id)
        form = WhoProfileInput(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if profile.status == WhoProfileStatus.PUBLISHED:
            if set(data) - {"featured", "featured_order"}:
                raise ValidationError({"status": ["Unpublish this profile before changing the biography."]})
        elif profile.status not in EDITABLE:
            raise ValidationError({"status": ["This profile cannot be edited in its current state."]})
        elif profile.status == WhoProfileStatus.APPROVED and set(data) - {"featured", "featured_order"}:
            profile.status = WhoProfileStatus.IN_REVIEW
            _clear_review(profile)
        if profile.status == WhoProfileStatus.IN_REVIEW and set(data) - {"featured", "featured_order"}:
            _clear_review(profile)
        _portrait(profile, data, request.user)
        _apply(profile, data)
        if "slug" in data or "full_name" in data:
            profile.slug = _unique_slug(profile.site, profile.full_name, data.get("slug", profile.slug), exclude=profile.pk)
        profile.updated_by = request.user
        profile.save()
        _audit_profile("WHOSWHO_PROFILE_UPDATED", profile)
        return Response(serialize_profile(profile))

    @extend_schema(operation_id="v1_sites_whoswho_destroy", tags=["Who's Who"], responses={204: None}, description="Delete one Who's Who profile. Requires sites.update and an enabled WHO_IS_WHO module.")
    @transaction.atomic
    def delete(self, request, site_pk, profile_id):
        profile = self._profile(request, site_pk, profile_id)
        _audit_profile("WHOSWHO_PROFILE_DELETED", profile, before={"site_id": profile.site_id, "status": profile.status, "slug": profile.slug})
        profile.delete()
        return Response(status=204)


class SiteWhoProfileAction(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_whoswho_action", tags=["Who's Who"], request=WhoWorkflowInput, responses={200: WhoProfileSerializer}, description="Submit, review, approve, reject, return, publish, or unpublish one Who's Who profile. Publication requires review and approval first.")
    @transaction.atomic
    def post(self, request, site_pk, profile_id, action):
        site = get_object_or_404(Site, pk=site_pk)
        grant = _require_admin(request.user, site, WORKFLOW.get(action, "sites.update"))
        profile = WhoProfile.objects.select_for_update().filter(site=site, pk=profile_id).first()
        if profile is None:
            raise NotFound()
        form = WhoWorkflowInput(data=request.data or {})
        form.is_valid(raise_exception=True)
        notes = form.validated_data.get("notes", "").strip()
        now = timezone.now()
        if action == "submit":
            if profile.status not in {WhoProfileStatus.DRAFT, WhoProfileStatus.RETURNED}:
                raise ValidationError({"status": ["Only a draft or returned profile can be submitted for review."]})
            _require_ready(profile)
            with transaction.atomic():
                locked = WhoProfile.objects.select_for_update().get(pk=profile.pk, site=site)
                if locked.status not in {WhoProfileStatus.DRAFT, WhoProfileStatus.RETURNED}:
                    raise ValidationError({"status": ["Only a draft or returned profile can be submitted for review."]})
                locked.status = WhoProfileStatus.IN_REVIEW
                locked.submitted_at = now
                _clear_review(locked)
                if not locked.reference_number:
                    locked.reference_number = _next_reference(site)
                locked.updated_by = request.user
                locked.save()
                profile = locked
        elif action == "review":
            if profile.status != WhoProfileStatus.IN_REVIEW:
                raise ValidationError({"status": ["Review is available only while the profile is in review."]})
            _require_ready(profile)
            profile.reviewed_at = now
            profile.reviewed_by = request.user
            if notes:
                profile.review_notes = notes
        elif action == "approve":
            if profile.status != WhoProfileStatus.IN_REVIEW:
                raise ValidationError({"status": ["Approve a profile only after it is in review."]})
            if not profile.reviewed_at:
                raise ValidationError({"status": ["Review this profile before approving it."]})
            profile.status = WhoProfileStatus.APPROVED
            profile.approved_at = now
            profile.approved_by = request.user
            if notes:
                profile.review_notes = notes
        elif action == "return":
            if profile.status != WhoProfileStatus.IN_REVIEW:
                raise ValidationError({"status": ["Return a profile only while it is in review."]})
            if not notes:
                raise ValidationError({"notes": ["Explain what must be revised."]})
            profile.status = WhoProfileStatus.RETURNED
            profile.review_notes = notes
            _clear_review(profile)
        elif action == "reject":
            if profile.status != WhoProfileStatus.IN_REVIEW:
                raise ValidationError({"status": ["Reject a profile only while it is in review."]})
            profile.status = WhoProfileStatus.REJECTED
            if notes:
                profile.review_notes = notes
            _clear_review(profile)
            profile.featured = False
        elif action == "publish":
            if profile.status != WhoProfileStatus.APPROVED:
                raise ValidationError({"status": ["Publish only after review and approval."]})
            if not profile.consent_to_publish and profile.applicant_email:
                raise ValidationError({"consent_to_publish": ["Publication requires the applicant's consent."]})
            _require_ready(profile)
            profile.status = WhoProfileStatus.PUBLISHED
            profile.published_at = profile.published_at or now
        elif action == "unpublish":
            if profile.status != WhoProfileStatus.PUBLISHED:
                raise ValidationError({"status": ["Only a published profile can be unpublished."]})
            profile.status = WhoProfileStatus.APPROVED
            profile.featured = False
        else:
            raise NotFound()
        profile.updated_by = request.user
        profile.save()
        _audit_profile(f"WHOSWHO_PROFILE_{action.upper()}", profile)
        return Response(serialize_profile(profile, publication_only=grant == "whoswho.publish"))


def _published(site):
    return WhoProfile.objects.filter(site=site, status=WhoProfileStatus.PUBLISHED, published_at__isnull=False)


class PublicWhoHome(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(operation_id="v1_site_context_whoswho_home", tags=["Public Who's Who"], responses={200: PublicWhoHomeSerializer}, description="Published Who's Who homepage records for the Host Site.")
    def get(self, request):
        site = _public_site(request)
        published = _published(site)
        featured = published.filter(featured=True).order_by("featured_order", "full_name", "pk")[:8]
        recent = published.order_by("-published_at", "full_name", "pk")[:8]
        return Response({
            "featured": [serialize_profile(row, public=True) for row in featured],
            "recent": [serialize_profile(row, public=True) for row in recent],
            "categories": [{"value": value, "label": label} for value, label in WhoProfileCategory.choices],
        })


class PublicWhoProfiles(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(parameters=[
        OpenApiParameter("q", str), OpenApiParameter("category", str, enum=WhoProfileCategory.values),
        OpenApiParameter("page", int, default=1), OpenApiParameter("page_size", int, default=100, description="1 to 100"),
    ], operation_id="v1_site_context_whoswho_list", tags=["Public Who's Who"], responses={200: PublicWhoListSerializer}, description="Published Who's Who directory for the Host Site.")
    def get(self, request):
        site = _public_site(request)
        rows = _published(site)
        query = (request.query_params.get("q") or "").strip()
        try:
            page = int(request.query_params.get("page", 1))
            size = int(request.query_params.get("page_size", 100))
            if not 1 <= page <= 100000 or not 1 <= size <= 100:
                raise ValueError
        except ValueError:
            raise ValidationError({"page": ["Choose a positive page and a page size from 1 to 100."]})
        category = (request.query_params.get("category") or "").strip()
        if query:
            rows = rows.filter(
                Q(full_name__icontains=query)
                | Q(professional_title__icontains=query)
                | Q(affiliation__icontains=query)
                | Q(short_biography__icontains=query)
                | Q(biography__icontains=query)
                | Q(achievements__icontains=query)
                | Q(contributions__icontains=query)
            )
        if category in WhoProfileCategory.values:
            rows = rows.filter(category=category)
        return Response({
            "count": rows.count(),
            "results": [serialize_profile(row, public=True) for row in rows.order_by("full_name", "pk")[(page - 1) * size:page * size]],
        })


class PublicWhoProfileDetail(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(operation_id="v1_site_context_whoswho_retrieve", tags=["Public Who's Who"], responses={200: PublicWhoProfileSerializer}, description="One published Who's Who biography for the Host Site.")
    def get(self, request, slug):
        site = _public_site(request)
        profile = _published(site).filter(slug=slug).first()
        if profile is None:
            raise NotFound()
        return Response(serialize_profile(profile, public=True))


class PublicWhoApplications(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [WhoApplicationThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host, Origin"
        return response

    @extend_schema(
        operation_id="v1_site_context_whoswho_applications_create",
        tags=["Public Who's Who"],
        request=PublicWhoApplicationInput,
        responses={201: PublicWhoApplicationReceiptSerializer},
        description="Submit a Who's Who biography application. The record stays private until review, approval, and publication.",
    )
    def post(self, request):
        site = _public_site(request)
        form = PublicWhoApplicationInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if data.get("website"):
            return Response({"reference_number": "UOG-WW-0000-000000", "status": WhoProfileStatus.IN_REVIEW}, status=201)
        if not data.get("consent_to_publish"):
            raise ValidationError({"consent_to_publish": ["Consent to publish the approved biography is required."]})
        with transaction.atomic():
            profile = WhoProfile(
                site=site,
                applicant_email=data["applicant_email"].strip().lower(),
                consent_to_publish=True,
                status=WhoProfileStatus.IN_REVIEW,
                submitted_at=timezone.now(),
            )
            _apply(profile, data)
            _require_ready(profile)
            profile.reference_number = _next_reference(site)
            profile.slug = _unique_slug(site, profile.full_name)
            profile.save()
            _audit_profile("WHOSWHO_APPLICATION_SUBMITTED", profile)
        return Response({
            "reference_number": profile.reference_number,
            "status": profile.status,
            "status_label": STATUS_LABELS.get(profile.status, profile.status),
        }, status=201)


class _ApplicationUploadLimit(FileUploadHandler):
    """Bound the entire multipart file payload before Django buffers it."""
    received = 0
    exceeded = False

    def receive_data_chunk(self, raw_data, start):
        self.received += len(raw_data)
        if self.received > MAX_UPLOAD_BYTES:
            self.exceeded = True
            raise StopUpload()
        return raw_data

    def file_complete(self, file_size):
        return None


def _save_upload(profile, uploaded, document_type):
    from apps.media.uploads import UploadTooLarge, inspect_upload

    if profile.documents.count() >= MAX_DOCUMENTS:
        raise ValidationError({"file": ["This application already has the maximum number of documents."]})
    name = Path(uploaded.name or "document").name
    suffix = Path(name).suffix.lower()
    if suffix not in ALLOWED_UPLOADS:
        raise ValidationError({"file": ["Upload a PDF, DOCX, JPEG, or PNG file."]})
    if uploaded.size > MAX_UPLOAD_BYTES:
        raise ValidationError({"file": ["Each document must be 3 MB or smaller."]})
    with SpooledTemporaryFile(max_size=512 * 1024) as checked:
        try:
            info = inspect_upload(uploaded, checked, filename=name)
        except FileValidationError as exc:
            raise ValidationError({"file": exc.messages}) from exc
        except UploadTooLarge as exc:
            raise ValidationError({"file": [str(exc.detail)]}) from exc
        document = WhoDocument(
            site=profile.site, profile=profile,
            document_type=document_type or WhoDocumentType.OTHER,
            original_filename=name[:180], content_type=info["detected_mime"],
            file_size=info["byte_count"],
        )
        document.file.save(f"{document.pk}{suffix}", File(checked), save=False)
        document.save()
        return document


class PublicWhoApplicationDraft(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [WhoApplicationThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host, Origin"
        return response

    @extend_schema(operation_id="v1_site_context_whoswho_application_draft", tags=["Public Who's Who"], request=PublicWhoApplicationInput, responses={200: WhoProfileSerializer, 201: PublicWhoApplicationReceiptSerializer}, description="Create or update a Who's Who application draft and assign an application number before review.")
    def post(self, request):
        site = _public_site(request)
        form = PublicWhoApplicationInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if data.get("website"):
            return Response({"reference_number": "UOG-WW-0000-000000", "status": WhoProfileStatus.DRAFT, "access_token": "ignored"}, status=201)
        email = data["applicant_email"].strip().lower()
        reference = (data.get("reference_number") or "").strip()
        token = (data.get("access_token") or "").strip()
        if bool(reference) != bool(token):
            raise ValidationError({"reference_number": ["Provide both the application number and access token."]})
        with transaction.atomic():
            if reference and token:
                profile = _owned_draft(site, reference, email, token)
                if profile.status not in APPLICANT_EDITABLE:
                    raise ValidationError({"status": ["This application can no longer be edited."]})
            else:
                issued = secrets.token_urlsafe(24)
                profile = WhoProfile(
                    site=site,
                    applicant_email=email,
                    status=WhoProfileStatus.DRAFT,
                    access_token_hash=_token_hash(issued),
                    full_name=(data.get("full_name") or "Applicant")[:180],
                    slug=_unique_slug(site, data.get("full_name") or "applicant"),
                )
                profile.reference_number = _next_reference(site)
                token = issued
            _apply(profile, {**data, "applicant_email": email})
            if not profile.slug:
                profile.slug = _unique_slug(site, profile.full_name, exclude=profile.pk)
            else:
                profile.slug = _unique_slug(site, profile.full_name, profile.slug, exclude=profile.pk)
            profile.save()
            _audit_profile("WHOSWHO_APPLICATION_SAVED", profile)
        payload = serialize_profile(profile)
        payload["access_token"] = token
        return Response(payload, status=201 if not reference else 200)


class PublicWhoApplicationDocuments(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [WhoDocumentThrottle]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(operation_id="v1_site_context_whoswho_application_documents", tags=["Public Who's Who"], request=PublicWhoDocumentInput, responses={201: WhoDocumentSerializer}, description="Attach a supporting document to a draft Who's Who application before review.")
    @transaction.atomic
    def post(self, request):
        site = _public_site(request)
        limit = _ApplicationUploadLimit(request)
        request.upload_handlers.insert(0, limit)
        form = PublicWhoDocumentInput(data=request.data)
        if limit.exceeded:
            raise ValidationError({"file": ["Each document must be 3 MB or smaller."]})
        form.is_valid(raise_exception=True)
        data = form.validated_data
        profile = _owned_draft(site, data["reference_number"], data["applicant_email"], data["access_token"])
        if profile.status not in APPLICANT_EDITABLE:
            raise ValidationError({"status": ["Documents can be added only before the application is submitted."]})
        document = _save_upload(profile, data["file"], data.get("document_type"))
        return Response(_document_payload(document), status=201)


class PublicWhoApplicationSubmit(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [WhoApplicationThrottle]

    @extend_schema(operation_id="v1_site_context_whoswho_application_submit", tags=["Public Who's Who"], request=PublicWhoApplicationInput, responses={200: PublicWhoApplicationReceiptSerializer}, description="Submit a reviewed Who's Who application. The application number remains the tracking reference.")
    @transaction.atomic
    def post(self, request):
        site = _public_site(request)
        form = PublicWhoApplicationInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if not data.get("consent_to_publish"):
            raise ValidationError({"consent_to_publish": ["Consent to publish the approved biography is required."]})
        profile = _owned_draft(site, data.get("reference_number") or "", data["applicant_email"], data.get("access_token") or "")
        if profile.status not in APPLICANT_EDITABLE:
            raise ValidationError({"status": ["This application has already been submitted."]})
        _apply(profile, data)
        _require_ready(profile)
        profile.consent_to_publish = True
        profile.status = WhoProfileStatus.IN_REVIEW
        profile.submitted_at = timezone.now()
        profile.save()
        _audit_profile("WHOSWHO_APPLICATION_SUBMITTED", profile)
        return Response({
            "reference_number": profile.reference_number,
            "status": profile.status,
            "status_label": STATUS_LABELS.get(profile.status, profile.status),
        })


class PublicWhoApplicationStatus(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [WhoStatusThrottle]

    @extend_schema(operation_id="v1_site_context_whoswho_application_status", tags=["Public Who's Who"], request=PublicWhoStatusInput, responses={200: PublicWhoStatusSerializer}, description="Return the application number and workflow status only. No personal data or attachments.")
    def post(self, request):
        site = _public_site(request)
        form = PublicWhoStatusInput(data=request.data)
        form.is_valid(raise_exception=True)
        email = form.validated_data["applicant_email"].strip().lower()
        miss_key = _status_miss_key(site, email)
        if (cache.get(miss_key) or 0) >= STATUS_MISS_LIMIT:
            raise Throttled(detail="Too many unsuccessful lookups for this email address. Try again later.")
        profile = WhoProfile.objects.filter(
            site=site,
            reference_number=form.validated_data["reference_number"].strip(),
            applicant_email=email,
        ).only("reference_number", "status").first()
        if profile is None:
            if not cache.add(miss_key, 1, STATUS_MISS_WINDOW):
                try:
                    cache.incr(miss_key)
                except ValueError:
                    cache.set(miss_key, 1, STATUS_MISS_WINDOW)
            raise NotFound()
        return Response({
            "reference_number": profile.reference_number,
            "status": profile.status,
            "status_label": STATUS_LABELS.get(profile.status, profile.status),
        }, headers={"Cache-Control": "private, no-store"})


class WhoDocumentFileRenderer(BaseRenderer):
    media_type = "application/octet-stream"
    format = "bin"
    charset = None
    render_style = "binary"

    def render(self, data, accepted_media_type=None, renderer_context=None):
        return data


class SiteWhoDocumentFile(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    renderer_classes = [WhoDocumentFileRenderer, JSONRenderer]

    @extend_schema(operation_id="v1_sites_whoswho_document_file", tags=["Who's Who"], responses={200: None}, description="Download one private Who's Who application document. Requires sites.update.")
    def get(self, request, site_pk, profile_id, document_id):
        site = get_object_or_404(Site, pk=site_pk)
        _require_admin(request.user, site, "whoswho.review", "whoswho.approve")
        document = WhoDocument.objects.filter(site=site, profile_id=profile_id, pk=document_id).first()
        if document is None or not document.file:
            raise NotFound()
        response = FileResponse(document.file.open("rb"), as_attachment=True, filename=document.original_filename)
        response["Content-Type"] = document.content_type or mimetypes.guess_type(document.original_filename)[0] or "application/octet-stream"
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if isinstance(response, Response) and response.status_code >= 400:
            response.accepted_renderer = JSONRenderer()
            response.accepted_media_type = "application/json"
        return response
