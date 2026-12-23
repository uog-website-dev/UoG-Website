"""Authenticated Staff profile CRUD and lifecycle APIs."""
from __future__ import annotations

from django.db.models import Prefetch, Q
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.staff_profile_access import admin_staff_profile, load_site
from apps.cms.staff_affiliation_domain import (
    affiliations_for_profile,
    public_affiliations_for_profile,
    serialize_staff_affiliation,
)
from apps.cms.staff_credential_domain import (
    experiences_for_profile,
    qualifications_for_profile,
    serialize_experience,
    serialize_public_experience,
    serialize_public_qualification,
    serialize_qualification,
)
from apps.cms.staff_research_domain import (
    associations_for_profile,
    keywords_for_profile,
    serialize_association,
    serialize_keyword_link,
    serialize_public_publication,
)
from apps.cms.staff_profile_domain import (
    StaffProfileConflict,
    SOCIAL_PLATFORM_HOSTS,
    StaffProfilePreconditionRequired,
    archive_staff_profile,
    can_edit_canonical_fields,
    contact_is_public,
    create_staff_profile,
    find_duplicate_warnings,
    normalize_contact_visibility,
    profiles_visible_for_site,
    publish_staff_profile,
    require_staff_directory_admin,
    staff_about_sections,
    staff_profile_etag,
    unpublish_staff_profile,
    update_staff_profile,
)
from apps.cms.staff_affiliation_models import StaffAffiliation
from apps.cms.staff_profile_models import (
    DEFAULT_CONTACT_VISIBILITY,
    StaffProfile,
    StaffProfileCategory,
    StaffProfileStatus,
)
from apps.sites.api.access import PreconditionFailed, PreconditionRequired, translate_domain_errors


class StrictFields:
    def to_internal_value(self, data):
        if isinstance(data, dict):
            writable = {name for name, field in self.fields.items() if not field.read_only}
            forbidden = set(data) - writable
            if forbidden:
                raise serializers.ValidationError({
                    key: ["Unknown, read-only, or immutable field."] for key in sorted(forbidden)
                })
        return super().to_internal_value(data)


class StaffContactVisibilitySerializer(serializers.Serializer):
    photo = serializers.BooleanField(required=False)
    institutional_email = serializers.BooleanField(required=False)
    office_phone = serializers.BooleanField(required=False)
    office_location = serializers.BooleanField(required=False)
    professional_website = serializers.BooleanField(required=False)
    approved_external_links = serializers.BooleanField(required=False)
    social_links = serializers.BooleanField(required=False)


class StaffSocialLinkSerializer(serializers.Serializer):
    platform = serializers.ChoiceField(choices=sorted(SOCIAL_PLATFORM_HOSTS))
    url = serializers.CharField(max_length=2048)


class StaffExternalLinkSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=120)
    url = serializers.CharField(max_length=2048)


class StaffProfileSerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    home_site = serializers.IntegerField(read_only=True)
    home_site_code = serializers.CharField(read_only=True, allow_null=True, required=False)
    steward_organization = serializers.IntegerField(required=False)
    steward_organization_name = serializers.CharField(read_only=True, allow_null=True, required=False)
    institutional_identifier = serializers.CharField(required=False, allow_blank=True, max_length=64)
    full_name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    display_name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=255)
    category = serializers.ChoiceField(choices=StaffProfileCategory.choices, required=False)
    professional_title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    photo_asset = serializers.UUIDField(required=False, allow_null=True)
    photo_alt_text = serializers.CharField(required=False, allow_blank=True, max_length=255)
    photo_url = serializers.CharField(read_only=True, allow_null=True, required=False)
    institutional_email = serializers.EmailField(required=False, allow_blank=True)
    office_phone = serializers.CharField(required=False, allow_blank=True, max_length=64)
    office_location = serializers.CharField(required=False, allow_blank=True, max_length=255)
    professional_website = serializers.CharField(required=False, allow_blank=True, max_length=2048)
    approved_external_links = StaffExternalLinkSerializer(many=True, required=False)
    social_links = StaffSocialLinkSerializer(many=True, required=False)
    contact_visibility = StaffContactVisibilitySerializer(required=False)
    biography = serializers.CharField(required=False, allow_blank=True)
    teaching_interests = serializers.CharField(required=False, allow_blank=True)
    responsibilities = serializers.CharField(required=False, allow_blank=True)
    about_sections = serializers.ListField(child=serializers.DictField(), required=False)
    orcid = serializers.CharField(required=False, allow_blank=True, max_length=64)
    google_scholar_url = serializers.CharField(required=False, allow_blank=True, max_length=2048)
    research_url = serializers.CharField(required=False, allow_blank=True, max_length=2048)
    status = serializers.ChoiceField(choices=StaffProfileStatus.choices, read_only=True)
    can_edit_canonical = serializers.BooleanField(read_only=True)
    duplicate_warnings = serializers.ListField(child=serializers.DictField(), read_only=True, required=False)
    published_at = serializers.DateTimeField(read_only=True, allow_null=True)
    archived_at = serializers.DateTimeField(read_only=True, allow_null=True)
    version = serializers.IntegerField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)
    preview = serializers.BooleanField(read_only=True, required=False)


class PublicStaffAffiliationSerializer(serializers.Serializer):
    organization = serializers.IntegerField()
    organization_name = serializers.CharField(allow_null=True, required=False)
    organization_code = serializers.CharField(allow_null=True, required=False)
    is_primary = serializers.BooleanField()
    position = serializers.CharField(required=False, allow_blank=True)
    rank = serializers.CharField(required=False, allow_blank=True)
    affiliation_type = serializers.CharField()
    sort_order = serializers.IntegerField()


class PublicStaffProfileSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    slug = serializers.SlugField()
    display_name = serializers.CharField()
    full_name = serializers.CharField()
    category = serializers.CharField()
    professional_title = serializers.CharField()
    photo_url = serializers.CharField(allow_null=True, required=False)
    photo_alt_text = serializers.CharField(required=False)
    institutional_email = serializers.EmailField(required=False)
    office_phone = serializers.CharField(required=False)
    office_location = serializers.CharField(required=False)
    professional_website = serializers.CharField(required=False)
    approved_external_links = StaffExternalLinkSerializer(many=True, required=False)
    social_links = StaffSocialLinkSerializer(many=True, required=False)
    affiliations = PublicStaffAffiliationSerializer(many=True, required=False)
    biography = serializers.CharField(required=False)
    teaching_interests = serializers.CharField(required=False)
    responsibilities = serializers.CharField(required=False)
    about_sections = serializers.ListField(child=serializers.DictField(), required=False)
    qualifications = serializers.ListField(child=serializers.DictField(), required=False)
    experiences = serializers.ListField(child=serializers.DictField(), required=False)
    research_keywords = serializers.ListField(child=serializers.CharField(), required=False)
    publications = serializers.ListField(child=serializers.DictField(), required=False)
    orcid = serializers.CharField(required=False)
    google_scholar_url = serializers.CharField(required=False)
    research_url = serializers.CharField(required=False)
    home_site = serializers.IntegerField()
    home_site_code = serializers.CharField(allow_null=True, required=False)


class StaffProfileListResponse(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = StaffProfileSerializer(many=True)


class StaffProfilePagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def _photo_url(profile: StaffProfile, *, public: bool = False) -> str | None:
    if not profile.photo_asset_id:
        return None
    if public:
        return f"/api/v1/site-context/media/{profile.photo_asset_id}/?variant=display"
    return f"/api/v1/sites/{profile.home_site_id}/assets/{profile.photo_asset_id}/image/?variant=display"


def serialize_staff_profile(
    profile: StaffProfile,
    *,
    site=None,
    include_warnings: bool = False,
    preview: bool = False,
    summary: bool = False,
) -> dict:
    """Admin payload. ``summary`` (used by the list) omits the nested research and
    credential lists so listing a page of profiles does not run per-row queries."""
    payload = {
        "id": profile.pk,
        "home_site": profile.home_site_id,
        "home_site_code": getattr(profile.home_site, "code", None),
        "steward_organization": profile.steward_organization_id,
        "steward_organization_name": getattr(profile.steward_organization, "name", None),
        "institutional_identifier": profile.institutional_identifier,
        "full_name": profile.full_name,
        "display_name": profile.display_name,
        "slug": profile.slug,
        "category": profile.category,
        "professional_title": profile.professional_title,
        "photo_asset": profile.photo_asset_id,
        "photo_alt_text": profile.photo_alt_text,
        "photo_url": _photo_url(profile, public=False),
        "institutional_email": profile.institutional_email,
        "office_phone": profile.office_phone,
        "office_location": profile.office_location,
        "professional_website": profile.professional_website,
        "approved_external_links": list(profile.approved_external_links or []),
        "social_links": list(profile.social_links or []),
        "contact_visibility": normalize_contact_visibility(profile.contact_visibility),
        "biography": profile.biography,
        "teaching_interests": profile.teaching_interests,
        "responsibilities": profile.responsibilities,
        "about_sections": staff_about_sections(profile),
        "orcid": profile.orcid,
        "google_scholar_url": profile.google_scholar_url,
        "research_url": profile.research_url,
        "status": profile.status,
        "can_edit_canonical": can_edit_canonical_fields(site, profile) if site is not None else False,
        "published_at": profile.published_at,
        "archived_at": profile.archived_at,
        "version": profile.version,
        "created_at": profile.created_at,
        "updated_at": profile.updated_at,
    }
    affiliation_rows = getattr(profile, "_prefetched_affiliations", None)
    if affiliation_rows is None:
        affiliation_rows = affiliations_for_profile(profile)
    payload["affiliations"] = [serialize_staff_affiliation(row) for row in affiliation_rows]
    if summary:
        return payload
    payload["qualifications"] = [
        serialize_qualification(row) for row in qualifications_for_profile(profile)
    ]
    payload["experiences"] = [
        serialize_experience(row) for row in experiences_for_profile(profile)
    ]
    payload["research_keywords"] = [
        serialize_keyword_link(row) for row in keywords_for_profile(profile)
    ]
    payload["publications"] = [
        serialize_association(row) for row in associations_for_profile(profile)
    ]
    if include_warnings:
        payload["duplicate_warnings"] = find_duplicate_warnings(profile)
    if preview:
        payload["preview"] = True
    return payload


def serialize_public_staff_profile(profile: StaffProfile, *, site=None) -> dict:
    """Public payload: omit non-public contact fields entirely (not null placeholders)."""
    affiliations = getattr(profile, "_prefetched_public_affiliations", None)
    if affiliations is None:
        affiliations = public_affiliations_for_profile(profile, site=site)
    payload = {
        "id": profile.pk,
        "slug": profile.slug,
        "display_name": profile.display_name or profile.full_name,
        "full_name": profile.full_name,
        "category": profile.category,
        "professional_title": profile.professional_title,
        "home_site": profile.home_site_id,
        "home_site_code": getattr(profile.home_site, "code", None),
        "affiliations": [
            {
                "organization": row.organization_id,
                "organization_name": getattr(row.organization, "name", None),
                "organization_code": getattr(row.organization, "code", None),
                "is_primary": row.is_primary,
                "position": row.position,
                "rank": row.rank,
                "affiliation_type": row.affiliation_type,
                "sort_order": row.sort_order,
            }
            for row in affiliations
        ],
    }
    if (profile.biography or "").strip():
        payload["biography"] = profile.biography
    if (profile.teaching_interests or "").strip():
        payload["teaching_interests"] = profile.teaching_interests
    if (profile.responsibilities or "").strip():
        payload["responsibilities"] = profile.responsibilities
    about_sections = [
        row for row in staff_about_sections(profile)
        if (row.get("body") or "").strip()
    ]
    if about_sections:
        payload["about_sections"] = about_sections
    qual_rows = getattr(profile, "_prefetched_public_qualifications", None)
    if qual_rows is None:
        qual_rows = qualifications_for_profile(profile)
    qualifications = [serialize_public_qualification(row) for row in qual_rows]
    if qualifications:
        payload["qualifications"] = qualifications
    exp_rows = getattr(profile, "_prefetched_public_experiences", None)
    if exp_rows is None:
        exp_rows = experiences_for_profile(profile)
    experiences = [serialize_public_experience(row) for row in exp_rows]
    if experiences:
        payload["experiences"] = experiences
    kw_rows = getattr(profile, "_prefetched_public_keywords", None)
    if kw_rows is None:
        kw_rows = keywords_for_profile(profile)
    keywords = [row.keyword.label for row in kw_rows]
    if keywords:
        payload["research_keywords"] = keywords
    pub_rows = getattr(profile, "_prefetched_public_publications", None)
    if pub_rows is None:
        pub_rows = associations_for_profile(profile)
    publications = []
    for index, link in enumerate(pub_rows):
        item = serialize_public_publication(link.publication)
        item["sort_order"] = link.sort_order if link.sort_order is not None else index
        publications.append(item)
    if publications:
        payload["publications"] = publications
    if profile.orcid:
        payload["orcid"] = profile.orcid
        payload["orcid_url"] = f"https://orcid.org/{profile.orcid}"
    if profile.google_scholar_url:
        payload["google_scholar_url"] = profile.google_scholar_url
    if profile.research_url:
        payload["research_url"] = profile.research_url
    if contact_is_public(profile, "photo") and profile.photo_asset_id:
        payload["photo_url"] = _photo_url(profile, public=True)
        payload["photo_alt_text"] = profile.photo_alt_text or profile.display_name or profile.full_name
    if contact_is_public(profile, "institutional_email") and profile.institutional_email:
        payload["institutional_email"] = profile.institutional_email
    if contact_is_public(profile, "office_phone") and profile.office_phone:
        payload["office_phone"] = profile.office_phone
    if contact_is_public(profile, "office_location") and profile.office_location:
        payload["office_location"] = profile.office_location
    if contact_is_public(profile, "professional_website") and profile.professional_website:
        payload["professional_website"] = profile.professional_website
    if contact_is_public(profile, "approved_external_links") and profile.approved_external_links:
        payload["approved_external_links"] = list(profile.approved_external_links)
    if contact_is_public(profile, "social_links") and profile.social_links:
        payload["social_links"] = list(profile.social_links)
    return payload


class SiteStaffProfiles(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(
        operation_id="v1_sites_staff_profiles_list",
        tags=["Staff Directory"],
        responses={200: StaffProfileListResponse},
        parameters=[
            OpenApiParameter("search", str),
            OpenApiParameter("status", str, enum=StaffProfileStatus.values),
            OpenApiParameter("category", str, enum=StaffProfileCategory.values),
            OpenApiParameter("page", int),
            OpenApiParameter("page_size", int),
        ],
        description=(
            "List Staff profiles visible to this Site. Requires Site Administrator "
            "(`sites.update`) and an enabled STAFF_DIRECTORY module. Canonical edits "
            "remain limited to the stewarding home Site. List rows include affiliations "
            "but omit qualifications, experiences, research keywords and publications; "
            "fetch the profile for those."
        ),
    )
    def get(self, request, site_pk):
        site = load_site(site_pk)
        require_staff_directory_admin(request.user, site)
        rows = profiles_visible_for_site(site)
        search = request.query_params.get("search", "").strip()
        status = request.query_params.get("status")
        category = request.query_params.get("category")
        if search:
            rows = rows.filter(
                Q(full_name__icontains=search)
                | Q(display_name__icontains=search)
                | Q(slug__icontains=search)
                | Q(professional_title__icontains=search)
                | Q(institutional_identifier__icontains=search)
            )
        if status:
            rows = rows.filter(status=status)
        if category:
            rows = rows.filter(category=category)
        rows = rows.order_by("full_name", "id").prefetch_related(
            Prefetch(
                "affiliations",
                queryset=StaffAffiliation.objects.select_related("organization").order_by(
                    "-is_primary", "sort_order", "id",
                ),
                to_attr="_prefetched_affiliations",
            )
        )
        paginator = StaffProfilePagination()
        page = paginator.paginate_queryset(rows, request, view=self)
        return paginator.get_paginated_response([
            serialize_staff_profile(row, site=site, summary=True) for row in page
        ])

    @extend_schema(
        operation_id="v1_sites_staff_profiles_create",
        tags=["Staff Directory"],
        request=StaffProfileSerializer,
        responses={201: StaffProfileSerializer},
        description=(
            "Create a draft Staff profile stewarded by this Site. Does not provision a "
            "Keycloak/CMS account. Potential name duplicates are returned as warnings."
        ),
    )
    def post(self, request, site_pk):
        site = load_site(site_pk)
        require_staff_directory_admin(request.user, site)
        serializer = StaffProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            profile = create_staff_profile(site, serializer.validated_data, actor=request.user)
        response = Response(
            serialize_staff_profile(profile, site=site, include_warnings=True),
            status=201,
        )
        response["ETag"] = staff_profile_etag(profile)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffProfileDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_profiles_retrieve", tags=["Staff Directory"], responses={200: StaffProfileSerializer})
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        response = Response(serialize_staff_profile(profile, site=site, include_warnings=True))
        response["ETag"] = staff_profile_etag(profile)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(
        operation_id="v1_sites_staff_profiles_partial_update",
        tags=["Staff Directory"],
        request=StaffProfileSerializer,
        responses={200: StaffProfileSerializer},
        description=(
            "Update canonical fields for a profile stewarded by this Site. Requires "
            "If-Match. Non-steward Sites receive 403."
        ),
    )
    def patch(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = StaffProfileSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            try:
                profile = update_staff_profile(
                    site,
                    profile,
                    serializer.validated_data,
                    actor=request.user,
                    expected=request.headers.get("If-Match"),
                )
            except StaffProfilePreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffProfileConflict as error:
                raise PreconditionFailed() from error
        response = Response(serialize_staff_profile(profile, site=site, include_warnings=True))
        response["ETag"] = staff_profile_etag(profile)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffProfileAction(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "head", "options"]

    @extend_schema(
        operation_id="v1_sites_staff_profiles_action",
        tags=["Staff Directory"],
        request=serializers.Serializer,
        responses={200: StaffProfileSerializer},
        parameters=[
            OpenApiParameter("action", str, OpenApiParameter.PATH, enum=["publish", "unpublish", "archive"]),
        ],
        description=(
            "Advance the canonical workflow state for a profile stewarded by this Site. "
            "`publish` requires If-Match, canonical stewardship, publishable fields, and at least one "
            "active public affiliation. `unpublish` returns a published profile to DRAFT without "
            "deleting history. `archive` soft-archives the canonical record."
        ),
    )
    def post(self, request, site_pk, profile_id, action):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        expected = request.headers.get("If-Match")
        with translate_domain_errors():
            try:
                if action == "publish":
                    profile = publish_staff_profile(site, profile, actor=request.user, expected=expected)
                elif action == "unpublish":
                    profile = unpublish_staff_profile(site, profile, actor=request.user, expected=expected)
                elif action == "archive":
                    profile = archive_staff_profile(site, profile, actor=request.user, expected=expected)
                else:
                    raise NotFound("Unknown Staff profile action.")
            except StaffProfilePreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffProfileConflict as error:
                raise PreconditionFailed() from error
        response = Response(serialize_staff_profile(profile, site=site, include_warnings=True))
        response["ETag"] = staff_profile_etag(profile)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffProfilePreview(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_profiles_preview", tags=["Staff Directory"], responses={200: StaffProfileSerializer})
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        response = Response(serialize_staff_profile(profile, site=site, include_warnings=True, preview=True))
        response["Cache-Control"] = "private, no-store"
        return response
