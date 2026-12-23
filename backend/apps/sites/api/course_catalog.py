from rest_framework import serializers
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field, inline_serializer
from decimal import Decimal
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction, IntegrityError
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.http import HttpResponseRedirect
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import NotFound

from .serializers import StrictFields
from ..models.course_catalog_settings import (
    CourseCatalogAcademicLevel,
    CourseCatalogDirectory,
    CourseCatalogVisibility,
)
from ..course_catalog import (
    catalog_settings_values,
    get_catalog_settings_payload,
    resolve_catalog_scope,
)
from ..course_catalog_resources import serialize_public_resources
from ..selectors.modules import available_module_codes
from ..models.course_catalog import (
    CourseCatalogCourse,
    CourseCatalogProgram,
    CourseCatalogProgramRedirect,
    CourseCatalogCurriculumAssignment,
    CourseCatalogCourseRelationship,
    CourseCatalogCurriculumVersion,
    CourseCatalogCurriculumYear,
    CourseCatalogCurriculumTerm,
    CourseCatalogElectiveGroup,
    CatalogRecordStatus,
)
from .access import Conflict, PreconditionFailed, PreconditionRequired, require_if_match
from ..models.course_catalog_settings import CourseCatalogAcademicLevel
from ..models.site import Site
from apps.authorization.access import effective_scope_for_site, authorized_organization_ids
from apps.organizations.models import OrganizationUnit
from apps.authorization.services import record_decision
from apps.authorization.services import permission_granted
from apps.audit.writer import record_event
from apps.sites.course_catalog import (
    public_catalog_settings_payload,
    require_course_catalog_module,
    resolve_catalog_scope,
)


def _paginated(item_serializer, name, *, warnings=False):
    """OpenAPI envelope for the page-number lists returned by these views."""
    fields = {
        "count": serializers.IntegerField(),
        "next": serializers.IntegerField(allow_null=True),
        "previous": serializers.IntegerField(allow_null=True),
        "results": item_serializer(many=True),
    }
    if warnings:
        fields["warnings"] = serializers.ListField(child=serializers.CharField())
    return inline_serializer(name, fields)


class CourseCatalogSettingsSerializer(StrictFields, serializers.Serializer):
    page_size = serializers.IntegerField(required=False, min_value=5, max_value=100)
    directory_default = serializers.ChoiceField(choices=CourseCatalogDirectory.choices, required=False)
    public_visibility = serializers.ChoiceField(choices=CourseCatalogVisibility.choices, required=False)
    public_list_path = serializers.CharField(max_length=2048, required=False)
    public_detail_path = serializers.CharField(max_length=2048, required=False)
    permitted_academic_levels = serializers.ListField(
        child=serializers.ChoiceField(choices=CourseCatalogAcademicLevel.choices),
        required=False,
        allow_empty=False,
    )
    main_aggregate_enabled = serializers.BooleanField(required=False)
    public_aggregation_eligible = serializers.BooleanField(required=False)
    allow_program_without_current_curriculum = serializers.BooleanField(required=False)


class CourseCatalogScopeSerializer(serializers.Serializer):
    organization_unit_id = serializers.IntegerField(allow_null=True)
    organization_ids = serializers.ListField(child=serializers.IntegerField())
    mode = serializers.CharField()
    aggregation_site_ids = serializers.ListField(child=serializers.IntegerField())


class CourseCatalogSettingsEnvelopeSerializer(serializers.Serializer):
    site = serializers.IntegerField()
    version = serializers.IntegerField()
    settings = CourseCatalogSettingsSerializer()
    scope = CourseCatalogScopeSerializer()
    updated_at = serializers.CharField(allow_null=True)
    modules = serializers.ListField(child=serializers.CharField())
    aggregation_write_access = serializers.BooleanField()


def course_catalog_settings_envelope(site, row) -> dict:
    payload = get_catalog_settings_payload(row)
    return {
        "site": site.pk,
        "version": payload["version"],
        "settings": catalog_settings_values(row),
        "scope": resolve_catalog_scope(site),
        "updated_at": payload["updated_at"],
        "modules": sorted(available_module_codes(site.pk)),
        "aggregation_write_access": False,
    }


class CourseCatalogProgramSerializer(StrictFields, serializers.ModelSerializer):
    organization_unit = serializers.PrimaryKeyRelatedField(queryset=OrganizationUnit.objects.all())
    image_asset = serializers.UUIDField(required=False, allow_null=True)
    academic_level = serializers.ChoiceField(choices=CourseCatalogAcademicLevel.choices)
    status = serializers.ChoiceField(choices=CatalogRecordStatus.choices)
    slug = serializers.SlugField(max_length=255)
    study_modes = serializers.ListField(child=serializers.CharField(max_length=64), required=False)
    contacts = serializers.ListField(required=False)
    image_asset_url = serializers.SerializerMethodField()
    image_alt_text = serializers.SerializerMethodField()
    learning_outcomes = serializers.ListField(child=serializers.DictField(), required=False)
    academic_contact = serializers.DictField(required=False)
    external_references = serializers.ListField(child=serializers.DictField(), required=False)

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_image_asset_url(self, obj):
        if not obj.image_asset_id:
            return None
        asset = obj.image_asset
        if (
            asset.site_id == obj.site_id
            and asset.status == "READY"
            and asset.detected_mime.startswith("image/")
            and getattr(getattr(asset, "processing", None), "state", None) == "READY"
        ):
            return f"/api/v1/sites/{obj.site_id}/assets/{asset.pk}/image/?variant=thumbnail"
        return None

    @extend_schema_field(serializers.CharField())
    def get_image_alt_text(self, obj):
        return obj.image_asset.alt_text if obj.image_asset_id else ""

    class Meta:
        model = CourseCatalogProgram
        fields = (
            "id", "stable_id", "organization_unit", "code", "slug", "title", "summary",
            "description", "academic_level", "degree_award", "duration_unit",
            "duration_value", "study_modes", "contacts", "image_asset", "stewardship",
            "canonical_url", "image_asset_url", "image_alt_text", "locale", "status", "version",
            "overview", "objectives", "learning_outcomes", "admission_requirements",
            "graduation_requirements", "career_opportunities", "delivery_language",
            "academic_contact", "admission_notes", "external_references",
            "created_at", "updated_at",
        )
        read_only_fields = ("id", "stable_id", "canonical_url", "version", "created_at", "updated_at")

    def validate_code(self, value):
        value = value.strip().upper()
        if not value or len(value) > 64:
            raise serializers.ValidationError("Enter a stable uppercase Program code.")
        import re
        if not re.fullmatch(r"[A-Z][A-Z0-9_-]{0,63}", value):
            raise serializers.ValidationError("Use a code beginning with a letter and containing only uppercase letters, numbers, hyphens or underscores.")
        return value

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Program title is required.")
        return value

    def validate(self, attrs):
        duration_unit = attrs.get("duration_unit", getattr(self.instance, "duration_unit", ""))
        duration_value = attrs.get("duration_value", getattr(self.instance, "duration_value", None))
        if bool(duration_unit) != (duration_value is not None and duration_value >= 1):
            raise serializers.ValidationError({"duration": "Duration unit and a positive duration value must be provided together."})
        if "contacts" in attrs:
            contacts = attrs["contacts"]
            if not isinstance(contacts, list):
                raise serializers.ValidationError({"contacts": "Contacts must be a JSON list."})
        for field in (
            "overview", "objectives", "admission_requirements",
            "graduation_requirements", "career_opportunities", "admission_notes",
        ):
            if field in attrs and not isinstance(attrs[field], str):
                raise serializers.ValidationError({field: "Rich text must be a string."})
        if "learning_outcomes" in attrs:
            outcomes = attrs["learning_outcomes"]
            normalized = []
            for index, outcome in enumerate(outcomes):
                if not isinstance(outcome, dict) or not str(outcome.get("text") or "").strip():
                    raise serializers.ValidationError({"learning_outcomes": f"Outcome #{index + 1} needs text."})
                normalized.append({"id": str(outcome.get("id") or index + 1), "text": outcome["text"], "order": index})
            attrs["learning_outcomes"] = normalized
        if "external_references" in attrs:
            from urllib.parse import urlsplit
            normalized = []
            for index, reference in enumerate(attrs["external_references"]):
                label = str(reference.get("label") or "").strip()
                url = str(reference.get("url") or "").strip()
                parsed = urlsplit(url)
                if not label or parsed.scheme not in {"http", "https"} or not parsed.netloc:
                    raise serializers.ValidationError({"external_references": f"Reference #{index + 1} needs a label and valid http(s) URL."})
                normalized.append({"label": label, "url": url})
            attrs["external_references"] = normalized
        return attrs


class CourseContactHoursSerializer(serializers.Serializer):
    """Canonical contact-hour breakdown; every key is always present."""
    lecture = serializers.FloatField()
    lab = serializers.FloatField()
    tutorial = serializers.FloatField()
    practical = serializers.FloatField()
    other = serializers.FloatField()


CONTACT_HOUR_KEYS = ("lecture", "lab", "tutorial", "practical", "other")


def _normalized_contact_hours(value):
    hours = value if isinstance(value, dict) else {}
    return {key: hours.get(key, 0) for key in CONTACT_HOUR_KEYS}


def _canonical_contact_hours(course):
    return _normalized_contact_hours(course.contact_hours)


@extend_schema_field(CourseContactHoursSerializer)
class ContactHoursField(serializers.JSONField):
    """Writable contact hours; always read back with every key present."""

    def to_representation(self, value):
        return _normalized_contact_hours(value)


class PublicCourseCatalogProgramSerializer(serializers.ModelSerializer):
    learning_outcomes = serializers.SerializerMethodField()
    external_references = serializers.SerializerMethodField()
    image_asset_url = serializers.SerializerMethodField()
    image_alt_text = serializers.SerializerMethodField()
    curriculum = serializers.SerializerMethodField()
    resources = serializers.SerializerMethodField()

    @extend_schema_field(serializers.ListField(child=serializers.JSONField()))
    def get_learning_outcomes(self, obj):
        return [item for item in obj.learning_outcomes if isinstance(item, dict) and str(item.get("text") or "").strip()]

    @extend_schema_field(serializers.ListField(child=serializers.JSONField()))
    def get_external_references(self, obj):
        return [item for item in obj.external_references if isinstance(item, dict) and item.get("label") and item.get("url")]

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_image_asset_url(self, obj):
        if not obj.image_asset_id:
            return None
        asset = obj.image_asset
        if asset.site_id == obj.site_id and asset.status == "READY" and getattr(getattr(asset, "processing", None), "state", None) == "READY":
            return f"/api/v1/sites/{obj.site_id}/assets/{asset.pk}/image/?variant=thumbnail"
        return None

    @extend_schema_field(serializers.CharField())
    def get_image_alt_text(self, obj):
        return obj.image_asset.alt_text if obj.image_asset_id else ""

    @extend_schema_field(serializers.ListField(child=serializers.JSONField()))
    def get_resources(self, obj):
        return serialize_public_resources(obj, site_id=obj.site_id)

    @extend_schema_field(serializers.JSONField(allow_null=True))
    def get_curriculum(self, obj):
        curriculum = self.context.get("curriculum_version") or obj.curriculum_versions.filter(
            status=CatalogRecordStatus.PUBLISHED,
            is_current=True,
        ).first()
        if not curriculum:
            return None
        years = []
        all_assignments = []
        all_groups = []
        for year in curriculum.years.prefetch_related(
            "terms__assignments__course",
            "terms__assignments__elective_group_definition",
            "terms__elective_groups",
        ).all():
            terms = []
            year_assignments = []
            year_groups = []
            for term in year.terms.all():
                assignments = list(term.assignments.all().order_by("position", "course__code"))
                groups = list(term.elective_groups.all())
                year_assignments.extend(assignments)
                all_assignments.extend(assignments)
                year_groups.extend(groups)
                terms.append({
                    "title": term.title,
                    "position": term.position,
                    "elective_groups": [
                        {
                            "name": group.name,
                            "required_selection_count": group.required_selection_count,
                            "required_ects": str(group.required_ects) if group.required_ects is not None else None,
                        }
                        for group in groups
                    ],
                    "assignments": [
                        {
                            "code": row.course.code,
                            "title": row.course.title,
                            "slug": row.course.slug,
                            "canonical_url": row.course.canonical_url or f"/academics/courses/{row.course.slug}",
                            "contact_hours": _canonical_contact_hours(row.course),
                            "ects": str(row.ects) if row.ects is not None else None,
                            "classification": row.classification,
                            "elective_group": row.elective_group_definition.name if row.elective_group_definition_id else row.elective_group,
                        }
                        for row in assignments
                    ],
                    **_curriculum_totals(assignments, groups),
                })
            all_groups.extend(year_groups)
            years.append({
                "title": year.title,
                "position": year.position,
                "terms": terms,
                **_curriculum_totals(year_assignments, year_groups),
            })
        return {
            "stable_id": str(curriculum.stable_id),
            "version": curriculum.number,
            "label": curriculum.label,
            "effective_academic_year": curriculum.effective_academic_year,
            "published_at": curriculum.published_at,
            "current": curriculum.is_current,
            "url": (
                f"/api/v1/sites/public/{obj.site_id}/course-catalog/curricula/"
                f"{curriculum.stable_id}/"
            ),
            "history_url": (
                f"/api/v1/sites/public/{obj.site_id}/course-catalog/programs/"
                f"{obj.slug}/curricula/"
            ),
            "years": years,
            "target_ects": str(curriculum.target_ects) if curriculum.target_ects is not None else None,
            "ects_tolerance": str(curriculum.ects_tolerance),
            **_curriculum_totals(all_assignments, all_groups),
        }

    class Meta:
        model = CourseCatalogProgram
        fields = (
            "stable_id", "code", "slug", "title", "summary", "description",
            "overview", "objectives", "learning_outcomes", "academic_level",
            "degree_award", "duration_unit", "duration_value", "study_modes",
            "admission_requirements", "graduation_requirements",
            "career_opportunities", "delivery_language", "academic_contact", "contacts",
            "admission_notes", "external_references", "image_asset_url", "image_alt_text",
            "canonical_url", "curriculum",
            "resources",
        )

    def to_representation(self, instance):
        data = super().to_representation(instance)
        rich_fields = (
            "overview", "objectives", "admission_requirements",
            "graduation_requirements", "career_opportunities", "admission_notes",
        )
        for field in rich_fields:
            if not str(data.get(field) or "").strip():
                data.pop(field, None)
        if not data.get("learning_outcomes"):
            data.pop("learning_outcomes", None)
        if not data.get("external_references"):
            data.pop("external_references", None)
        if not data.get("image_asset_url"):
            data.pop("image_asset_url", None)
            data.pop("image_alt_text", None)
        if not data.get("academic_contact"):
            data.pop("academic_contact", None)
        if not data.get("contacts"):
            data.pop("contacts", None)
        if not data.get("curriculum"):
            data.pop("curriculum", None)
        if not data.get("resources"):
            data.pop("resources", None)
        return data


class CourseCatalogCourseSerializer(StrictFields, serializers.ModelSerializer):
    status = serializers.ChoiceField(choices=CatalogRecordStatus.choices)
    organization_unit = serializers.PrimaryKeyRelatedField(queryset=OrganizationUnit.objects.all())
    slug = serializers.SlugField(max_length=255)
    stewardship = serializers.ChoiceField(choices=[("LOCAL", "Local"), ("CANONICAL", "Canonical")], required=False)
    learning_outcomes = serializers.ListField(child=serializers.DictField(), required=False)
    contact_hours = ContactHoursField(required=False)
    syllabus = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = CourseCatalogCourse
        fields = (
            "id", "stable_id", "organization_unit", "code", "slug", "title",
            "description", "locale", "status", "stewardship", "canonical_url",
            "version", "created_at", "updated_at",
            "syllabus", "learning_outcomes", "contact_hours",
        )
        read_only_fields = ("id", "stable_id", "canonical_url", "version", "created_at", "updated_at")

    def validate_code(self, value):
        value = value.strip().upper()
        import re
        if not re.fullmatch(r"[A-Z][A-Z0-9_-]{0,63}", value):
            raise serializers.ValidationError("Use a stable uppercase course code beginning with a letter.")
        return value

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Course title is required.")
        return value

    def validate_learning_outcomes(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Learning outcomes must be an ordered list.")
        normalized = []
        for index, outcome in enumerate(value):
            if not isinstance(outcome, dict) or not str(outcome.get("text") or "").strip():
                raise serializers.ValidationError(f"Outcome #{index + 1} needs text.")
            normalized.append({"id": str(outcome.get("id") or index + 1), "text": outcome["text"], "order": index})
        return normalized

    def validate_contact_hours(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Contact hours must be an object.")
        normalized = {}
        unknown = set(value) - set(CONTACT_HOUR_KEYS)
        if unknown:
            raise serializers.ValidationError(f"Unknown contact hour type: {', '.join(sorted(unknown))}.")
        for key in CONTACT_HOUR_KEYS:
            hours = value.get(key, 0)
            if isinstance(hours, bool) or not isinstance(hours, (int, float)) or hours < 0:
                raise serializers.ValidationError(f"{key.title()} contact hours must be a nonnegative number.")
            normalized[key] = hours
        return normalized


def _catalog_site(request, site_pk):
    site = get_object_or_404(Site, pk=site_pk)
    if not permission_granted(
        request.user, "sites.update", site_id=site.pk,
        organization_id=effective_scope_for_site(site.pk), request=request,
    ):
        raise PermissionDenied("Course Catalog administration requires sites.update.")
    require_course_catalog_module(site)
    return site


def _authorized_program_org_ids(request, site):
    if permission_granted(
        request.user, "sites.update", site_id=site.pk,
        organization_id=effective_scope_for_site(site.pk), audit=False,
    ):
        ids = authorized_organization_ids(request.user, "sites.update")
    else:
        ids = []
    from apps.organizations.selectors.hierarchy import get_descendants
    try:
        site_subtree = {row.pk for row in get_descendants(site.organization_unit_id, include_self=True)}
    except Exception:
        site_subtree = {site.organization_unit_id}
    if ids is None:
        return site_subtree
    if not ids:
        return site_subtree
    return site_subtree.intersection(ids)
    return allowed


def _validate_program_image(image_id, site):
    if image_id is None:
        return None
    from apps.media.models import MediaAsset
    asset = MediaAsset.objects.filter(
        pk=image_id, site=site, status=MediaAsset.Status.READY,
        deleted_at__isnull=True, detected_mime__startswith="image/",
    ).first()
    if not asset:
        raise serializers.ValidationError({"image_asset": "Choose a ready image uploaded to this Site."})
    try:
        if asset.processing.state != "READY":
            raise serializers.ValidationError({"image_asset": "Wait for the image security scan to finish."})
    except Exception:
        raise serializers.ValidationError({"image_asset": "The image is unavailable."})
    return asset


class CourseCatalogPrograms(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_programs_list", tags=["Course Catalog"], parameters=[OpenApiParameter("page", int), OpenApiParameter("page_size", int), OpenApiParameter("search", str), OpenApiParameter("organization", int), OpenApiParameter("status", str, enum=list(CatalogRecordStatus.values))], responses={200: _paginated(CourseCatalogProgramSerializer, "CourseCatalogProgramPage")})
    def get(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        page = request.query_params.get("page", "1")
        page_size = request.query_params.get("page_size")
        search = (request.query_params.get("search") or "").strip()
        organization = request.query_params.get("organization")
        status = request.query_params.get("status")
        allowed = _authorized_program_org_ids(request, site)
        queryset = CourseCatalogProgram.objects.filter(site=site, organization_unit_id__in=allowed)
        if search:
            queryset = queryset.filter(Q(code__icontains=search) | Q(title__icontains=search) | Q(slug__icontains=search))
        if organization:
            try:
                organization_id = int(organization)
            except (TypeError, ValueError):
                raise serializers.ValidationError({"organization": ["Organization filter must be an integer."]})
            if organization_id not in allowed:
                raise serializers.ValidationError({"organization": ["Choose an Organization within your authorized scope."]})
            queryset = queryset.filter(organization_unit_id=organization_id)
        if status:
            if status not in CatalogRecordStatus.values:
                raise serializers.ValidationError({"status": ["Choose DRAFT, PUBLISHED or ARCHIVED."]})
            queryset = queryset.filter(status=status)
        queryset = queryset.order_by("code")
        try:
            size = int(page_size or 20)
            number = int(page)
        except (TypeError, ValueError):
            raise serializers.ValidationError({"page": ["Page and page_size must be integers."]})
        if size < 5 or size > 100 or number < 1:
            raise serializers.ValidationError({"pagination": ["Use page >= 1 and page_size from 5 to 100."]})
        start = (number - 1) * size
        rows = queryset[start:start + size]
        return Response({"count": queryset.count(), "next": number + 1 if queryset.count() > start + size else None, "previous": number - 1 if number > 1 else None, "results": CourseCatalogProgramSerializer(rows, many=True).data})

    @extend_schema(operation_id="v1_sites_course_catalog_programs_create", tags=["Course Catalog"], request=CourseCatalogProgramSerializer, responses={201: CourseCatalogProgramSerializer})
    def post(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        serializer = CourseCatalogProgramSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        organization = serializer.validated_data.get("organization_unit")
        allowed = _authorized_program_org_ids(request, site)
        if organization.pk not in allowed:
            record_decision(
                user=request.user, action="COURSE_CATALOG_PROGRAM_SCOPE_DENIED",
                outcome="DENY", permission_code="sites.update",
                resource_type="sites.course_catalog_program",
                organization_id=organization.pk, site_id=site.pk,
                request=request,
            )
            raise serializers.ValidationError({"organization_unit": ["Choose an Organization within your authorized scope."]})
        image_id = serializer.validated_data.pop("image_asset", None)
        image_asset = _validate_program_image(image_id, site)
        slug = serializer.validated_data["slug"]
        if CourseCatalogProgram.objects.filter(site=site, slug=slug, locale=serializer.validated_data.get("locale", "en")).exists():
            raise serializers.ValidationError({"slug": ["This slug is already used by another Program on this Site."]})
        values = {key: value for key, value in serializer.validated_data.items() if key != "organization_unit"}
        row = CourseCatalogProgram(
            site=site, organization_unit=organization,
            created_by=request.user, updated_by=request.user,
            image_asset=image_asset,
            **values,
        )
        try:
            row.full_clean()
            row.save()
        except IntegrityError as error:
            raise serializers.ValidationError({"code": ["The code is already used in this institutional namespace."]}) from error
        from apps.audit.writer import record_event
        record_event(
            action="COURSE_CATALOG_PROGRAM_CREATED",
            entity_type="sites.course_catalog_program",
            entity_id=str(row.pk),
            after=CourseCatalogProgramSerializer(row).data,
            changed_fields=tuple(serializer.validated_data.keys()),
        )
        return Response(CourseCatalogProgramSerializer(row).data, status=201)


class CourseCatalogProgramDetail(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_programs_retrieve", tags=["Course Catalog"], responses={200: CourseCatalogProgramSerializer})
    def get(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        return Response(CourseCatalogProgramSerializer(row).data)

    @extend_schema(operation_id="v1_sites_course_catalog_programs_partial_update", tags=["Course Catalog"], request=CourseCatalogProgramSerializer, responses={200: CourseCatalogProgramSerializer})
    def patch(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        serializer = CourseCatalogProgramSerializer(row, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        allowed = _authorized_program_org_ids(request, site)
        organization = serializer.validated_data.get("organization_unit", row.organization_unit)
        if organization.pk not in allowed:
            record_decision(
                user=request.user, action="COURSE_CATALOG_PROGRAM_SCOPE_DENIED",
                outcome="DENY", permission_code="sites.update",
                resource_type="sites.course_catalog_program",
                resource_id=row.pk, organization_id=organization.pk, site_id=site.pk,
                request=request,
            )
            raise serializers.ValidationError({"organization_unit": ["Choose an Organization within your authorized scope."]})
        old_slug = row.slug
        new_slug = serializer.validated_data.get("slug", old_slug)
        if new_slug != old_slug:
            if CourseCatalogProgram.objects.filter(site=site, slug=new_slug, locale=serializer.validated_data.get("locale", row.locale)).exclude(pk=row.pk).exists():
                raise serializers.ValidationError({"slug": ["This slug is already used by another Program on this Site."]})
        image_id = serializer.validated_data.pop("image_asset", None)
        if "image_asset" in request.data:
            setattr(row, "image_asset", _validate_program_image(image_id, site))
        for field, value in serializer.validated_data.items():
            setattr(row, field, value)
        row.updated_by = request.user
        try:
            row.full_clean()
            row.save()
            if new_slug != old_slug:
                CourseCatalogProgramRedirect.objects.update_or_create(
                    site=site, old_slug=old_slug,
                    defaults={"program": row, "new_slug": new_slug, "created_by": request.user},
                )
                row.canonical_url = f"/academics/programs/{new_slug}"
                row.save(update_fields=["canonical_url", "updated_at"])
        except IntegrityError as error:
            raise serializers.ValidationError({"code": ["The code is already used in this institutional namespace."]}) from error
        from apps.audit.writer import record_event
        record_event(
            action="COURSE_CATALOG_PROGRAM_UPDATED",
            entity_type="sites.course_catalog_program",
            entity_id=str(row.pk),
            after=CourseCatalogProgramSerializer(row).data,
            changed_fields=tuple(serializer.validated_data.keys()) + (("slug",) if new_slug != old_slug else ()),
        )
        return Response(CourseCatalogProgramSerializer(row).data)

    @extend_schema(operation_id="v1_sites_course_catalog_programs_destroy", tags=["Course Catalog"], description="Always rejected with 400: Programs are archived, never deleted.", responses={400: OpenApiTypes.OBJECT})
    def delete(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        raise serializers.ValidationError({
            "delete": ["Program deletion is prohibited. Archive the Program to preserve historical curriculum references."]
        })


class CourseCatalogProgramPreview(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_programs_preview", tags=["Course Catalog"], responses={200: inline_serializer("CourseCatalogProgramPreview", {"preview": serializers.BooleanField(), "program": CourseCatalogProgramSerializer(), "canonical_url": serializers.CharField(), "historical": serializers.BooleanField()})})
    def get(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        return Response({
            "preview": True,
            "program": CourseCatalogProgramSerializer(row).data,
            "canonical_url": row.canonical_url or f"/academics/programs/{row.slug}",
            "historical": row.status == CatalogRecordStatus.ARCHIVED,
        })


class CourseCatalogProgramArchive(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_programs_archive", tags=["Course Catalog"], request=None, responses={200: CourseCatalogProgramSerializer})
    def post(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        old_status = row.status
        row.status = CatalogRecordStatus.ARCHIVED
        row.updated_by = request.user
        row.save(update_fields=["status", "updated_by", "updated_at"])
        from apps.audit.writer import record_event
        record_event(
            action="COURSE_CATALOG_PROGRAM_ARCHIVED",
            entity_type="sites.course_catalog_program",
            entity_id=str(row.pk),
            before={"status": old_status},
            after={"status": row.status},
            changed_fields=("status",),
        )
        return Response(CourseCatalogProgramSerializer(row).data)


class CourseCatalogProgramRestore(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_programs_restore", tags=["Course Catalog"], request=None, responses={200: CourseCatalogProgramSerializer})
    def post(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        if row.status != CatalogRecordStatus.ARCHIVED:
            raise serializers.ValidationError({"status": ["Only archived Programs can be restored."]})
        row.status = CatalogRecordStatus.DRAFT
        row.updated_by = request.user
        row.save(update_fields=["status", "updated_by", "updated_at"])
        from apps.audit.writer import record_event
        record_event(
            action="COURSE_CATALOG_PROGRAM_RESTORED",
            entity_type="sites.course_catalog_program",
            entity_id=str(row.pk),
            before={"status": CatalogRecordStatus.ARCHIVED},
            after={"status": row.status},
            changed_fields=("status",),
        )
        return Response(CourseCatalogProgramSerializer(row).data)


class CourseCatalogCourses(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_courses_list", tags=["Course Catalog"], parameters=[OpenApiParameter("page", int), OpenApiParameter("page_size", int), OpenApiParameter("search", str), OpenApiParameter("organization", int), OpenApiParameter("status", str, enum=list(CatalogRecordStatus.values)), OpenApiParameter("for_curriculum", str, enum=["true", "false"])], responses={200: _paginated(CourseCatalogCourseSerializer, "CourseCatalogCoursePage", warnings=True)})
    def get(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        allowed = _authorized_program_org_ids(request, site)
        curriculum_search = request.query_params.get("for_curriculum", "false")
        if curriculum_search not in {"true", "false"}:
            raise serializers.ValidationError({"for_curriculum": ["Choose true or false."]})
        queryset = CourseCatalogCourse.objects.filter(site=site)
        if curriculum_search == "true":
            queryset = queryset.filter(Q(organization_unit_id__in=allowed) | Q(status=CatalogRecordStatus.PUBLISHED))
        else:
            queryset = queryset.filter(organization_unit_id__in=allowed)
        search = (request.query_params.get("search") or "").strip()
        organization = request.query_params.get("organization")
        status = request.query_params.get("status")
        if search:
            queryset = queryset.filter(Q(code__icontains=search) | Q(title__icontains=search) | Q(slug__icontains=search))
        if organization:
            try:
                organization_id = int(organization)
            except (TypeError, ValueError):
                raise serializers.ValidationError({"organization": ["Organization filter must be an integer."]})
            if organization_id not in allowed:
                raise serializers.ValidationError({"organization": ["Choose an Organization within your authorized scope."]})
            queryset = queryset.filter(organization_unit_id=organization_id)
        if status:
            if status not in CatalogRecordStatus.values:
                raise serializers.ValidationError({"status": ["Choose DRAFT, PUBLISHED or ARCHIVED."]})
            queryset = queryset.filter(status=status)
        try:
            page = int(request.query_params.get("page", "1"))
            size = int(request.query_params.get("page_size", "20"))
        except (TypeError, ValueError):
            raise serializers.ValidationError({"pagination": ["Page and page_size must be integers."]})
        if page < 1 or size < 5 or size > 100:
            raise serializers.ValidationError({"pagination": ["Use page >= 1 and page_size from 5 to 100."]})
        start = (page - 1) * size
        queryset = queryset.order_by("code")
        count = queryset.count()
        warnings = []
        if search:
            similar = CourseCatalogCourse.objects.filter(site=site).exclude(pk__in=queryset.values("pk"))
            if similar.filter(title__icontains=search).exists():
                warnings.append("Similar course titles exist; distinct canonical Courses were not merged.")
        return Response({
            "count": count,
            "next": page + 1 if count > start + size else None,
            "previous": page - 1 if page > 1 else None,
            "warnings": warnings,
            "results": CourseCatalogCourseSerializer(queryset[start:start + size], many=True).data,
        })

    @extend_schema(operation_id="v1_sites_course_catalog_courses_create", tags=["Course Catalog"], request=CourseCatalogCourseSerializer, responses={201: CourseCatalogCourseSerializer})
    def post(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        serializer = CourseCatalogCourseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        organization = serializer.validated_data["organization_unit"]
        allowed = _authorized_program_org_ids(request, site)
        if organization.pk not in allowed:
            record_decision(
                user=request.user, action="COURSE_CATALOG_COURSE_SCOPE_DENIED",
                outcome="DENY", permission_code="sites.update",
                resource_type="sites.course_catalog_course",
                organization_id=organization.pk, site_id=site.pk, request=request,
            )
            raise serializers.ValidationError({"organization_unit": ["Choose an Organization within your authorized scope."]})
        if CourseCatalogCourse.objects.filter(
            organization_unit=organization,
            code=serializer.validated_data["code"],
            locale=serializer.validated_data.get("locale", "en"),
        ).exists():
            raise serializers.ValidationError({"code": ["A canonical Course with this code already exists in the institutional namespace."]})
        values = {key: value for key, value in serializer.validated_data.items() if key != "organization_unit"}
        row = CourseCatalogCourse(
            site=site, organization_unit=organization,
            created_by=request.user, updated_by=request.user,
            canonical_url=f"/academics/courses/{serializer.validated_data['slug']}",
            **values,
        )
        try:
            row.full_clean()
            row.save()
        except IntegrityError as error:
            raise serializers.ValidationError({"code": ["The canonical course code is already in use."]}) from error
        record_event(
            action="COURSE_CATALOG_COURSE_CREATED",
            entity_type="sites.course_catalog_course",
            entity_id=str(row.pk),
            after=CourseCatalogCourseSerializer(row).data,
            changed_fields=tuple(serializer.validated_data.keys()),
        )
        return Response(CourseCatalogCourseSerializer(row).data, status=201)


class CourseCatalogCourseDetail(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_courses_retrieve", tags=["Course Catalog"], responses={200: CourseCatalogCourseSerializer})
    def get(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if row.organization_unit_id not in allowed:
            record_decision(
                user=request.user, action="COURSE_CATALOG_COURSE_SCOPE_DENIED",
                outcome="DENY", permission_code="sites.update",
                resource_type="sites.course_catalog_course", resource_id=row.pk,
                organization_id=row.organization_unit_id, site_id=site.pk, request=request,
            )
            raise PermissionDenied("The canonical Course is outside your Organization scope.")
        return Response(CourseCatalogCourseSerializer(row).data)

    @extend_schema(operation_id="v1_sites_course_catalog_courses_partial_update", tags=["Course Catalog"], request=CourseCatalogCourseSerializer, responses={200: CourseCatalogCourseSerializer})
    def patch(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if row.organization_unit_id not in allowed:
            record_decision(
                user=request.user, action="COURSE_CATALOG_COURSE_STEWARDSHIP_DENIED",
                outcome="DENY", permission_code="sites.update",
                resource_type="sites.course_catalog_course", resource_id=row.pk,
                organization_id=row.organization_unit_id, site_id=site.pk, request=request,
            )
            raise PermissionDenied("Only the owning Organization's authorized Site Administrator may edit this canonical Course.")
        serializer = CourseCatalogCourseSerializer(row, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        organization = serializer.validated_data.get("organization_unit", row.organization_unit)
        if organization.pk not in allowed:
            raise serializers.ValidationError({"organization_unit": ["Choose an Organization within your authorized scope."]})
        old_slug = row.slug
        new_slug = serializer.validated_data.get("slug", old_slug)
        if CourseCatalogCourse.objects.filter(site=site, slug=new_slug, locale=serializer.validated_data.get("locale", row.locale)).exclude(pk=row.pk).exists():
            raise serializers.ValidationError({"slug": ["This canonical Course slug is already in use."]})
        for field, value in serializer.validated_data.items():
            setattr(row, field, value)
        row.updated_by = request.user
        row.canonical_url = f"/academics/courses/{new_slug}"
        try:
            row.full_clean()
            row.save()
        except IntegrityError as error:
            raise serializers.ValidationError({"code": ["The canonical course code is already in use."]}) from error
        record_event(
            action="COURSE_CATALOG_COURSE_UPDATED",
            entity_type="sites.course_catalog_course",
            entity_id=str(row.pk),
            after=CourseCatalogCourseSerializer(row).data,
            changed_fields=tuple(serializer.validated_data.keys()),
        )
        return Response(CourseCatalogCourseSerializer(row).data)

    @extend_schema(operation_id="v1_sites_course_catalog_courses_destroy", tags=["Course Catalog"], description="Always rejected with 400: canonical Courses are archived, never deleted.", responses={400: OpenApiTypes.OBJECT})
    def delete(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        raise serializers.ValidationError({
            "delete": ["Canonical Course deletion is prohibited. Archive the Course to preserve published curriculum history."]
        })


class CourseCatalogCourseArchive(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_courses_archive", tags=["Course Catalog"], request=None, responses={200: CourseCatalogCourseSerializer})
    def post(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if row.organization_unit_id not in allowed:
            raise PermissionDenied("Only the owning Organization may archive this canonical Course.")
        old_status = row.status
        row.status = CatalogRecordStatus.ARCHIVED
        row.updated_by = request.user
        row.save(update_fields=["status", "updated_by", "updated_at"])
        record_event(
            action="COURSE_CATALOG_COURSE_ARCHIVED",
            entity_type="sites.course_catalog_course",
            entity_id=str(row.pk),
            before={"status": old_status},
            after={"status": row.status},
            changed_fields=("status",),
        )
        return Response(CourseCatalogCourseSerializer(row).data)

class CourseCatalogRelationshipSerializer(StrictFields, serializers.ModelSerializer):
    kind = serializers.ChoiceField(choices=CourseCatalogCourseRelationship.Kind.choices)
    related_course = serializers.PrimaryKeyRelatedField(queryset=CourseCatalogCourse.objects.all())

    class Meta:
        model = CourseCatalogCourseRelationship
        fields = ("id", "course", "related_course", "kind", "notes", "created_at", "updated_at")
        read_only_fields = ("id", "course", "created_at", "updated_at")


class CourseCatalogCourseRelationships(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_course_relationships_list", tags=["Course Catalog"], responses={200: CourseCatalogRelationshipSerializer(many=True)})
    def get(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        course = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if course.organization_unit_id not in allowed:
            raise PermissionDenied("The canonical Course is outside your Organization scope.")
        queryset = CourseCatalogCourseRelationship.objects.filter(course=course).select_related("related_course").order_by("kind", "related_course__code")
        return Response(CourseCatalogRelationshipSerializer(queryset, many=True).data)

    @extend_schema(operation_id="v1_sites_course_catalog_course_relationships_create", tags=["Course Catalog"], request=CourseCatalogRelationshipSerializer, responses={201: CourseCatalogRelationshipSerializer})
    def post(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        course = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if course.organization_unit_id not in allowed:
            record_decision(
                user=request.user, action="COURSE_CATALOG_COURSE_STEWARDSHIP_DENIED",
                outcome="DENY", permission_code="sites.update",
                resource_type="sites.course_catalog_course", resource_id=course.pk,
                organization_id=course.organization_unit_id, site_id=site.pk, request=request,
            )
            raise PermissionDenied("Only the owning Organization may change canonical prerequisites or hours.")
        serializer = CourseCatalogRelationshipSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        related = serializer.validated_data["related_course"]
        if related.site_id != site.pk:
            raise serializers.ValidationError({"related_course": ["Choose a canonical Course from this Site."]})
        relationship = CourseCatalogCourseRelationship(
            course=course,
            related_course=related,
            kind=serializer.validated_data["kind"],
            notes=serializer.validated_data.get("notes", ""),
            created_by=request.user,
            updated_by=request.user,
        )
        try:
            relationship.full_clean()
            relationship.save()
        except IntegrityError as error:
            raise serializers.ValidationError({"relationship": ["Duplicate prerequisite or corequisite relationship."]}) from error
        except ValidationError as error:
            if hasattr(error, "message_dict"):
                raise serializers.ValidationError(error.message_dict)
            raise serializers.ValidationError({"relationship": error.messages})
        record_event(
            action="COURSE_CATALOG_COURSE_RELATIONSHIP_CREATED",
            entity_type="sites.course_catalog_course_relationship",
            entity_id=str(relationship.pk),
            after=CourseCatalogRelationshipSerializer(relationship).data,
            changed_fields=("course", "related_course", "kind", "notes"),
        )
        return Response(CourseCatalogRelationshipSerializer(relationship).data, status=201)


class CourseCatalogCourseRelationshipDetail(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_course_relationships_destroy", tags=["Course Catalog"], responses={204: None})
    def delete(self, request, site_pk, course_id, relationship_id):
        site = _catalog_site(request, site_pk)
        course = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if course.organization_unit_id not in allowed:
            raise PermissionDenied("Only the owning Organization may change canonical prerequisites or hours.")
        relationship = get_object_or_404(CourseCatalogCourseRelationship, pk=relationship_id, course=course)
        relationship.delete()
        record_event(
            action="COURSE_CATALOG_COURSE_RELATIONSHIP_REMOVED",
            entity_type="sites.course_catalog_course_relationship",
            entity_id=str(relationship_id),
            before={"course": course_id, "relationship": relationship_id},
            changed_fields=("relationship",),
        )
        return Response(status=204)


class CourseCatalogAssignmentSerializer(StrictFields, serializers.ModelSerializer):
    ects = serializers.DecimalField(required=False, allow_null=True, max_digits=5, decimal_places=2, min_value=0, max_value=120)
    semester = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=20)
    curriculum_version = serializers.IntegerField(required=False, min_value=1)
    classification = serializers.ChoiceField(choices=CourseCatalogCurriculumAssignment.Classification.choices)
    status = serializers.ChoiceField(choices=CatalogRecordStatus.choices, required=False)
    repeat_allowed = serializers.BooleanField(required=False)

    class Meta:
        model = CourseCatalogCurriculumAssignment
        fields = (
            "id", "site", "program", "course", "curriculum_version", "semester",
            "elective_group", "ects", "classification", "repeat_allowed",
            "local_notes", "status", "published_at", "version",
            "created_at", "updated_at",
        )
        read_only_fields = ("id", "site", "published_at", "version", "created_at", "updated_at")

    def validate(self, attrs):
        ects = attrs.get("ects", getattr(self.instance, "ects", None))
        if ects is not None:
            text = str(ects)
            if "." in text and len(text.rsplit(".", 1)[1]) > 2:
                raise serializers.ValidationError({"ects": "ECTS supports at most two decimal places."})
        return attrs


class CourseCatalogAssignments(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_assignments_list", tags=["Course Catalog"], parameters=[OpenApiParameter("page", int), OpenApiParameter("page_size", int), OpenApiParameter("search", str)], responses={200: _paginated(CourseCatalogAssignmentSerializer, "CourseCatalogAssignmentPage")})
    def get(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if program.organization_unit_id not in allowed:
            raise PermissionDenied("The Program is outside your Organization scope.")
        queryset = CourseCatalogCurriculumAssignment.objects.filter(site=site, program=program).select_related("course")
        search = (request.query_params.get("search") or "").strip()
        if search:
            queryset = queryset.filter(Q(course__code__icontains=search) | Q(course__title__icontains=search))
        try:
            page = int(request.query_params.get("page", "1"))
            size = int(request.query_params.get("page_size", "20"))
        except (TypeError, ValueError):
            raise serializers.ValidationError({"pagination": ["Page and page_size must be integers."]})
        if page < 1 or size < 5 or size > 100:
            raise serializers.ValidationError({"pagination": ["Use page >= 1 and page_size from 5 to 100."]})
        start = (page - 1) * size
        queryset = queryset.order_by("curriculum_version", "semester", "course__code")
        count = queryset.count()
        return Response({
            "count": count,
            "next": page + 1 if count > start + size else None,
            "previous": page - 1 if page > 1 else None,
            "results": CourseCatalogAssignmentSerializer(queryset[start:start + size], many=True).data,
        })

    @extend_schema(operation_id="v1_sites_course_catalog_assignments_create", tags=["Course Catalog"], request=CourseCatalogAssignmentSerializer, responses={201: CourseCatalogAssignmentSerializer})
    def post(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if program.organization_unit_id not in allowed:
            record_decision(
                user=request.user, action="COURSE_CATALOG_ASSIGNMENT_SCOPE_DENIED",
                outcome="DENY", permission_code="sites.update",
                resource_type="sites.course_catalog_curriculum_assignment",
                organization_id=program.organization_unit_id, site_id=site.pk, request=request,
            )
            raise PermissionDenied("Only the authorized Program owner may create curriculum assignments.")
        serializer = CourseCatalogAssignmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        course = get_object_or_404(CourseCatalogCourse, pk=request.data.get("course"), site=site)
        if course.organization_unit_id not in allowed and course.status != CatalogRecordStatus.PUBLISHED:
            raise PermissionDenied("The canonical Course is outside the authorized borrowing scope.")
        if course.status == CatalogRecordStatus.ARCHIVED:
            raise serializers.ValidationError({"course": ["Archived Courses cannot receive new curriculum assignments."]})
        values = dict(serializer.validated_data)
        values.pop("program", None)
        assignment = CourseCatalogCurriculumAssignment(
            site=site,
            program=program,
            course=course,
            created_by=request.user,
            updated_by=request.user,
            **values,
        )
        try:
            assignment.full_clean()
            assignment.save()
        except IntegrityError as error:
            raise serializers.ValidationError({"placement": ["Duplicate assignment in this curriculum placement. Set repeat_allowed to true only for an explicitly permitted repeat."]}) from error
        except ValidationError as error:
            if hasattr(error, "message_dict"):
                raise serializers.ValidationError(error.message_dict)
            raise serializers.ValidationError({"assignment": error.messages})
        record_event(
            action="COURSE_CATALOG_ASSIGNMENT_CREATED",
            entity_type="sites.course_catalog_curriculum_assignment",
            entity_id=str(assignment.pk),
            after=CourseCatalogAssignmentSerializer(assignment).data,
            changed_fields=tuple(values.keys()),
        )
        return Response(CourseCatalogAssignmentSerializer(assignment).data, status=201)


class CourseCatalogAssignmentDetail(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_assignments_partial_update", tags=["Course Catalog"], request=CourseCatalogAssignmentSerializer, responses={200: CourseCatalogAssignmentSerializer})
    def patch(self, request, site_pk, program_id, assignment_id):
        site = _catalog_site(request, site_pk)
        program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        assignment = get_object_or_404(CourseCatalogCurriculumAssignment, pk=assignment_id, site=site, program=program)
        allowed = _authorized_program_org_ids(request, site)
        if program.organization_unit_id not in allowed:
            raise PermissionDenied("Only the authorized Program owner may change curriculum assignments.")
        if assignment.term_id:
            raise serializers.ValidationError({"curriculum": ["Edit structured assignments through the draft curriculum endpoint."]})
        serializer = CourseCatalogAssignmentSerializer(assignment, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        course = serializer.validated_data.get("course")
        if course is not None:
            if course.site_id != site.pk:
                raise serializers.ValidationError({"course": ["Choose a Course from this Site."]})
            if course.organization_unit_id not in allowed and course.status != CatalogRecordStatus.PUBLISHED:
                raise PermissionDenied("The canonical Course is outside the authorized borrowing scope.")
            if course.status == CatalogRecordStatus.ARCHIVED:
                raise serializers.ValidationError({"course": ["Archived Courses cannot receive new curriculum assignments."]})
        for field, value in serializer.validated_data.items():
            if field in {"program", "site"}:
                continue
            setattr(assignment, field, value)
        assignment.updated_by = request.user
        if serializer.validated_data.get("status") == CatalogRecordStatus.PUBLISHED and assignment.published_at is None:
            assignment.published_at = timezone.now()
        try:
            assignment.save()
        except IntegrityError as error:
            raise serializers.ValidationError({"placement": ["Duplicate assignment in this curriculum placement."]}) from error
        except ValidationError as error:
            raise serializers.ValidationError(error.message_dict if hasattr(error, "message_dict") else {"assignment": error.messages})
        record_event(
            action="COURSE_CATALOG_ASSIGNMENT_UPDATED",
            entity_type="sites.course_catalog_curriculum_assignment",
            entity_id=str(assignment.pk),
            after=CourseCatalogAssignmentSerializer(assignment).data,
            changed_fields=tuple(serializer.validated_data.keys()),
        )
        return Response(CourseCatalogAssignmentSerializer(assignment).data)

    @extend_schema(operation_id="v1_sites_course_catalog_assignments_destroy", tags=["Course Catalog"], responses={204: None})
    def delete(self, request, site_pk, program_id, assignment_id):
        site = _catalog_site(request, site_pk)
        program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        assignment = get_object_or_404(CourseCatalogCurriculumAssignment, pk=assignment_id, site=site, program=program)
        allowed = _authorized_program_org_ids(request, site)
        if program.organization_unit_id not in allowed:
            raise PermissionDenied("Only the authorized Program owner may remove curriculum assignments.")
        if assignment.term_id:
            raise serializers.ValidationError({"curriculum": ["Remove structured assignments through the draft curriculum endpoint."]})
        assignment_id_value = assignment.pk
        course_id_value = assignment.course_id
        try:
            assignment.delete()
        except ValidationError as error:
            raise serializers.ValidationError(error.message_dict if hasattr(error, "message_dict") else {"assignment": error.messages})
        record_event(
            action="COURSE_CATALOG_ASSIGNMENT_REMOVED",
            entity_type="sites.course_catalog_curriculum_assignment",
            entity_id=str(assignment_id_value),
            before={"program": program_id, "course": course_id_value},
            changed_fields=("assignment",),
        )
        return Response(status=204)


class CurriculumAssignmentInputSerializer(StrictFields, serializers.Serializer):
    course_id = serializers.IntegerField(min_value=1)
    ects = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=0, max_value=120)
    classification = serializers.ChoiceField(choices=CourseCatalogCurriculumAssignment.Classification.choices)
    elective_group = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    local_notes = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_elective_group(self, value):
        return value.strip()


class CurriculumElectiveGroupInputSerializer(StrictFields, serializers.Serializer):
    name = serializers.CharField(max_length=64)
    required_selection_count = serializers.IntegerField(
        min_value=1, max_value=32767, allow_null=True, required=False,
    )
    required_ects = serializers.DecimalField(
        max_digits=6, decimal_places=2, min_value=Decimal("0.01"),
        allow_null=True, required=False,
    )
    eligible_course_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), allow_empty=True,
    )

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter an elective group name.")
        return value

    def validate(self, attrs):
        if attrs.get("required_selection_count") is None and attrs.get("required_ects") is None:
            raise serializers.ValidationError(
                "Configure a required selection count, required ECTS, or both.",
            )
        if len(attrs["eligible_course_ids"]) != len(set(attrs["eligible_course_ids"])):
            raise serializers.ValidationError({"eligible_course_ids": "Eligible Courses must be unique."})
        return attrs


class CurriculumTermInputSerializer(StrictFields, serializers.Serializer):
    title = serializers.CharField(max_length=128, allow_blank=False)
    position = serializers.IntegerField(min_value=1, max_value=100)
    assignments = CurriculumAssignmentInputSerializer(many=True, required=False, default=list)
    elective_groups = CurriculumElectiveGroupInputSerializer(many=True, required=False, default=list)

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter a term name.")
        return value


class CurriculumYearInputSerializer(StrictFields, serializers.Serializer):
    title = serializers.CharField(max_length=128, allow_blank=False)
    position = serializers.IntegerField(min_value=1, max_value=50)
    terms = CurriculumTermInputSerializer(many=True, required=False, default=list)

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter an academic year name.")
        return value

    def validate_terms(self, value):
        if len(value) > 20:
            raise serializers.ValidationError("A year may contain at most 20 terms.")
        if [term["position"] for term in value] != list(range(1, len(value) + 1)):
            raise serializers.ValidationError("Term positions must be consecutive and start at 1.")
        return value


class CurriculumDocumentInputSerializer(StrictFields, serializers.Serializer):
    years = CurriculumYearInputSerializer(many=True, required=False, default=list)
    label = serializers.CharField(max_length=128, required=False, allow_blank=False)
    effective_academic_year = serializers.CharField(max_length=32, required=False, allow_blank=False)
    target_ects = serializers.DecimalField(
        max_digits=6, decimal_places=2, min_value=Decimal("0.01"),
        allow_null=True, required=False,
    )
    ects_tolerance = serializers.DecimalField(
        max_digits=6, decimal_places=2, min_value=0, required=False,
    )
    ects_mismatch_policy = serializers.ChoiceField(
        choices=CourseCatalogCurriculumVersion.EctsMismatchPolicy.choices,
        required=False,
    )

    def validate_years(self, value):
        if len(value) > 50:
            raise serializers.ValidationError("A curriculum may contain at most 50 academic years.")
        if [year["position"] for year in value] != list(range(1, len(value) + 1)):
            raise serializers.ValidationError("Year positions must be consecutive and start at 1.")
        return value

    def validate_label(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter a version label.")
        return value

    def validate_effective_academic_year(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter an effective academic year.")
        return value


class CurriculumCreateInputSerializer(StrictFields, serializers.Serializer):
    clone_from = serializers.IntegerField(min_value=1, required=False)
    label = serializers.CharField(max_length=128, required=False, allow_blank=False)
    effective_academic_year = serializers.CharField(max_length=32, required=False, allow_blank=True)

    def validate_label(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter a version label.")
        return value

    def validate_effective_academic_year(self, value):
        return value.strip()


def _curriculum_etag(curriculum):
    return f'"course-curriculum-{curriculum.pk}-r{curriculum.revision}"'


def _curriculum_totals(assignments, elective_groups=()):
    from decimal import Decimal

    assignments = list(assignments)
    groups = list(elective_groups)
    zero = Decimal("0.00")
    core_ects = sum(
        (row.ects for row in assignments if row.classification == "CORE" and row.ects is not None),
        zero,
    )
    available_elective_ects = sum(
        (row.ects for row in assignments if row.classification == "ELECTIVE" and row.ects is not None),
        zero,
    )
    assignments_by_group = {}
    for row in assignments:
        if row.elective_group_definition_id and row.ects is not None:
            assignments_by_group.setdefault(row.elective_group_definition_id, []).append(row)
    required_elective_ects = zero
    for group in groups:
        group_assignments = assignments_by_group.get(group.pk, [])
        if group.required_ects is not None:
            required_elective_ects += group.required_ects
        elif group.required_selection_count is not None:
            credits = sorted(row.ects for row in group_assignments)
            if len(credits) >= group.required_selection_count:
                required_elective_ects += sum(credits[:group.required_selection_count], zero)

    total_ects = core_ects + required_elective_ects
    return {
        "total_ects": f"{total_ects:.2f}",
        "required_total_ects": f"{total_ects:.2f}",
        "core_ects": f"{core_ects:.2f}",
        "required_elective_ects": f"{required_elective_ects:.2f}",
        "available_elective_ects": f"{available_elective_ects:.2f}",
        "classification_ects": {
            "CORE": f"{core_ects:.2f}",
            "ELECTIVE": f"{required_elective_ects:.2f}",
        },
        "validation_messages": [],
    }


def _curriculum_validation(curriculum, groups, assignments):
    results = []
    group_assignments = {}
    seen_courses = {}
    eligible_courses = {
        group.pk: {course.pk for course in group.eligible_courses.all()}
        for group in groups
    }

    def add(code, severity, message, fix, *, year=None, term=None, group=None, course=None, scope=None):
        if scope is None:
            scope = "course" if course else "group" if group else "term" if term else "year" if year else "program"
        results.append({
            "code": code,
            "severity": severity,
            "scope": scope,
            "message": message,
            "fix": fix,
            "year_id": year.pk if year else None,
            "year": year.title if year else None,
            "term_id": term.pk if term else None,
            "term": term.title if term else None,
            "group_id": group.pk if group else None,
            "group": group.name if group else None,
            "course_id": course.pk if course else None,
            "course": course.code if course else None,
        })

    for assignment in assignments:
        term = assignment.term
        year = term.year if term else None
        previous = seen_courses.get(assignment.course_id)
        if previous is not None:
            add(
                "duplicate_course", "ERROR",
                f"{assignment.course.code} is assigned more than once in this curriculum.",
                "Remove the duplicate placement or use a distinct Course record.",
                year=year, term=term, course=assignment.course,
            )
        else:
            seen_courses[assignment.course_id] = assignment

        if assignment.ects is None or assignment.ects <= 0:
            add(
                "invalid_ects", "ERROR",
                f"{assignment.course.code} must have positive Program-assigned ECTS.",
                "Set a Program ECTS value greater than zero.",
                year=year, term=term, course=assignment.course,
            )
        if assignment.classification == "ELECTIVE":
            group = assignment.elective_group_definition
            if group is None:
                add(
                    "elective_group_missing", "ERROR",
                    f"{assignment.course.code} is an elective without a configured group.",
                    "Create an elective group and attach this Course to it.",
                    year=year, term=term, course=assignment.course,
                )
            elif assignment.course_id not in eligible_courses.get(group.pk, set()):
                add(
                    "course_not_eligible", "ERROR",
                    f"{assignment.course.code} is not eligible for elective group {group.name}.",
                    "Add the Course to the group's eligible Courses or change its group.",
                    year=year, term=term, group=group, course=assignment.course,
                )
            else:
                group_assignments.setdefault(group.pk, []).append(assignment)
        elif assignment.elective_group_definition_id:
            add(
                "core_in_elective_group", "ERROR",
                f"Core Course {assignment.course.code} cannot belong to an elective group.",
                "Remove the group from this Course or classify it as elective.",
                year=year, term=term, group=assignment.elective_group_definition, course=assignment.course,
            )

    for group in groups:
        term = group.term
        year = term.year
        offers = group_assignments.get(group.pk, [])
        eligible_ids = eligible_courses.get(group.pk, set())
        if not eligible_ids:
            add(
                "elective_group_empty", "ERROR",
                f"Elective group {group.name} has no eligible Courses.",
                "Add eligible Courses to the group.",
                year=year, term=term, group=group,
            )
        assigned_ids = {assignment.course_id for assignment in offers}
        if eligible_ids - assigned_ids:
            add(
                "eligible_course_unassigned", "ERROR",
                f"Elective group {group.name} lists eligible Courses that are not assigned to the group in this term.",
                "Assign each eligible Course to this elective group or remove it from the eligible list.",
                year=year, term=term, group=group,
            )
        if group.required_selection_count is not None and len(offers) < group.required_selection_count:
            add(
                "elective_selection_shortfall", "ERROR",
                f"Elective group {group.name} requires {group.required_selection_count} selections but offers {len(offers)} assigned Courses.",
                "Assign more eligible Courses to this term or lower the required selection count.",
                year=year, term=term, group=group,
            )
        offered_credits = [
            row.ects for row in offers
            if row.ects is not None and row.ects > 0
        ]
        available_ects = sum(
            offered_credits,
            Decimal("0.00"),
        )
        selectable_ects = available_ects
        if group.required_selection_count is not None:
            selectable_ects = sum(
                sorted(offered_credits, reverse=True)[:group.required_selection_count],
                Decimal("0.00"),
            )
        if group.required_ects is not None and selectable_ects < group.required_ects:
            add(
                "elective_ects_shortfall", "ERROR",
                f"Elective group {group.name} requires {group.required_ects:.2f} ECTS but its selectable Courses provide at most {selectable_ects:.2f}.",
                "Assign more positive-ECTS eligible Courses, revise the selection count, or lower the group's required ECTS.",
                year=year, term=term, group=group,
            )

    totals = _curriculum_totals(assignments, groups)
    if not assignments:
        add(
            "curriculum_empty", "ERROR",
            "The curriculum has no assigned Courses.",
            "Assign core Courses and configure any required elective groups.",
        )
    if curriculum.target_ects is not None:
        required = Decimal(totals["required_total_ects"])
        difference = abs(required - curriculum.target_ects)
        if difference > curriculum.ects_tolerance:
            severity = "ERROR" if curriculum.ects_mismatch_policy == "BLOCK" else "WARNING"
            add(
                "program_target_mismatch", severity,
                f"Required curriculum total is {required:.2f} ECTS; target is {curriculum.target_ects:.2f} ECTS with ±{curriculum.ects_tolerance:.2f} tolerance.",
                "Adjust core/group requirements or update the version's target and tolerance policy.",
            )
    return results


def _curriculum_payload(curriculum):
    years = []
    all_groups = []
    all_assignments = []
    for year in curriculum.years.prefetch_related(
        "terms__assignments__course",
        "terms__assignments__elective_group_definition__eligible_courses",
        "terms__elective_groups__eligible_courses",
    ).all():
        terms = []
        year_assignments = []
        year_groups = []
        for term in year.terms.all():
            assignments = list(term.assignments.all().order_by("position", "course__code"))
            groups = list(term.elective_groups.all())
            year_assignments.extend(assignments)
            all_assignments.extend(assignments)
            year_groups.extend(groups)
            all_groups.extend(groups)
            term_payload = {
                "id": term.pk,
                "title": term.title,
                "position": term.position,
                "elective_groups": [
                    {
                        "id": group.pk,
                        "name": group.name,
                        "required_selection_count": group.required_selection_count,
                        "required_ects": str(group.required_ects) if group.required_ects is not None else None,
                        "eligible_course_ids": [course.pk for course in group.eligible_courses.all()],
                    }
                    for group in groups
                ],
                "assignments": [
                    {
                        "id": row.pk,
                        "course_id": row.course_id,
                        "code": row.course.code,
                        "title": row.course.title,
                        "contact_hours": _canonical_contact_hours(row.course),
                        "ects": str(row.ects) if row.ects is not None else None,
                        "classification": row.classification,
                        "elective_group": row.elective_group_definition.name if row.elective_group_definition_id else row.elective_group,
                        "elective_group_id": row.elective_group_definition_id,
                        "local_notes": row.local_notes,
                        "position": row.position,
                    }
                    for row in assignments
                ],
                **_curriculum_totals(assignments, groups),
            }
            terms.append(term_payload)
        years.append({
            "id": year.pk,
            "title": year.title,
            "position": year.position,
            "terms": terms,
            **_curriculum_totals(year_assignments, year_groups),
        })
    flat_results = _curriculum_validation(curriculum, all_groups, all_assignments)
    for year_payload in years:
        year_payload["validation_results"] = [
            result for result in flat_results if result["year_id"] == year_payload["id"]
        ]
        for term_payload in year_payload["terms"]:
            term_payload["validation_results"] = [
                result for result in flat_results if result["term_id"] == term_payload["id"]
            ]
            term_payload["validation_messages"] = [
                result["message"] for result in term_payload["validation_results"]
            ]
        year_payload["validation_messages"] = [
            result["message"] for result in year_payload["validation_results"]
        ]
    totals = _curriculum_totals(all_assignments, all_groups)
    comparison = None
    if curriculum.based_on_id:
        based_on = curriculum.based_on
        comparison_assignments = CourseCatalogCurriculumAssignment.objects.filter(
            program=based_on.program,
            curriculum_version=based_on.number,
            term__year__curriculum=based_on,
        )
        comparison_totals = _curriculum_totals(
            comparison_assignments,
            based_on.elective_groups.all(),
        )
        comparison = {
            "stable_id": str(based_on.stable_id),
            "number": based_on.number,
            "label": based_on.label,
            "effective_academic_year": based_on.effective_academic_year,
            "assignment_count": comparison_assignments.count(),
            "required_total_ects": comparison_totals["required_total_ects"],
            "required_total_ects_delta": str(
                Decimal(totals["required_total_ects"])
                - Decimal(comparison_totals["required_total_ects"])
            ),
            "assignment_count_delta": len(all_assignments) - comparison_assignments.count(),
        }
    return {
        "id": curriculum.pk,
        "stable_id": str(curriculum.stable_id),
        "program": curriculum.program_id,
        "number": curriculum.number,
        "label": curriculum.label,
        "effective_academic_year": curriculum.effective_academic_year,
        "based_on": comparison,
        "status": curriculum.status,
        "is_current": curriculum.is_current,
        "revision": curriculum.revision,
        "published_at": curriculum.published_at.isoformat() if curriculum.published_at else None,
        "created_at": curriculum.created_at.isoformat(),
        "updated_at": curriculum.updated_at.isoformat(),
        "created_by_id": curriculum.created_by_id,
        "updated_by_id": curriculum.updated_by_id,
        "target_ects": str(curriculum.target_ects) if curriculum.target_ects is not None else None,
        "ects_tolerance": str(curriculum.ects_tolerance),
        "ects_mismatch_policy": curriculum.ects_mismatch_policy,
        "years": years,
        **totals,
        "validation_results": flat_results,
        "validation_messages": [result["message"] for result in flat_results],
    }


class CourseCatalogCurricula(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_curricula_list", tags=["Course Catalog"], responses={200: inline_serializer("CourseCatalogCurriculumList", {"results": serializers.ListField(child=serializers.JSONField())})})
    def get(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        if program.organization_unit_id not in _authorized_program_org_ids(request, site):
            raise PermissionDenied("The Program is outside your Organization scope.")
        rows = CourseCatalogCurriculumVersion.objects.filter(program=program).order_by("-number")
        return Response({"results": [_curriculum_payload(row) for row in rows]})

    @extend_schema(operation_id="v1_sites_course_catalog_curricula_create", tags=["Course Catalog"], request=CurriculumCreateInputSerializer, responses={201: OpenApiTypes.OBJECT})
    def post(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        serializer = CurriculumCreateInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        with transaction.atomic():
            program = get_object_or_404(
                CourseCatalogProgram.objects.select_for_update(), pk=program_id, site=site,
            )
            if program.organization_unit_id not in _authorized_program_org_ids(request, site):
                raise PermissionDenied("Only the authorized Program owner may create curriculum versions.")
            if program.status == CatalogRecordStatus.ARCHIVED:
                raise serializers.ValidationError({"program": ["Archived Programs cannot receive curriculum versions."]})
            if CourseCatalogCurriculumVersion.objects.filter(
                program=program, status=CatalogRecordStatus.DRAFT,
            ).exists():
                raise Conflict("A draft curriculum version already exists for this Program. Reload it before creating another.")
            previous = CourseCatalogCurriculumVersion.objects.filter(program=program).order_by("-number").first()
            legacy_number = CourseCatalogCurriculumAssignment.objects.filter(program=program).order_by("-curriculum_version").values_list("curriculum_version", flat=True).first() or 0
            number = max(previous.number if previous else 0, legacy_number) + 1
            source = None
            if values.get("clone_from"):
                source = get_object_or_404(
                    CourseCatalogCurriculumVersion.objects.filter(
                        program=program, status=CatalogRecordStatus.PUBLISHED,
                    ),
                    pk=values["clone_from"],
                )
            curriculum = CourseCatalogCurriculumVersion.objects.create(
                program=program,
                number=number,
                label=values.get("label") or f"Version {number}",
                effective_academic_year=values.get(
                    "effective_academic_year",
                    source.effective_academic_year if source else "",
                ),
                based_on=source,
                target_ects=source.target_ects if source else None,
                ects_tolerance=source.ects_tolerance if source else Decimal("0.00"),
                ects_mismatch_policy=source.ects_mismatch_policy if source else CourseCatalogCurriculumVersion.EctsMismatchPolicy.BLOCK,
                created_by=request.user,
                updated_by=request.user,
            )
            if source:
                _clone_curriculum_structure(source, curriculum, request.user)
            record_event(
                action="COURSE_CATALOG_CURRICULUM_VERSION_CREATED",
                entity_type="sites.course_catalog_curriculum_version",
                entity_id=str(curriculum.pk),
                before={"cloned_from": str(source.stable_id)} if source else None,
                after=_curriculum_payload(curriculum),
                changed_fields=("program", "number", "status", "based_on", "label", "effective_academic_year"),
            )
        return Response(_curriculum_payload(curriculum), status=201, headers={"ETag": _curriculum_etag(curriculum), "Cache-Control": "private, no-store"})


def _clone_curriculum_structure(source, target, actor):
    source_assignments = CourseCatalogCurriculumAssignment.objects.filter(
        program=source.program,
        curriculum_version=source.number,
        term__year__curriculum=source,
    )
    for source_year in source.years.all():
        target_year = CourseCatalogCurriculumYear.objects.create(
            curriculum=target,
            title=source_year.title,
            position=source_year.position,
        )
        for source_term in source_year.terms.all():
            target_term = CourseCatalogCurriculumTerm.objects.create(
                year=target_year,
                title=source_term.title,
                position=source_term.position,
            )
            groups_by_id = {}
            for source_group in source_term.elective_groups.prefetch_related("eligible_courses").all():
                group = CourseCatalogElectiveGroup.objects.create(
                    curriculum=target,
                    term=target_term,
                    name=source_group.name,
                    required_selection_count=source_group.required_selection_count,
                    required_ects=source_group.required_ects,
                )
                group.eligible_courses.set(source_group.eligible_courses.all())
                groups_by_id[source_group.pk] = group
            for row in source_assignments.filter(term=source_term).select_related(
                "course", "elective_group_definition",
            ):
                CourseCatalogCurriculumAssignment.objects.create(
                    site=row.site,
                    program=row.program,
                    course=row.course,
                    term=target_term,
                    position=row.position,
                    classification=row.classification,
                    semester=row.semester,
                    elective_group=row.elective_group,
                    elective_group_definition=groups_by_id.get(row.elective_group_definition_id),
                    curriculum_version=target.number,
                    ects=row.ects,
                    repeat_allowed=row.repeat_allowed,
                    local_notes=row.local_notes,
                    status=CatalogRecordStatus.DRAFT,
                    version=1,
                    created_by=actor,
                    updated_by=actor,
                )


class CourseCatalogCurriculumDetail(APIView):
    permission_classes = (IsAuthenticated,)

    def _get_authorized(self, request, site_pk, program_id, curriculum_id, *, lock=False):
        site = _catalog_site(request, site_pk)
        program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        if program.organization_unit_id not in _authorized_program_org_ids(request, site):
            raise PermissionDenied("The Program is outside your Organization scope.")
        queryset = CourseCatalogCurriculumVersion.objects.filter(
            pk=curriculum_id, program=program,
        )
        if lock:
            queryset = queryset.select_for_update()
        return get_object_or_404(queryset)

    @extend_schema(operation_id="v1_sites_course_catalog_curricula_retrieve", tags=["Course Catalog"], description="Returns the curriculum document with an ETag for optimistic concurrency.", responses={200: OpenApiTypes.OBJECT})
    def get(self, request, site_pk, program_id, curriculum_id):
        curriculum = self._get_authorized(request, site_pk, program_id, curriculum_id)
        return Response(
            _curriculum_payload(curriculum),
            headers={"ETag": _curriculum_etag(curriculum), "Cache-Control": "private, no-store"},
        )

    @extend_schema(operation_id="v1_sites_course_catalog_curricula_partial_update", tags=["Course Catalog"], description="Replace the draft curriculum structure. Requires If-Match with the current ETag.", parameters=[OpenApiParameter("If-Match", str, OpenApiParameter.HEADER, required=True)], request=CurriculumDocumentInputSerializer, responses={200: OpenApiTypes.OBJECT})
    def patch(self, request, site_pk, program_id, curriculum_id):
        with transaction.atomic():
            curriculum = self._get_authorized(request, site_pk, program_id, curriculum_id, lock=True)
            require_if_match(request, _curriculum_etag(curriculum))
            if curriculum.status != CatalogRecordStatus.DRAFT:
                raise serializers.ValidationError({"status": ["Only draft curriculum versions can be edited."]})
            serializer = CurriculumDocumentInputSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            validated = serializer.validated_data
            years_data = validated["years"]
            course_ids = {
                assignment["course_id"]
                for year in years_data for term in year["terms"] for assignment in term["assignments"]
            }
            course_ids.update(
                course_id
                for year in years_data for term in year["terms"]
                for group in term["elective_groups"]
                for course_id in group["eligible_course_ids"]
            )
            courses = {
                course.pk: course
                for course in CourseCatalogCourse.objects.select_for_update().filter(
                    site=curriculum.program.site, pk__in=course_ids,
                )
            }
            if len(courses) != len(course_ids):
                missing = []
                for year_data in years_data:
                    for term_data in year_data["terms"]:
                        for assignment_data in term_data["assignments"]:
                            course_id = assignment_data["course_id"]
                            if course_id not in courses:
                                missing.append({
                                    "code": "missing_course",
                                    "severity": "ERROR",
                                    "scope": "course",
                                    "message": f"Course ID {course_id} is not available in this Site.",
                                    "fix": "Choose a Course from this Site's authorized Course Catalog.",
                                    "year_id": None,
                                    "year": year_data["title"],
                                    "term_id": None,
                                    "term": term_data["title"],
                                    "group_id": None,
                                    "group": None,
                                    "course_id": course_id,
                                    "course": None,
                                })
                        for group_data in term_data["elective_groups"]:
                            for course_id in group_data["eligible_course_ids"]:
                                if course_id not in courses:
                                    missing.append({
                                        "code": "missing_course",
                                        "severity": "ERROR",
                                        "scope": "group",
                                        "message": f"Eligible Course ID {course_id} is not available in this Site.",
                                        "fix": "Choose an eligible Course from this Site's authorized Course Catalog.",
                                        "year_id": None,
                                        "year": year_data["title"],
                                        "term_id": None,
                                        "term": term_data["title"],
                                        "group_id": None,
                                        "group": group_data["name"],
                                        "course_id": course_id,
                                        "course": None,
                                    })
                raise serializers.ValidationError({"validation_results": missing})
            allowed = _authorized_program_org_ids(request, curriculum.program.site)
            for course in courses.values():
                if course.organization_unit_id not in allowed and course.status != CatalogRecordStatus.PUBLISHED:
                    raise PermissionDenied("A Course is outside the authorized borrowing scope.")
                if course.status == CatalogRecordStatus.ARCHIVED:
                    raise serializers.ValidationError({"assignments": [f"Archived Course {course.code} cannot be assigned."]})

            before = _curriculum_payload(curriculum)
            CourseCatalogCurriculumAssignment.objects.filter(
                program=curriculum.program,
                curriculum_version=curriculum.number,
                term__year__curriculum=curriculum,
            ).delete()
            curriculum.years.all().delete()
            curriculum.label = validated.get("label", curriculum.label)
            curriculum.effective_academic_year = validated.get(
                "effective_academic_year", curriculum.effective_academic_year,
            )
            curriculum.target_ects = validated.get("target_ects", curriculum.target_ects)
            curriculum.ects_tolerance = validated.get("ects_tolerance", curriculum.ects_tolerance)
            curriculum.ects_mismatch_policy = validated.get(
                "ects_mismatch_policy", curriculum.ects_mismatch_policy,
            )
            semester_number = 0
            for year_data in years_data:
                year = CourseCatalogCurriculumYear.objects.create(
                    curriculum=curriculum, title=year_data["title"],
                    position=year_data["position"],
                )
                for term_data in year_data["terms"]:
                    semester_number += 1
                    term = CourseCatalogCurriculumTerm.objects.create(
                        year=year, title=term_data["title"], position=term_data["position"],
                    )
                    groups_by_name = {}
                    for group_data in term_data["elective_groups"]:
                        if group_data["name"] in groups_by_name:
                            raise serializers.ValidationError({
                                "elective_groups": [f"Elective group name {group_data['name']} is duplicated in {term.title}."],
                            })
                        group = CourseCatalogElectiveGroup.objects.create(
                            curriculum=curriculum,
                            term=term,
                            name=group_data["name"],
                            required_selection_count=group_data.get("required_selection_count"),
                            required_ects=group_data.get("required_ects"),
                        )
                        group.eligible_courses.set(
                            courses[course_id] for course_id in group_data["eligible_course_ids"]
                        )
                        groups_by_name[group.name] = group
                    for position, assignment_data in enumerate(term_data["assignments"], start=1):
                        course = courses[assignment_data["course_id"]]
                        elective_group_name = assignment_data.get("elective_group", "")
                        assignment = CourseCatalogCurriculumAssignment(
                            site=curriculum.program.site,
                            program=curriculum.program,
                            course=course,
                            term=term,
                            position=position,
                            curriculum_version=curriculum.number,
                            semester=semester_number,
                            ects=assignment_data["ects"],
                            classification=assignment_data["classification"],
                            elective_group=elective_group_name,
                            elective_group_definition=groups_by_name.get(elective_group_name),
                            local_notes=assignment_data.get("local_notes", ""),
                            created_by=request.user,
                            updated_by=request.user,
                        )
                        try:
                            with transaction.atomic():
                                assignment.save()
                        except IntegrityError as error:
                            raise serializers.ValidationError({
                                "assignments": ["A Course can only be assigned once to a term unless a repeat is explicitly allowed."],
                            }) from error

            curriculum.revision += 1
            curriculum.updated_by = request.user
            curriculum.save(update_fields=(
                "revision", "label", "effective_academic_year", "target_ects",
                "ects_tolerance", "ects_mismatch_policy", "updated_by", "updated_at",
            ))
            after = _curriculum_payload(curriculum)
            record_event(
                action="COURSE_CATALOG_CURRICULUM_UPDATED",
                entity_type="sites.course_catalog_curriculum_version",
                entity_id=str(curriculum.pk),
                before=before,
                after=after,
                changed_fields=("years", "terms", "assignments", "revision"),
            )
        return Response(after, headers={"ETag": _curriculum_etag(curriculum), "Cache-Control": "private, no-store"})


class CourseCatalogCurriculumPublish(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_curricula_publish", tags=["Course Catalog"], request=None, responses={200: OpenApiTypes.OBJECT})
    def post(self, request, site_pk, program_id, curriculum_id):
        with transaction.atomic():
            site = _catalog_site(request, site_pk)
            program = get_object_or_404(
                CourseCatalogProgram.objects.select_for_update(), pk=program_id, site=site,
            )
            if program.organization_unit_id not in _authorized_program_org_ids(request, site):
                raise PermissionDenied("Only the authorized Program owner may publish curriculum versions.")
            curriculum = get_object_or_404(
                CourseCatalogCurriculumVersion.objects.select_for_update(),
                pk=curriculum_id, program=program,
            )
            require_if_match(request, _curriculum_etag(curriculum))
            if curriculum.status != CatalogRecordStatus.DRAFT:
                raise serializers.ValidationError({"status": ["Only draft curriculum versions can be published."]})
            if not curriculum.effective_academic_year.strip():
                raise serializers.ValidationError({
                    "effective_academic_year": ["Set the effective academic year before publishing."],
                })
            if not curriculum.years.exists() or not curriculum.years.filter(terms__isnull=False).exists():
                raise serializers.ValidationError({"years": ["Add at least one academic year and term before publishing."]})
            assignments = CourseCatalogCurriculumAssignment.objects.filter(
                program=program, curriculum_version=curriculum.number,
                term__year__curriculum=curriculum,
            )
            payload = _curriculum_payload(curriculum)
            errors = [
                result for result in payload["validation_results"]
                if result["severity"] == "ERROR"
            ]
            warnings = [
                result for result in payload["validation_results"]
                if result["severity"] == "WARNING"
            ]
            if errors:
                raise serializers.ValidationError({
                    "validation_results": errors,
                    "detail": "Resolve critical curriculum validation errors before publishing.",
                })
            if warnings and request.data.get("acknowledge_warnings") is not True:
                raise serializers.ValidationError({
                    "validation_results": warnings,
                    "detail": "Review and explicitly acknowledge curriculum warnings before publishing.",
                })
            now = timezone.now()
            current = CourseCatalogCurriculumVersion.objects.filter(
                program=program, is_current=True,
            ).first()
            if current:
                before_current = _curriculum_payload(current)
                CourseCatalogCurriculumVersion.objects.filter(pk=current.pk).update(is_current=False)
                record_event(
                    action="COURSE_CATALOG_CURRICULUM_SUPERSEDED",
                    entity_type="sites.course_catalog_curriculum_version",
                    entity_id=str(current.pk),
                    before=before_current,
                    after={**before_current, "is_current": False},
                    changed_fields=("is_current",),
                )
            assignments.update(status=CatalogRecordStatus.PUBLISHED, published_at=now, updated_by=request.user)
            curriculum.status = CatalogRecordStatus.PUBLISHED
            curriculum.is_current = True
            curriculum.published_at = now
            curriculum.revision += 1
            curriculum.updated_by = request.user
            curriculum.save(update_fields=(
                "status", "is_current", "published_at", "revision",
                "updated_by", "updated_at",
            ))
            record_event(
                action="COURSE_CATALOG_CURRICULUM_PUBLISHED",
                entity_type="sites.course_catalog_curriculum_version",
                entity_id=str(curriculum.pk),
                after=_curriculum_payload(curriculum),
                changed_fields=("status", "is_current", "published_at", "revision"),
            )
        return Response(
            _curriculum_payload(curriculum),
            headers={"ETag": _curriculum_etag(curriculum), "Cache-Control": "private, no-store"},
        )


class PublicCourseCatalogCourseListSerializer(serializers.ModelSerializer):
    contact_hours = serializers.SerializerMethodField()

    @extend_schema_field(CourseContactHoursSerializer)
    def get_contact_hours(self, obj):
        return _canonical_contact_hours(obj)

    class Meta:
        model = CourseCatalogCourse
        fields = (
            "stable_id", "code", "slug", "title", "description",
            "contact_hours", "locale", "canonical_url",
        )


class PublicCourseCatalog(APIView):
    authentication_classes = ()
    permission_classes = ()

    @extend_schema(operation_id="v1_sites_public_course_catalog_retrieve", tags=["Public Course Catalog"], auth=[], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        settings_payload = public_catalog_settings_payload(site)
        if settings_payload is None:
            raise serializers.ValidationError({"course_catalog": ["Course Catalog is disabled or private."]})
        view = (request.query_params.get("view") or "").strip().lower()
        if not view:
            view = "courses" if settings_payload.get("directory_default") == CourseCatalogDirectory.COURSES else "programs"
        if view not in {"programs", "courses"}:
            raise serializers.ValidationError({"view": ["Choose programs or courses."]})
        size = settings_payload["page_size"]
        page_size_raw = request.query_params.get("page_size")
        if page_size_raw not in (None, ""):
            try:
                size = int(page_size_raw)
            except (TypeError, ValueError):
                raise serializers.ValidationError({"page_size": ["Page size must be a positive integer."]})
            if size < 5 or size > 100:
                raise serializers.ValidationError({"page_size": ["Page size must be between 5 and 100."]})
        try:
            number = int(request.query_params.get("page", "1"))
        except (TypeError, ValueError):
            raise serializers.ValidationError({"page": ["Page must be a positive integer."]})
        if number < 1:
            raise serializers.ValidationError({"page": ["Page must be a positive integer."]})
        search = (request.query_params.get("search") or request.query_params.get("q") or "").strip()
        start = (number - 1) * size
        scope = resolve_catalog_scope(site)
        if view == "courses":
            if not getattr(site, "is_main", False):
                courses = CourseCatalogCourse.objects.filter(
                    site_id=site.pk,
                    organization_unit_id__in=scope["organization_ids"],
                    status=CatalogRecordStatus.PUBLISHED,
                )
            else:
                site_ids = [site.pk, *scope["aggregation_site_ids"]]
                courses = CourseCatalogCourse.objects.filter(
                    site_id__in=site_ids,
                    status=CatalogRecordStatus.PUBLISHED,
                )
            if search:
                courses = courses.filter(
                    Q(code__icontains=search) | Q(title__icontains=search) | Q(slug__icontains=search) | Q(description__icontains=search)
                )
            courses = courses.order_by("code")
            total = courses.count()
            return Response({
                "view": "courses",
                "count": total,
                "next": number + 1 if total > start + size else None,
                "previous": number - 1 if number > 1 else None,
                "page_size": size,
                "results": PublicCourseCatalogCourseListSerializer(courses[start:start + size], many=True).data,
            })
        levels = set(settings_payload["permitted_academic_levels"])
        if not getattr(site, "is_main", False):
            programs = CourseCatalogProgram.objects.filter(
                site_id=site.pk,
                organization_unit_id__in=scope["organization_ids"],
                status=CatalogRecordStatus.PUBLISHED,
                academic_level__in=levels,
            )
        else:
            site_ids = [site.pk, *scope["aggregation_site_ids"]]
            programs = CourseCatalogProgram.objects.filter(
                site_id__in=site_ids,
                status=CatalogRecordStatus.PUBLISHED,
                academic_level__in=levels,
            )
        if search:
            programs = programs.filter(
                Q(code__icontains=search) | Q(title__icontains=search) | Q(slug__icontains=search) | Q(summary__icontains=search)
            )
        level_filter = (request.query_params.get("level") or request.query_params.get("academic_level") or "").strip().upper()
        if level_filter:
            if level_filter not in levels:
                raise serializers.ValidationError({"level": ["Choose a permitted academic level."]})
            programs = programs.filter(academic_level=level_filter)
        programs = programs.order_by("code")
        total = programs.count()
        return Response({
            "view": "programs",
            "count": total,
            "next": number + 1 if total > start + size else None,
            "previous": number - 1 if number > 1 else None,
            "page_size": size,
            "results": PublicCourseCatalogProgramSerializer(programs[start:start + size], many=True).data,
        })


class PublicCourseCatalogCourseSerializer(serializers.ModelSerializer):
    learning_outcomes = serializers.SerializerMethodField()
    relationships = serializers.SerializerMethodField()
    contact_hours = serializers.SerializerMethodField()
    resources = serializers.SerializerMethodField()

    @extend_schema_field(CourseContactHoursSerializer)
    def get_contact_hours(self, obj):
        return _canonical_contact_hours(obj)

    @extend_schema_field(serializers.ListField(child=serializers.JSONField()))
    def get_resources(self, obj):
        return serialize_public_resources(obj, site_id=obj.site_id)

    @extend_schema_field(serializers.ListField(child=serializers.JSONField()))
    def get_learning_outcomes(self, obj):
        return [item for item in obj.learning_outcomes if isinstance(item, dict) and str(item.get("text") or "").strip()]

    @extend_schema_field(serializers.ListField(child=serializers.JSONField()))
    def get_relationships(self, obj):
        rows = []
        visible_course_ids = self.context.get("visible_course_ids")
        queryset = obj.course_relationships.select_related("related_course").filter(
            related_course__status=CatalogRecordStatus.PUBLISHED,
            related_course__site=obj.site,
            related_course__organization_unit__status="ACTIVE",
        )
        if visible_course_ids is not None:
            queryset = queryset.filter(related_course_id__in=visible_course_ids)
        for relationship in queryset:
            rows.append({
                "kind": relationship.kind,
                "course": str(relationship.related_course.stable_id),
                "code": relationship.related_course.code,
                "title": relationship.related_course.title,
                "status": relationship.related_course.status,
                "label": relationship.related_course.code,
            })
        return rows

    class Meta:
        model = CourseCatalogCourse
        fields = (
            "stable_id", "code", "slug", "title", "description", "syllabus",
            "learning_outcomes", "contact_hours", "locale", "status",
            "canonical_url", "relationships",
            "resources",
        )

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not str(data.get("syllabus") or "").strip():
            data.pop("syllabus", None)
        if not data.get("learning_outcomes"):
            data.pop("learning_outcomes", None)
        if not data.get("relationships"):
            data.pop("relationships", None)
        if not data.get("resources"):
            data.pop("resources", None)
        return data


class PublicCourseCatalogCourse(APIView):
    authentication_classes = ()
    permission_classes = ()

    @extend_schema(operation_id="v1_sites_public_course_catalog_courses_retrieve", tags=["Public Course Catalog"], auth=[], responses={200: PublicCourseCatalogCourseSerializer})
    def get(self, request, site_pk, slug):
        site = get_object_or_404(Site, pk=site_pk)
        settings_payload = public_catalog_settings_payload(site)
        if settings_payload is None:
            raise serializers.ValidationError({"course_catalog": ["Course Catalog is disabled or private."]})
        from apps.sites.api.public_course_catalog import _public_course_directory_data

        resolved_site = getattr(request, "site", None) or site
        resolved_settings = public_catalog_settings_payload(resolved_site)
        if resolved_settings is None:
            raise NotFound("Published Course was not found.")
        from ..course_catalog import resolve_catalog_scope
        allowed_site_ids = {resolved_site.pk, *resolve_catalog_scope(resolved_site)["aggregation_site_ids"]}
        if site.pk not in allowed_site_ids:
            raise NotFound("Published Course was not found.")
        visible_courses, _programs, _associations, _owned, _organizations = _public_course_directory_data(
            resolved_site, resolved_settings,
        )
        course = next((row for row in visible_courses if row.site_id == site.pk and row.slug == slug), None)
        if course is None:
            raise NotFound("Published Course was not found.")
        return Response(PublicCourseCatalogCourseSerializer(
            course, context={"visible_course_ids": [row.pk for row in visible_courses]},
        ).data)


class PublicCourseCatalogProgram(APIView):
    authentication_classes = ()
    permission_classes = ()

    @extend_schema(operation_id="v1_sites_public_course_catalog_programs_retrieve", tags=["Public Course Catalog"], auth=[], responses={200: PublicCourseCatalogProgramSerializer, 308: None})
    def get(self, request, site_pk, slug):
        site = get_object_or_404(Site, pk=site_pk)
        settings_payload = public_catalog_settings_payload(site)
        if settings_payload is None:
            raise serializers.ValidationError({"course_catalog": ["Course Catalog is disabled or private."]})
        row = CourseCatalogProgram.objects.filter(
            site=site, slug=slug,
            status=CatalogRecordStatus.PUBLISHED,
            academic_level__in=settings_payload["permitted_academic_levels"],
        ).first()
        if row:
            if (
                not settings_payload["allow_program_without_current_curriculum"]
                and not row.curriculum_versions.filter(
                    status=CatalogRecordStatus.PUBLISHED, is_current=True,
                ).exists()
            ):
                raise NotFound("Published Program or current curriculum was not found.")
            return Response(PublicCourseCatalogProgramSerializer(row).data)
        redirect = CourseCatalogProgramRedirect.objects.filter(site=site, old_slug=slug).select_related("program").first()
        if (
            redirect
            and redirect.program.status == CatalogRecordStatus.PUBLISHED
            and redirect.program.academic_level in settings_payload["permitted_academic_levels"]
        ):
            if (
                not settings_payload["allow_program_without_current_curriculum"]
                and not redirect.program.curriculum_versions.filter(
                    status=CatalogRecordStatus.PUBLISHED, is_current=True,
                ).exists()
            ):
                raise NotFound("Published Program or current curriculum was not found.")
            response = HttpResponseRedirect(f"/academics/programs/{redirect.new_slug}")
            response.status_code = 308
            return response
        raise NotFound("Published Program or canonical redirect was not found.")


class PublicCourseCatalogCurricula(APIView):
    authentication_classes = ()
    permission_classes = ()

    @extend_schema(operation_id="v1_sites_public_course_catalog_programs_curricula_list", tags=["Public Course Catalog"], auth=[], responses={200: inline_serializer("PublicCourseCatalogCurriculumList", {"program": serializers.CharField(), "current_version": serializers.CharField(), "results": serializers.ListField(child=serializers.JSONField())})})
    def get(self, request, site_pk, slug):
        site = get_object_or_404(Site, pk=site_pk)
        settings_payload = public_catalog_settings_payload(site)
        if settings_payload is None:
            raise NotFound("Course Catalog is disabled or private.")
        program = get_object_or_404(
            CourseCatalogProgram,
            site=site,
            slug=slug,
            status=CatalogRecordStatus.PUBLISHED,
            academic_level__in=settings_payload["permitted_academic_levels"],
        )
        versions = program.curriculum_versions.filter(
            status=CatalogRecordStatus.PUBLISHED,
        ).order_by("-number")
        if not settings_payload["allow_program_without_current_curriculum"] and not versions.filter(is_current=True).exists():
            raise NotFound("Published Program or current curriculum was not found.")
        return Response({
            "program": str(program.stable_id),
            "current_version": str(
                versions.filter(is_current=True).values_list("stable_id", flat=True).first() or "",
            ),
            "results": [
                PublicCourseCatalogProgramSerializer(
                    program, context={"curriculum_version": version},
                ).data["curriculum"]
                for version in versions
            ],
        })


class PublicCourseCatalogCurriculum(APIView):
    authentication_classes = ()
    permission_classes = ()

    @extend_schema(tags=["Public Course Catalog"], auth=[], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, site_pk, stable_id, slug=None):
        site = get_object_or_404(Site, pk=site_pk)
        settings_payload = public_catalog_settings_payload(site)
        if settings_payload is None:
            raise NotFound("Course Catalog is disabled or private.")
        version = get_object_or_404(
            CourseCatalogCurriculumVersion.objects.select_related("program"),
            stable_id=stable_id,
            program__site=site,
            status=CatalogRecordStatus.PUBLISHED,
            program__status=CatalogRecordStatus.PUBLISHED,
            program__academic_level__in=settings_payload["permitted_academic_levels"],
        )
        program = version.program
        if slug is not None and program.slug != slug:
            raise NotFound("Published curriculum version was not found.")
        if (
            not settings_payload["allow_program_without_current_curriculum"]
            and not program.curriculum_versions.filter(
                status=CatalogRecordStatus.PUBLISHED, is_current=True,
            ).exists()
        ):
            raise NotFound("Published Program or current curriculum was not found.")
        return Response(
            PublicCourseCatalogProgramSerializer(
                program, context={"curriculum_version": version},
            ).data["curriculum"],
        )
