from django.conf import settings
import re
import uuid

from django.core.exceptions import ValidationError
from django.db import models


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
    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="course_catalog_courses")
    organization_unit = models.ForeignKey("organizations.OrganizationUnit", on_delete=models.PROTECT, related_name="+")
    program = models.ForeignKey(CourseCatalogProgram, on_delete=models.PROTECT, related_name="courses")
    code = models.CharField(max_length=64)
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    academic_level = models.CharField(max_length=32)
    credits = models.PositiveSmallIntegerField(default=3)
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
            models.UniqueConstraint(fields=("site", "code", "locale"), name="course_catalog_course_site_code_locale_uniq"),
        ]
