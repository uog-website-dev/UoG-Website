from django.conf import settings
from django.db import models


class CatalogRecordStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PUBLISHED = "PUBLISHED", "Published"
    ARCHIVED = "ARCHIVED", "Archived"


class CourseCatalogProgram(models.Model):
    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="course_catalog_programs")
    organization_unit = models.ForeignKey("organizations.OrganizationUnit", on_delete=models.PROTECT, related_name="+")
    code = models.CharField(max_length=64)
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    academic_level = models.CharField(max_length=32)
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
