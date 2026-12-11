from django.conf import settings
import re
import uuid
from decimal import Decimal, InvalidOperation

from django.core.exceptions import ValidationError
from django.db import models
from urllib.parse import urlsplit


class CatalogRecordStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PUBLISHED = "PUBLISHED", "Published"
    ARCHIVED = "ARCHIVED", "Archived"


class CourseCatalogProgram(models.Model):
    class Stewardship(models.TextChoices):
        LOCAL = "LOCAL", "Local"
        CANONICAL = "CANONICAL", "Canonical"

    class DurationUnit(models.TextChoices):
        MONTHS = "MONTHS", "Months"
        SEMESTERS = "SEMESTERS", "Semesters"
        YEARS = "YEARS", "Years"

    stable_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="course_catalog_programs")
    organization_unit = models.ForeignKey("organizations.OrganizationUnit", on_delete=models.PROTECT, related_name="+")
    code = models.CharField(max_length=64)
    slug = models.SlugField(max_length=255)
    title = models.CharField(max_length=255)
    summary = models.TextField(blank=True, default="")
    description = models.TextField(blank=True)
    overview = models.TextField(blank=True, default="")
    objectives = models.TextField(blank=True, default="")
    learning_outcomes = models.JSONField(default=list, blank=True)
    admission_requirements = models.TextField(blank=True, default="")
    graduation_requirements = models.TextField(blank=True, default="")
    career_opportunities = models.TextField(blank=True, default="")
    delivery_language = models.CharField(max_length=128, blank=True, default="")
    academic_contact = models.JSONField(default=dict, blank=True)
    admission_notes = models.TextField(blank=True, default="")
    external_references = models.JSONField(default=list, blank=True)
    academic_level = models.CharField(max_length=32)
    degree_award = models.CharField(max_length=255, blank=True, default="")
    duration_unit = models.CharField(max_length=16, choices=DurationUnit.choices, blank=True, default="")
    duration_value = models.PositiveSmallIntegerField(null=True, blank=True)
    study_modes = models.JSONField(default=list, blank=True)
    contacts = models.JSONField(default=list, blank=True)
    image_asset = models.ForeignKey(
        "media.MediaAsset", null=True, blank=True, on_delete=models.PROTECT,
        related_name="course_catalog_program_images",
    )
    stewardship = models.CharField(max_length=16, choices=Stewardship.choices, default=Stewardship.LOCAL)
    canonical_url = models.CharField(max_length=2048, blank=True, default="")
    locale = models.CharField(max_length=16, default="en")
    status = models.CharField(max_length=16, choices=CatalogRecordStatus.choices, default=CatalogRecordStatus.DRAFT)
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("code",)
        constraints = [
            models.UniqueConstraint(fields=("site", "code", "locale"), name="course_catalog_program_site_code_locale_uniq"),
            models.UniqueConstraint(fields=("organization_unit", "code", "locale"), name="course_catalog_program_org_code_locale_uniq"),
            models.UniqueConstraint(fields=("site", "slug", "locale"), name="course_catalog_program_site_slug_locale_uniq"),
            models.CheckConstraint(condition=models.Q(code__regex=r"\A[A-Z][A-Z0-9_-]{0,63}\Z"), name="course_catalog_program_code"),
            models.CheckConstraint(condition=~models.Q(title__regex=r"^\s*$"), name="course_catalog_program_title"),
        ]

    def clean(self):
        super().clean()
        from apps.cms.blocks import sanitize_rich_text
        for field in (
            "overview", "objectives", "admission_requirements",
            "graduation_requirements", "career_opportunities", "admission_notes",
        ):
            value = getattr(self, field, "")
            if not isinstance(value, str):
                raise ValidationError({field: "Rich text must be a string."})
            setattr(self, field, sanitize_rich_text(value))
        if not isinstance(self.learning_outcomes, list):
            raise ValidationError({"learning_outcomes": "Learning outcomes must be an ordered list."})
        normalized_outcomes = []
        for index, outcome in enumerate(self.learning_outcomes):
            if not isinstance(outcome, dict):
                raise ValidationError({"learning_outcomes": f"Outcome #{index + 1} must be an object."})
            text = outcome.get("text")
            if not isinstance(text, str) or not text.strip():
                raise ValidationError({"learning_outcomes": f"Outcome #{index + 1} needs text."})
            normalized_outcomes.append({
                "id": str(outcome.get("id") or index + 1),
                "text": sanitize_rich_text(text),
                "order": index,
            })
        self.learning_outcomes = normalized_outcomes
        if not isinstance(self.academic_contact, dict):
            raise ValidationError({"academic_contact": "Academic contact must be an object."})
        if not isinstance(self.external_references, list):
            raise ValidationError({"external_references": "External references must be a list."})
        normalized_refs = []
        for index, reference in enumerate(self.external_references):
            if not isinstance(reference, dict):
                raise ValidationError({"external_references": f"Reference #{index + 1} must be an object."})
            label = str(reference.get("label") or "").strip()
            url = str(reference.get("url") or "").strip()
            parsed = urlsplit(url)
            if not label or parsed.scheme not in {"http", "https"} or not parsed.netloc:
                raise ValidationError({"external_references": f"Reference #{index + 1} needs a label and valid http(s) URL."})
            normalized_refs.append({"label": label, "url": url})
        self.external_references = normalized_refs
        if isinstance(self.code, str):
            self.code = self.code.strip().upper()
        if not re.fullmatch(r"[A-Z][A-Z0-9_-]{0,63}", self.code or ""):
            raise ValidationError({"code": "Use a stable uppercase code beginning with a letter."})
        if not (self.title or "").strip():
            raise ValidationError({"title": "Program title is required."})
        if not (self.slug or "").strip():
            raise ValidationError({"slug": "Program slug is required."})
        if not (self.academic_level or "").strip():
            raise ValidationError({"academic_level": "Academic level is required."})
        if not self.organization_unit_id:
            raise ValidationError({"organization_unit": "Owning Organization is required."})
        if (self.duration_value is not None and self.duration_value < 1):
            raise ValidationError({"duration_value": "Duration value must be at least 1."})
        if bool(self.duration_value) != bool(self.duration_unit):
            raise ValidationError({"duration_unit": "Duration unit and value must be provided together."})
        if not isinstance(self.study_modes, list) or not isinstance(self.contacts, list):
            raise ValidationError({"study_modes": "Study modes and contacts must be lists."})
        if self.image_asset_id:
            from apps.media.models import MediaAsset
            asset = MediaAsset.objects.filter(
                pk=self.image_asset_id, site_id=self.site_id,
                status=MediaAsset.Status.READY, deleted_at__isnull=True,
                detected_mime__startswith="image/",
            ).first()
            if not asset:
                raise ValidationError({"image_asset": "Choose a ready image uploaded to this Site."})

    def delete(self, *args, **kwargs):
        raise ValidationError("Program records cannot be deleted. Archive the Program to preserve historical references.")

class CourseCatalogProgramRedirect(models.Model):
    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="course_catalog_redirects")
    program = models.ForeignKey(CourseCatalogProgram, on_delete=models.PROTECT, related_name="slug_redirects")
    old_slug = models.SlugField(max_length=255)
    new_slug = models.SlugField(max_length=255)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("site", "old_slug"), name="course_catalog_redirect_old_slug_uniq"),
        ]


class CourseCatalogCourse(models.Model):
    class Stewardship(models.TextChoices):
        LOCAL = "LOCAL", "Local"
        CANONICAL = "CANONICAL", "Canonical"

    stable_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="course_catalog_courses")
    organization_unit = models.ForeignKey("organizations.OrganizationUnit", on_delete=models.PROTECT, related_name="+")
    code = models.CharField(max_length=64)
    slug = models.SlugField(max_length=255)
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    locale = models.CharField(max_length=16, default="en")
    status = models.CharField(max_length=16, choices=CatalogRecordStatus.choices, default=CatalogRecordStatus.DRAFT)
    stewardship = models.CharField(max_length=16, choices=Stewardship.choices, default=Stewardship.CANONICAL)
    canonical_url = models.CharField(max_length=2048, blank=True, default="")
    syllabus = models.TextField(blank=True, default="")
    learning_outcomes = models.JSONField(default=list, blank=True)
    contact_hours = models.JSONField(default=dict, blank=True)
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("code",)
        constraints = [
            models.UniqueConstraint(fields=("site", "code", "locale"), name="course_catalog_course_site_code_locale_uniq"),
            models.UniqueConstraint(fields=("organization_unit", "code", "locale"), name="course_catalog_course_org_code_locale_uniq"),
            models.UniqueConstraint(fields=("site", "slug", "locale"), name="course_catalog_course_site_slug_locale_uniq"),
            models.CheckConstraint(condition=models.Q(code__regex=r"\A[A-Z][A-Z0-9_-]{0,63}\Z"), name="course_catalog_course_code"),
            models.CheckConstraint(condition=~models.Q(title__regex=r"^\s*$"), name="course_catalog_course_title"),
        ]

    def clean(self):
        super().clean()
        if not isinstance(self.syllabus, str):
            raise ValidationError({"syllabus": "Syllabus rich text must be a string."})
        from apps.cms.blocks import sanitize_rich_text
        self.syllabus = sanitize_rich_text(self.syllabus)
        if not isinstance(self.learning_outcomes, list):
            raise ValidationError({"learning_outcomes": "Learning outcomes must be an ordered list."})
        outcomes = []
        for index, outcome in enumerate(self.learning_outcomes):
            if not isinstance(outcome, dict) or not str(outcome.get("text") or "").strip():
                raise ValidationError({"learning_outcomes": f"Outcome #{index + 1} needs text."})
            outcomes.append({
                "id": str(outcome.get("id") or index + 1),
                "text": sanitize_rich_text(str(outcome["text"])),
                "order": index,
            })
        self.learning_outcomes = outcomes
        if not isinstance(self.contact_hours, dict):
            raise ValidationError({"contact_hours": "Contact hours must be an object."})
        normalized_hours = {}
        for key in ("lecture", "lab", "tutorial", "practical", "other"):
            value = self.contact_hours.get(key, 0)
            if isinstance(value, bool) or not isinstance(value, (int, float)) or value < 0:
                raise ValidationError({"contact_hours": f"{key.title()} contact hours must be a nonnegative number."})
            normalized_hours[key] = value
        self.contact_hours = normalized_hours
        if isinstance(self.code, str):
            self.code = self.code.strip().upper()
        if not re.fullmatch(r"[A-Z][A-Z0-9_-]{0,63}", self.code or ""):
            raise ValidationError({"code": "Use a stable uppercase course code beginning with a letter."})
        if not (self.title or "").strip():
            raise ValidationError({"title": "Course title is required."})
        if not (self.slug or "").strip():
            raise ValidationError({"slug": "Course slug is required."})
        if not self.organization_unit_id:
            raise ValidationError({"organization_unit": "Owning Organization is required."})
        if self.organization_unit_id and self.site_id:
            if not self.organization_unit_id == self.site.organization_unit_id:
                from apps.authorization.access import organization_ids_in_scope
                if self.organization_unit_id not in set(organization_ids_in_scope(self.site.organization_unit_id)):
                    raise ValidationError({"organization_unit": "Choose an Organization owned by this Site or one of its descendants."})

    def delete(self, *args, **kwargs):
        raise ValidationError("Canonical Courses cannot be deleted. Archive the Course to preserve historical curriculum references.")


class CourseCatalogCourseRelationship(models.Model):
    class Kind(models.TextChoices):
        PREREQUISITE = "PREREQUISITE", "Prerequisite"
        COREQUISITE = "COREQUISITE", "Corequisite"

    course = models.ForeignKey(CourseCatalogCourse, on_delete=models.PROTECT, related_name="course_relationships")
    related_course = models.ForeignKey(CourseCatalogCourse, on_delete=models.PROTECT, related_name="reverse_course_relationships")
    kind = models.CharField(max_length=16, choices=Kind.choices)
    notes = models.CharField(max_length=1000, blank=True, default="")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("kind", "related_course__code")
        constraints = [
            models.UniqueConstraint(
                fields=("course", "related_course", "kind"),
                name="course_catalog_course_relationship_uniq",
            ),
            models.CheckConstraint(
                condition=~models.Q(course=models.F("related_course")),
                name="course_catalog_relationship_not_self",
            ),
            models.CheckConstraint(
                condition=models.Q(kind__in=["PREREQUISITE", "COREQUISITE"]),
                name="course_catalog_relationship_kind",
            ),
        ]

    def clean(self):
        super().clean()
        if self.course_id and self.related_course_id and self.course_id == self.related_course_id:
            raise ValidationError({"related_course": "A Course cannot be its own prerequisite or corequisite."})
        if self.course_id and self.related_course_id:
            if self.course.site_id != self.related_course.site_id:
                raise ValidationError({"related_course": "Relationships must reference canonical Courses in the same Site."})
        if self.kind == self.Kind.PREREQUISITE:
            self._reject_prerequisite_cycle()

    def _reject_prerequisite_cycle(self):
        if not self.course_id or not self.related_course_id:
            return
        graph = {}
        for relationship in type(self).objects.filter(kind=self.Kind.PREREQUISITE).select_related("course", "related_course"):
            graph.setdefault(relationship.course_id, set()).add(relationship.related_course_id)
        graph.setdefault(self.course_id, set()).add(self.related_course_id)
        # Detect whether the new edge creates a cycle by searching from related Course back to course.
        stack = [self.related_course_id]
        seen = set()
        while stack:
            current = stack.pop()
            if current == self.course_id:
                raise ValidationError({"related_course": "Circular prerequisite relationships are not allowed."})
            if current in seen:
                continue
            seen.add(current)
            stack.extend(graph.get(current, set()))


class CourseCatalogResourceType(models.TextChoices):
    BROCHURE = "BROCHURE", "Brochure"
    CURRICULUM = "CURRICULUM", "Curriculum"
    SYLLABUS = "SYLLABUS", "Syllabus"
    COURSE_OUTLINE = "COURSE_OUTLINE", "Course outline"
    ACADEMIC_RESOURCE = "ACADEMIC_RESOURCE", "Academic resource"


class CourseCatalogResourceVisibility(models.TextChoices):
    PUBLIC = "PUBLIC", "Public"
    RESTRICTED = "RESTRICTED", "Restricted"


class CourseCatalogResource(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="+")
    document = models.ForeignKey(
        "cms.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    document_id_snapshot = models.UUIDField(null=True, blank=True, editable=False)
    title = models.CharField(max_length=255, blank=True, default="")
    description = models.TextField(blank=True, default="")
    resource_type = models.CharField(
        max_length=32,
        choices=CourseCatalogResourceType.choices,
        default=CourseCatalogResourceType.ACADEMIC_RESOURCE,
    )
    visibility = models.CharField(
        max_length=16,
        choices=CourseCatalogResourceVisibility.choices,
        default=CourseCatalogResourceVisibility.RESTRICTED,
    )
    position = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if self.document_id:
            self.document_id_snapshot = self.document_id
        self.full_clean(exclude=("created_by", "updated_by"))
        return super().save(*args, **kwargs)


class CourseCatalogProgramResource(CourseCatalogResource):
    program = models.ForeignKey(
        CourseCatalogProgram, on_delete=models.CASCADE, related_name="academic_resources",
    )

    class Meta:
        ordering = ("position", "created_at", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("program", "document"),
                condition=models.Q(document__isnull=False),
                name="course_catalog_program_resource_doc_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(position__gte=0),
                name="course_catalog_program_resource_position",
            ),
        ]
        indexes = [
            models.Index(fields=("site", "program", "position"), name="course_catalog_program_res_idx"),
        ]

    def clean(self):
        super().clean()
        if self.program_id and self.program.site_id != self.site_id:
            raise ValidationError({"program": "Resource and Program must belong to the same Site."})


class CourseCatalogCourseResource(CourseCatalogResource):
    course = models.ForeignKey(
        CourseCatalogCourse, on_delete=models.CASCADE, related_name="academic_resources",
    )

    class Meta:
        ordering = ("position", "created_at", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("course", "document"),
                condition=models.Q(document__isnull=False),
                name="course_catalog_course_resource_doc_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(position__gte=0),
                name="course_catalog_course_resource_position",
            ),
        ]
        indexes = [
            models.Index(fields=("site", "course", "position"), name="course_catalog_course_res_idx"),
        ]

    def clean(self):
        super().clean()
        if self.course_id and self.course.site_id != self.site_id:
            raise ValidationError({"course": "Resource and Course must belong to the same Site."})


class CourseCatalogCurriculumVersion(models.Model):
    class EctsMismatchPolicy(models.TextChoices):
        BLOCK = "BLOCK", "Block publication"
        WARN = "WARN", "Warn and allow publication"

    program = models.ForeignKey(
        CourseCatalogProgram, on_delete=models.PROTECT, related_name="curriculum_versions",
    )
    stable_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    number = models.PositiveIntegerField()
    label = models.CharField(max_length=128, blank=True, default="")
    effective_academic_year = models.CharField(max_length=32, blank=True, default="")
    based_on = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="cloned_versions",
    )
    status = models.CharField(max_length=16, choices=CatalogRecordStatus.choices, default=CatalogRecordStatus.DRAFT)
    is_current = models.BooleanField(default=False)
    revision = models.PositiveIntegerField(default=1)
    target_ects = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    ects_tolerance = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal("0.00"))
    ects_mismatch_policy = models.CharField(
        max_length=8, choices=EctsMismatchPolicy.choices, default=EctsMismatchPolicy.BLOCK,
    )
    published_at = models.DateTimeField(null=True, blank=True, editable=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-number",)
        constraints = [
            models.UniqueConstraint(fields=("program", "number"), name="course_catalog_curriculum_version_uniq"),
            models.UniqueConstraint(
                fields=("program",), condition=models.Q(is_current=True),
                name="course_catalog_curriculum_one_current",
            ),
            models.CheckConstraint(
                condition=models.Q(is_current=False) | models.Q(status=CatalogRecordStatus.PUBLISHED),
                name="course_catalog_current_must_be_published",
            ),
            models.CheckConstraint(condition=models.Q(number__gte=1), name="course_catalog_curriculum_version_number"),
            models.CheckConstraint(condition=models.Q(revision__gte=1), name="course_catalog_curriculum_revision"),
            models.CheckConstraint(condition=models.Q(target_ects__isnull=True) | models.Q(target_ects__gt=0), name="course_catalog_curriculum_target_ects_positive"),
            models.CheckConstraint(condition=models.Q(ects_tolerance__gte=0), name="course_catalog_curriculum_ects_tolerance_nonnegative"),
        ]

    def clean(self):
        super().clean()
        if self.is_current and self.status != CatalogRecordStatus.PUBLISHED:
            raise ValidationError({"is_current": "Only a published curriculum version can be current."})
        if self.status == CatalogRecordStatus.PUBLISHED and not self.effective_academic_year.strip():
            raise ValidationError({"effective_academic_year": "Published curricula need an effective academic year."})
        if self.target_ects is not None and self.target_ects <= 0:
            raise ValidationError({"target_ects": "Program target ECTS must be greater than zero."})
        if self.ects_tolerance < 0:
            raise ValidationError({"ects_tolerance": "ECTS tolerance cannot be negative."})

    def save(self, *args, **kwargs):
        if self.pk:
            previous = type(self).objects.filter(pk=self.pk).values("status").first()
            if previous and previous["status"] == CatalogRecordStatus.PUBLISHED:
                raise ValidationError("Published curriculum versions cannot be changed in place. Create a new draft version.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError("Published curriculum versions cannot be deleted.")
        return super().delete(*args, **kwargs)


class CourseCatalogCurriculumYear(models.Model):
    curriculum = models.ForeignKey(
        CourseCatalogCurriculumVersion, on_delete=models.CASCADE, related_name="years",
    )
    title = models.CharField(max_length=128)
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ("position", "pk")
        constraints = [
            models.UniqueConstraint(fields=("curriculum", "position"), name="course_catalog_curriculum_year_position_uniq"),
            models.CheckConstraint(condition=models.Q(position__gte=1), name="course_catalog_curriculum_year_position"),
        ]

    def save(self, *args, **kwargs):
        if self.curriculum.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError("Published curriculum years cannot be changed in place.")
        return super().save(*args, **kwargs)


class CourseCatalogCurriculumTerm(models.Model):
    year = models.ForeignKey(CourseCatalogCurriculumYear, on_delete=models.CASCADE, related_name="terms")
    title = models.CharField(max_length=128)
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ("position", "pk")
        constraints = [
            models.UniqueConstraint(fields=("year", "position"), name="course_catalog_curriculum_term_position_uniq"),
            models.CheckConstraint(condition=models.Q(position__gte=1), name="course_catalog_curriculum_term_position"),
        ]

    def save(self, *args, **kwargs):
        if self.year.curriculum.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError("Published curriculum terms cannot be changed in place.")
        return super().save(*args, **kwargs)


class CourseCatalogElectiveGroup(models.Model):
    curriculum = models.ForeignKey(
        CourseCatalogCurriculumVersion, on_delete=models.CASCADE, related_name="elective_groups",
    )
    term = models.ForeignKey(
        CourseCatalogCurriculumTerm, on_delete=models.CASCADE, related_name="elective_groups",
    )
    name = models.CharField(max_length=64)
    eligible_courses = models.ManyToManyField(
        "sites.CourseCatalogCourse", related_name="curriculum_elective_groups",
    )
    required_selection_count = models.PositiveSmallIntegerField(null=True, blank=True)
    required_ects = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)

    class Meta:
        ordering = ("name", "pk")
        constraints = [
            models.UniqueConstraint(fields=("term", "name"), name="course_catalog_elective_group_term_name_uniq"),
            models.CheckConstraint(
                condition=models.Q(required_selection_count__isnull=True) | models.Q(required_selection_count__gte=1),
                name="course_catalog_elective_group_selection_positive",
            ),
            models.CheckConstraint(
                condition=models.Q(required_ects__isnull=True) | models.Q(required_ects__gt=0),
                name="course_catalog_elective_group_ects_positive",
            ),
        ]

    def clean(self):
        super().clean()
        if self.curriculum_id and self.term_id and self.term.year.curriculum_id != self.curriculum_id:
            raise ValidationError({"term": "Elective group term must belong to its curriculum version."})
        if self.required_selection_count is None and self.required_ects is None:
            raise ValidationError({
                "required_selection_count": "Configure a required selection count, required ECTS, or both.",
            })
        if self.required_selection_count is not None and self.required_selection_count < 1:
            raise ValidationError({"required_selection_count": "Required selections must be at least one."})
        if self.required_ects is not None and self.required_ects <= 0:
            raise ValidationError({"required_ects": "Required ECTS must be greater than zero."})
        if self.curriculum_id and self.curriculum.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError("Published curriculum elective groups cannot be changed in place.")

    def save(self, *args, **kwargs):
        if self.curriculum_id and self.curriculum.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError("Published curriculum elective groups cannot be changed in place.")
        self.full_clean()
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.curriculum.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError("Published curriculum elective groups cannot be deleted.")
        return super().delete(*args, **kwargs)


class CourseCatalogCurriculumAssignment(models.Model):
    class Classification(models.TextChoices):
        CORE = "CORE", "Core"
        ELECTIVE = "ELECTIVE", "Elective"

    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="course_catalog_assignments")
    program = models.ForeignKey(CourseCatalogProgram, on_delete=models.PROTECT, related_name="curriculum_assignments")
    course = models.ForeignKey(CourseCatalogCourse, on_delete=models.PROTECT, related_name="program_assignments")
    term = models.ForeignKey(
        CourseCatalogCurriculumTerm, on_delete=models.PROTECT, null=True, blank=True,
        related_name="assignments",
    )
    position = models.PositiveSmallIntegerField(default=1)
    classification = models.CharField(max_length=16, choices=Classification.choices, default=Classification.CORE)
    semester = models.PositiveSmallIntegerField(null=True, blank=True)
    elective_group = models.CharField(max_length=64, blank=True, default="")
    elective_group_definition = models.ForeignKey(
        CourseCatalogElectiveGroup, on_delete=models.PROTECT, null=True, blank=True,
        related_name="assignments",
    )
    curriculum_version = models.PositiveIntegerField(default=1)
    ects = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    repeat_allowed = models.BooleanField(default=False)
    local_notes = models.TextField(blank=True, default="")
    published_at = models.DateTimeField(null=True, blank=True, editable=False)
    status = models.CharField(max_length=16, choices=CatalogRecordStatus.choices, default=CatalogRecordStatus.DRAFT)
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("semester", "course__code")
        constraints = [
            models.UniqueConstraint(
                fields=("program", "curriculum_version", "course", "semester", "elective_group"),
                condition=models.Q(repeat_allowed=False),
                name="course_catalog_assignment_placement_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(curriculum_version__gte=1),
                name="course_catalog_assignment_version",
            ),
        ]

    def clean(self):
        super().clean()
        if self.program_id and self.course_id:
            if self.program.site_id != self.site_id or self.course.site_id != self.site_id:
                raise ValidationError({"course": "Program and Course assignments must stay within the same Site."})
            if self.course.status == CatalogRecordStatus.ARCHIVED:
                raise ValidationError({"course": "Archived Courses cannot be newly assigned. Existing published history remains readable."})
            if self.program.status == CatalogRecordStatus.ARCHIVED:
                raise ValidationError({"program": "Archived Programs cannot receive new curriculum assignments."})
        if self.term_id and self.program_id:
            if self.term.year.curriculum.program_id != self.program_id:
                raise ValidationError({"term": "Choose a term from this Program's curriculum."})
            if self.curriculum_version != self.term.year.curriculum.number:
                raise ValidationError({"curriculum_version": "Assignment version must match the selected curriculum."})
        if self.elective_group_definition_id and self.term_id:
            if self.elective_group_definition.term_id != self.term_id:
                raise ValidationError({"elective_group": "Elective group must belong to the assignment term."})
            if self.elective_group_definition.curriculum.program_id != self.program_id:
                raise ValidationError({"elective_group": "Elective group must belong to the assignment Program."})
            if self.elective_group_definition.curriculum.number != self.curriculum_version:
                raise ValidationError({"elective_group": "Elective group must belong to the assignment curriculum version."})
        curriculum = CourseCatalogCurriculumVersion.objects.filter(
            program_id=self.program_id, number=self.curriculum_version,
        ).first()
        if curriculum and curriculum.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError({"curriculum_version": "Published curriculum versions cannot receive assignments."})
        if curriculum and self.term_id is None:
            raise ValidationError({"term": "Choose a term in the selected curriculum version."})
        if self.ects is not None:
            try:
                ects = Decimal(str(self.ects))
            except (InvalidOperation, TypeError, ValueError):
                raise ValidationError({"ects": "ECTS must be a decimal number."})
            if ects < Decimal("0") or ects > Decimal("120"):
                raise ValidationError({"ects": "ECTS must be between 0 and 120."})
            if ects.as_tuple().exponent < -2:
                raise ValidationError({"ects": "ECTS supports at most two decimal places."})
        if self.curriculum_version < 1:
            raise ValidationError({"curriculum_version": "Curriculum version must be at least 1."})

    def save(self, *args, **kwargs):
        if self.pk:
            previous = type(self).objects.filter(pk=self.pk).values("status").first()
            if previous and previous["status"] == CatalogRecordStatus.PUBLISHED:
                raise ValidationError("Published curriculum assignments cannot be changed in place. Create a new curriculum version.")
        self.full_clean(exclude={"created_by", "updated_by"})
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.status == CatalogRecordStatus.PUBLISHED:
            raise ValidationError("Published curriculum assignments cannot be deleted.")
        return super().delete(*args, **kwargs)
