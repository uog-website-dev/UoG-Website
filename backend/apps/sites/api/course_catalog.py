from rest_framework import serializers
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
    CatalogRecordStatus,
)
from .access import Conflict, PreconditionFailed, PreconditionRequired, require_if_match
from ..models.course_catalog_settings import CourseCatalogAcademicLevel
from ..models.site import Site
from apps.authorization.access import effective_scope_for_site, authorized_organization_ids
from apps.authorization.services import record_decision
from apps.authorization.services import permission_granted
from apps.audit.writer import record_event
from apps.sites.course_catalog import (
    public_catalog_settings_payload,
    require_course_catalog_module,
    resolve_catalog_scope,
)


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
    organization_unit = serializers.PrimaryKeyRelatedField(queryset=__import__("apps.organizations.models", fromlist=["OrganizationUnit"]).OrganizationUnit.objects.all())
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


def _canonical_contact_hours(course):
    hours = course.contact_hours if isinstance(course.contact_hours, dict) else {}
    return {
        key: hours.get(key, 0)
        for key in ("lecture", "lab", "tutorial", "practical", "other")
    }


class PublicCourseCatalogProgramSerializer(serializers.ModelSerializer):
    learning_outcomes = serializers.SerializerMethodField()
    external_references = serializers.SerializerMethodField()
    image_asset_url = serializers.SerializerMethodField()
    image_alt_text = serializers.SerializerMethodField()
    curriculum = serializers.SerializerMethodField()

    def get_learning_outcomes(self, obj):
        return [item for item in obj.learning_outcomes if isinstance(item, dict) and str(item.get("text") or "").strip()]

    def get_external_references(self, obj):
        return [item for item in obj.external_references if isinstance(item, dict) and item.get("label") and item.get("url")]

    def get_image_asset_url(self, obj):
        if not obj.image_asset_id:
            return None
        asset = obj.image_asset
        if asset.site_id == obj.site_id and asset.status == "READY" and getattr(getattr(asset, "processing", None), "state", None) == "READY":
            return f"/api/v1/sites/{obj.site_id}/assets/{asset.pk}/image/?variant=thumbnail"
        return None

    def get_image_alt_text(self, obj):
        return obj.image_asset.alt_text if obj.image_asset_id else ""

    def get_curriculum(self, obj):
        curriculum = obj.curriculum_versions.filter(status=CatalogRecordStatus.PUBLISHED).order_by("-number").first()
        if not curriculum:
            return None
        years = []
        all_assignments = []
        for year in curriculum.years.prefetch_related("terms__assignments__course").all():
            terms = []
            year_assignments = []
            for term in year.terms.all():
                assignments = list(term.assignments.all().order_by("position", "course__code"))
                year_assignments.extend(assignments)
                all_assignments.extend(assignments)
                terms.append({
                    "title": term.title,
                    "position": term.position,
                    "assignments": [
                        {
                            "code": row.course.code,
                            "title": row.course.title,
                            "contact_hours": _canonical_contact_hours(row.course),
                            "ects": str(row.ects) if row.ects is not None else None,
                            "classification": row.classification,
                            "elective_group": row.elective_group,
                        }
                        for row in assignments
                    ],
                    **_curriculum_totals(assignments),
                })
            years.append({
                "title": year.title,
                "position": year.position,
                "terms": terms,
                **_curriculum_totals(year_assignments),
            })
        return {
            "version": curriculum.number,
            "years": years,
            **_curriculum_totals(all_assignments),
        }

    class Meta:
        model = CourseCatalogProgram
        fields = (
            "stable_id", "code", "slug", "title", "summary", "description",
            "overview", "objectives", "learning_outcomes", "academic_level",
            "degree_award", "duration_unit", "duration_value", "study_modes",
            "admission_requirements", "graduation_requirements",
            "career_opportunities", "delivery_language", "academic_contact",
            "admission_notes", "external_references", "image_asset_url", "image_alt_text",
            "canonical_url", "curriculum",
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
        if not data.get("curriculum"):
            data.pop("curriculum", None)
        return data


class CourseCatalogCourseSerializer(StrictFields, serializers.ModelSerializer):
    status = serializers.ChoiceField(choices=CatalogRecordStatus.choices)
    organization_unit = serializers.PrimaryKeyRelatedField(queryset=__import__("apps.organizations.models", fromlist=["OrganizationUnit"]).OrganizationUnit.objects.all())
    slug = serializers.SlugField(max_length=255)
    stewardship = serializers.ChoiceField(choices=[("LOCAL", "Local"), ("CANONICAL", "Canonical")], required=False)
    learning_outcomes = serializers.ListField(child=serializers.DictField(), required=False)
    contact_hours = serializers.SerializerMethodField()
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

    def get_contact_hours(self, obj):
        return _canonical_contact_hours(obj)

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
        for key in ("lecture", "lab", "tutorial", "practical", "other"):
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
        row = CourseCatalogProgram(
            site=site, organization_unit=organization,
            created_by=request.user, updated_by=request.user,
            image_asset=image_asset,
            **serializer.validated_data,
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

    def get(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        return Response(CourseCatalogProgramSerializer(row).data)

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

    def delete(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        raise serializers.ValidationError({
            "delete": ["Program deletion is prohibited. Archive the Program to preserve historical curriculum references."]
        })


class CourseCatalogProgramPreview(APIView):
    permission_classes = (IsAuthenticated,)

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
        row = CourseCatalogCourse(
            site=site, organization_unit=organization,
            created_by=request.user, updated_by=request.user,
            canonical_url=f"/academics/courses/{serializer.validated_data['slug']}",
            **serializer.validated_data,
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

    def delete(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        raise serializers.ValidationError({
            "delete": ["Canonical Course deletion is prohibited. Archive the Course to preserve published curriculum history."]
        })


class CourseCatalogCourseArchive(APIView):
    permission_classes = (IsAuthenticated,)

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

    def get(self, request, site_pk, course_id):
        site = _catalog_site(request, site_pk)
        course = get_object_or_404(CourseCatalogCourse, pk=course_id, site=site)
        allowed = _authorized_program_org_ids(request, site)
        if course.organization_unit_id not in allowed:
            raise PermissionDenied("The canonical Course is outside your Organization scope.")
        queryset = CourseCatalogCourseRelationship.objects.filter(course=course).select_related("related_course").order_by("kind", "related_course__code")
        return Response(CourseCatalogRelationshipSerializer(queryset, many=True).data)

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


class CurriculumTermInputSerializer(StrictFields, serializers.Serializer):
    title = serializers.CharField(max_length=128, allow_blank=False)
    position = serializers.IntegerField(min_value=1, max_value=100)
    assignments = CurriculumAssignmentInputSerializer(many=True, required=False, default=list)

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

    def validate_years(self, value):
        if len(value) > 50:
            raise serializers.ValidationError("A curriculum may contain at most 50 academic years.")
        if [year["position"] for year in value] != list(range(1, len(value) + 1)):
            raise serializers.ValidationError("Year positions must be consecutive and start at 1.")
        return value


def _curriculum_etag(curriculum):
    return f'"course-curriculum-{curriculum.pk}-r{curriculum.revision}"'


def _curriculum_totals(assignments):
    from decimal import Decimal

    total = Decimal("0.00")
    classification = {"CORE": Decimal("0.00"), "ELECTIVE": Decimal("0.00")}
    messages = []
    for assignment in assignments:
        if assignment.ects is None:
            messages.append(f"{assignment.course.code} has no Program-assigned ECTS value.")
            continue
        total += assignment.ects
        classification[assignment.classification] += assignment.ects
    if not assignments:
        messages.append("No Courses are assigned.")
    return {
        "total_ects": f"{total:.2f}",
        "classification_ects": {key: f"{value:.2f}" for key, value in classification.items()},
        "validation_messages": messages,
    }


def _curriculum_payload(curriculum):
    years = []
    total_terms = []
    semester_number = 0
    for year in curriculum.years.prefetch_related("terms__assignments__course").all():
        terms = []
        year_assignments = []
        for term in year.terms.all():
            assignments = list(term.assignments.all().order_by("position", "course__code"))
            year_assignments.extend(assignments)
            total_terms.append(assignments)
            term_payload = {
                "id": term.pk,
                "title": term.title,
                "position": term.position,
                "assignments": [
                    {
                        "id": row.pk,
                        "course_id": row.course_id,
                        "code": row.course.code,
                        "title": row.course.title,
                        "contact_hours": _canonical_contact_hours(row.course),
                        "ects": str(row.ects) if row.ects is not None else None,
                        "classification": row.classification,
                        "elective_group": row.elective_group,
                        "local_notes": row.local_notes,
                        "position": row.position,
                    }
                    for row in assignments
                ],
                **_curriculum_totals(assignments),
            }
            terms.append(term_payload)
        years.append({
            "id": year.pk,
            "title": year.title,
            "position": year.position,
            "terms": terms,
            **_curriculum_totals(year_assignments),
        })
    all_assignments = [assignment for assignments in total_terms for assignment in assignments]
    return {
        "id": curriculum.pk,
        "program": curriculum.program_id,
        "number": curriculum.number,
        "status": curriculum.status,
        "revision": curriculum.revision,
        "published_at": curriculum.published_at,
        "years": years,
        **_curriculum_totals(all_assignments),
    }


class CourseCatalogCurricula(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        if program.organization_unit_id not in _authorized_program_org_ids(request, site):
            raise PermissionDenied("The Program is outside your Organization scope.")
        rows = CourseCatalogCurriculumVersion.objects.filter(program=program).order_by("-number")
        return Response({"results": [_curriculum_payload(row) for row in rows]})

    def post(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        if request.data:
            raise serializers.ValidationError({"non_field_errors": ["Curriculum version creation does not accept a request body."]})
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
            curriculum = CourseCatalogCurriculumVersion.objects.create(
                program=program, number=number, created_by=request.user, updated_by=request.user,
            )
            record_event(
                action="COURSE_CATALOG_CURRICULUM_VERSION_CREATED",
                entity_type="sites.course_catalog_curriculum_version",
                entity_id=str(curriculum.pk),
                after=_curriculum_payload(curriculum),
                changed_fields=("program", "number", "status"),
            )
        return Response(_curriculum_payload(curriculum), status=201, headers={"ETag": _curriculum_etag(curriculum), "Cache-Control": "private, no-store"})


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

    def get(self, request, site_pk, program_id, curriculum_id):
        curriculum = self._get_authorized(request, site_pk, program_id, curriculum_id)
        return Response(
            _curriculum_payload(curriculum),
            headers={"ETag": _curriculum_etag(curriculum), "Cache-Control": "private, no-store"},
        )

    def patch(self, request, site_pk, program_id, curriculum_id):
        with transaction.atomic():
            curriculum = self._get_authorized(request, site_pk, program_id, curriculum_id, lock=True)
            require_if_match(request, _curriculum_etag(curriculum))
            if curriculum.status != CatalogRecordStatus.DRAFT:
                raise serializers.ValidationError({"status": ["Only draft curriculum versions can be edited."]})
            serializer = CurriculumDocumentInputSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            years_data = serializer.validated_data["years"]
            for year_data in years_data:
                for term_data in year_data["terms"]:
                    term_course_ids = [assignment["course_id"] for assignment in term_data["assignments"]]
                    if len(term_course_ids) != len(set(term_course_ids)):
                        raise serializers.ValidationError({"assignments": ["A Course can only appear once in a term."]})
            course_ids = {
                assignment["course_id"]
                for year in years_data for term in year["terms"] for assignment in term["assignments"]
            }
            courses = {
                course.pk: course
                for course in CourseCatalogCourse.objects.select_for_update().filter(
                    site=curriculum.program.site, pk__in=course_ids,
                )
            }
            if len(courses) != len(course_ids):
                raise serializers.ValidationError({"assignments": ["Choose Courses belonging to this Site."]})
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
                    for position, assignment_data in enumerate(term_data["assignments"], start=1):
                        course = courses[assignment_data["course_id"]]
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
                            elective_group=assignment_data.get("elective_group", ""),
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
            curriculum.save(update_fields=("revision", "updated_by", "updated_at"))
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

    def post(self, request, site_pk, program_id, curriculum_id):
        with transaction.atomic():
            site = _catalog_site(request, site_pk)
            program = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
            if program.organization_unit_id not in _authorized_program_org_ids(request, site):
                raise PermissionDenied("Only the authorized Program owner may publish curriculum versions.")
            curriculum = get_object_or_404(
                CourseCatalogCurriculumVersion.objects.select_for_update(),
                pk=curriculum_id, program=program,
            )
            require_if_match(request, _curriculum_etag(curriculum))
            if curriculum.status != CatalogRecordStatus.DRAFT:
                raise serializers.ValidationError({"status": ["Only draft curriculum versions can be published."]})
            if not curriculum.years.exists() or not curriculum.years.filter(terms__isnull=False).exists():
                raise serializers.ValidationError({"years": ["Add at least one academic year and term before publishing."]})
            assignments = CourseCatalogCurriculumAssignment.objects.filter(
                program=program, curriculum_version=curriculum.number,
                term__year__curriculum=curriculum,
            )
            if assignments.filter(ects__isnull=True).exists():
                raise serializers.ValidationError({"assignments": ["Every assigned Course needs Program-assigned ECTS before publishing."]})
            now = timezone.now()
            assignments.update(status=CatalogRecordStatus.PUBLISHED, published_at=now, updated_by=request.user)
            curriculum.status = CatalogRecordStatus.PUBLISHED
            curriculum.published_at = now
            curriculum.revision += 1
            curriculum.updated_by = request.user
            curriculum.save(update_fields=("status", "published_at", "revision", "updated_by", "updated_at"))
            record_event(
                action="COURSE_CATALOG_CURRICULUM_PUBLISHED",
                entity_type="sites.course_catalog_curriculum_version",
                entity_id=str(curriculum.pk),
                after=_curriculum_payload(curriculum),
                changed_fields=("status", "published_at", "revision"),
            )
        return Response(
            _curriculum_payload(curriculum),
            headers={"ETag": _curriculum_etag(curriculum), "Cache-Control": "private, no-store"},
        )


class PublicCourseCatalogCourseListSerializer(serializers.ModelSerializer):
    contact_hours = serializers.SerializerMethodField()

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

    def get_contact_hours(self, obj):
        return _canonical_contact_hours(obj)

    def get_learning_outcomes(self, obj):
        return [item for item in obj.learning_outcomes if isinstance(item, dict) and str(item.get("text") or "").strip()]

    def get_relationships(self, obj):
        rows = []
        for relationship in obj.course_relationships.select_related("related_course").all():
            if relationship.related_course.status == CatalogRecordStatus.ARCHIVED:
                label = f"{relationship.related_course.code} — Archived"
            else:
                label = relationship.related_course.code
            rows.append({
                "kind": relationship.kind,
                "course": relationship.related_course_id,
                "code": relationship.related_course.code,
                "title": relationship.related_course.title,
                "status": relationship.related_course.status,
                "label": label,
                "notes": relationship.notes,
            })
        return rows

    class Meta:
        model = CourseCatalogCourse
        fields = (
            "stable_id", "code", "slug", "title", "description", "syllabus",
            "learning_outcomes", "contact_hours", "locale", "status",
            "canonical_url", "relationships",
        )

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not str(data.get("syllabus") or "").strip():
            data.pop("syllabus", None)
        if not data.get("learning_outcomes"):
            data.pop("learning_outcomes", None)
        if not data.get("relationships"):
            data.pop("relationships", None)
        return data


class PublicCourseCatalogCourse(APIView):
    authentication_classes = ()
    permission_classes = ()

    def get(self, request, site_pk, slug):
        site = get_object_or_404(Site, pk=site_pk)
        if public_catalog_settings_payload(site) is None:
            raise serializers.ValidationError({"course_catalog": ["Course Catalog is disabled or private."]})
        course = get_object_or_404(
            CourseCatalogCourse,
            site=site,
            slug=slug,
            status=CatalogRecordStatus.PUBLISHED,
        )
        return Response(PublicCourseCatalogCourseSerializer(course).data)


class PublicCourseCatalogProgram(APIView):
    authentication_classes = ()
    permission_classes = ()

    def get(self, request, site_pk, slug):
        site = get_object_or_404(Site, pk=site_pk)
        if public_catalog_settings_payload(site) is None:
            raise serializers.ValidationError({"course_catalog": ["Course Catalog is disabled or private."]})
        row = CourseCatalogProgram.objects.filter(
            site=site, slug=slug,
            status=CatalogRecordStatus.PUBLISHED,
        ).first()
        if row:
            return Response(PublicCourseCatalogProgramSerializer(row).data)
        redirect = CourseCatalogProgramRedirect.objects.filter(site=site, old_slug=slug).select_related("program").first()
        if redirect and redirect.program.status == CatalogRecordStatus.PUBLISHED:
            response = HttpResponseRedirect(f"/academics/programs/{redirect.new_slug}")
            response.status_code = 308
            return response
        raise NotFound("Published Program or canonical redirect was not found.")
