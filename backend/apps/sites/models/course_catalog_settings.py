from django.conf import settings
from django.db import models


def default_academic_levels():
    return ["UNDERGRADUATE", "POSTGRADUATE"]


class CourseCatalogVisibility(models.TextChoices):
    PUBLIC = "PUBLIC", "Public"
    PRIVATE = "PRIVATE", "Private"


class CourseCatalogDirectory(models.TextChoices):
    PROGRAMS = "PROGRAMS", "Programs"
    COURSES = "COURSES", "Courses"


class CourseCatalogAcademicLevel(models.TextChoices):
    UNDERGRADUATE = "UNDERGRADUATE", "Undergraduate"
    POSTGRADUATE = "POSTGRADUATE", "Postgraduate"
    CERTIFICATE = "CERTIFICATE", "Certificate"
    DIPLOMA = "DIPLOMA", "Diploma"
    BACHELORS = "BACHELORS", "Bachelors"
    MASTERS = "MASTERS", "Masters"
    PHD = "PHD", "PhD"


class SiteCourseCatalogSettings(models.Model):
    site = models.OneToOneField(
        "sites.Site", on_delete=models.CASCADE, related_name="course_catalog_settings", primary_key=True
    )
    page_size = models.PositiveIntegerField(default=20)
    directory_default = models.CharField(
        max_length=16, choices=CourseCatalogDirectory.choices, default=CourseCatalogDirectory.PROGRAMS
    )
    public_visibility = models.CharField(
        max_length=16, choices=CourseCatalogVisibility.choices, default=CourseCatalogVisibility.PUBLIC
    )
    public_list_path = models.CharField(max_length=2048, default="/academics")
    public_detail_path = models.CharField(max_length=2048, default="/academics")
    permitted_academic_levels = models.JSONField(default=default_academic_levels, blank=True)
    main_aggregate_enabled = models.BooleanField(default=False)
    public_aggregation_eligible = models.BooleanField(default=False)
    allow_program_without_current_curriculum = models.BooleanField(default=False)
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+", editable=False)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+", editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write
        with hierarchy_write(), database_audit_context():
            if not self._state.adding and getattr(self, "_original_site_id", self.site_id) != self.site_id:
                from django.core.exceptions import ValidationError
                raise ValidationError({"site": "Course Catalog settings ownership cannot be reassigned."})
            from apps.sites.course_catalog import validate_course_catalog_settings
            validate_course_catalog_settings({field: getattr(self, field) for field in COURSE_CATALOG_SETTINGS_FIELDS})
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])


COURSE_CATALOG_SETTINGS_FIELDS = (
    "page_size", "directory_default", "public_visibility", "public_list_path",
    "public_detail_path", "permitted_academic_levels", "main_aggregate_enabled",
    "public_aggregation_eligible", "allow_program_without_current_curriculum",
)
