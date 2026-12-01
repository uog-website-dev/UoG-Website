"""Site-owned Job Notice Board configuration."""
from django.conf import settings
from django.db import models


class JobNoticeSort(models.TextChoices):
    CLOSING_SOONEST = "CLOSING_SOONEST", "Closing soonest"
    PUBLISHED_DESC = "PUBLISHED_DESC", "Newest published"
    TITLE_ASC = "TITLE_ASC", "Title (A–Z)"
    DEPARTMENT_ASC = "DEPARTMENT_ASC", "Department (A–Z)"


class JobNoticeArchiveVisibility(models.TextChoices):
    SHOW_CLOSED = "SHOW_CLOSED", "Show closed vacancies with badge"
    ARCHIVE_TAB = "ARCHIVE_TAB", "Separate archive tab"
    HIDE_CLOSED = "HIDE_CLOSED", "Hide closed vacancies publicly"


class SiteJobNoticeSettings(models.Model):
    """One typed Job Notice Board configuration per Site.

    College Sites always resolve organizational scope from the mapped
    Organization and its descendants. University Main may additionally aggregate
    published vacancies from child Sites that opted into public aggregation
    eligibility. Aggregation is strictly read-only and never grants cross-Site
    write access.
    """

    site = models.OneToOneField(
        "sites.Site",
        on_delete=models.CASCADE,
        related_name="job_notice_settings",
        primary_key=True,
    )
    page_size = models.PositiveIntegerField(default=20)
    default_sort = models.CharField(
        max_length=32,
        choices=JobNoticeSort.choices,
        default=JobNoticeSort.CLOSING_SOONEST,
    )
    archive_visibility = models.CharField(
        max_length=24,
        choices=JobNoticeArchiveVisibility.choices,
        default=JobNoticeArchiveVisibility.SHOW_CLOSED,
    )
    timezone = models.CharField(max_length=64, default="Africa/Addis_Ababa")
    public_list_path = models.CharField(max_length=2048, default="/jobs")
    public_aggregation_eligible = models.BooleanField(
        default=False,
        help_text=(
            "When true, University Main may aggregate this Site's published "
            "vacancies in read-only mode. Never grants cross-Site write access."
        ),
    )
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._original_site_id = instance.site_id
        return instance

    def clean(self):
        from apps.sites.jobs import validate_job_notice_settings

        validate_job_notice_settings(
            {field: getattr(self, field) for field in JOB_NOTICE_SETTINGS_FIELDS}
        )

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write
        from django.core.exceptions import ValidationError

        with hierarchy_write(), database_audit_context():
            if (
                not self._state.adding
                and getattr(self, "_original_site_id", self.site_id) != self.site_id
            ):
                raise ValidationError({"site": "Job Notice Board settings ownership cannot be reassigned."})
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])


JOB_NOTICE_SETTINGS_FIELDS = (
    "page_size",
    "default_sort",
    "archive_visibility",
    "timezone",
    "public_list_path",
    "public_aggregation_eligible",
)
