"""Structured Job Vacancy notices and immutable revision history.

Vacancies are owned by exactly one Site and assigned to an Organization unit
inside that Site's allowed Organization subtree. Soft archiving retains records
and immutable revision history while removing them from current listings.
"""
from __future__ import annotations

import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.functions import Lower


class VacancyStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PUBLISHED = "PUBLISHED", "Published"
    CLOSED = "CLOSED", "Closed"
    ARCHIVED = "ARCHIVED", "Archived"


class VacancyEmploymentCategory(models.TextChoices):
    ACADEMIC = "ACADEMIC", "Academic"
    ADMINISTRATIVE = "ADMINISTRATIVE", "Administrative"
    TECHNICAL = "TECHNICAL", "Technical"
    RESEARCH = "RESEARCH", "Research"
    CLINICAL = "CLINICAL", "Clinical"
    SUPPORT = "SUPPORT", "Support"
    OTHER = "OTHER", "Other"


class VacancyEmploymentType(models.TextChoices):
    FULL_TIME = "FULL_TIME", "Full-time"
    PART_TIME = "PART_TIME", "Part-time"
    CONTRACT = "CONTRACT", "Contract"
    TEMPORARY = "TEMPORARY", "Temporary"
    VISITING = "VISITING", "Visiting"
    INTERNSHIP = "INTERNSHIP", "Internship"
    OTHER = "OTHER", "Other"


class VacancyRevisionEvent(models.TextChoices):
    CREATED = "CREATED", "Created"
    UPDATED = "UPDATED", "Updated"
    DUPLICATED = "DUPLICATED", "Duplicated"
    PUBLISHED = "PUBLISHED", "Published"
    UNPUBLISHED = "UNPUBLISHED", "Unpublished"
    ARCHIVED = "ARCHIVED", "Archived"
    RESTORED = "RESTORED", "Restored"


VACANCY_MATERIAL_FIELDS = (
    "organization_id",
    "reference_number",
    "title",
    "slug",
    "summary",
    "description",
    "duties",
    "requirements",
    "positions_count",
    "location",
    "employment_category",
    "employment_type",
    "opens_at",
    "closes_at",
    "status",
)


class Vacancy(models.Model):
    """One Site-owned structured job vacancy notice."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancies",
        help_text="Owning Site. Immutable after creation.",
    )
    organization = models.ForeignKey(
        "organizations.OrganizationUnit",
        on_delete=models.PROTECT,
        related_name="vacancies",
        help_text="Hiring Organization unit within the owning Site's subtree.",
    )
    reference_number = models.CharField(
        max_length=80,
        help_text="Vacancy reference code. Unique case-insensitively within the owning Site.",
    )
    title = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255)
    summary = models.CharField(max_length=600, blank=True, default="")
    description = models.TextField(blank=True, default="")
    duties = models.TextField(blank=True, default="")
    requirements = models.TextField(blank=True, default="")
    positions_count = models.PositiveIntegerField(default=1)
    location = models.CharField(max_length=255, blank=True, default="")
    employment_category = models.CharField(
        max_length=32,
        choices=VacancyEmploymentCategory.choices,
        default=VacancyEmploymentCategory.ACADEMIC,
    )
    employment_type = models.CharField(
        max_length=32,
        choices=VacancyEmploymentType.choices,
        default=VacancyEmploymentType.FULL_TIME,
    )
    opens_at = models.DateTimeField(null=True, blank=True)
    closes_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(
        max_length=16,
        choices=VacancyStatus.choices,
        default=VacancyStatus.DRAFT,
    )
    published_at = models.DateTimeField(null=True, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    duplicated_from = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="duplicates",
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

    class Meta:
        ordering = ("-updated_at", "id")
        constraints = [
            models.UniqueConstraint(
                Lower("reference_number"),
                "site",
                name="cms_vacancy_site_ref_ci_uniq",
            ),
            models.UniqueConstraint(
                fields=("site", "slug"),
                name="cms_vacancy_site_slug_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("site", "status", "closes_at"), name="cms_vac_site_status_close"),
            models.Index(fields=("site", "organization", "status"), name="cms_vac_site_org_status"),
        ]

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._original_site_id = instance.site_id
        return instance

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            if (
                not self._state.adding
                and getattr(self, "_original_site_id", self.site_id) != self.site_id
            ):
                raise ValidationError({"site": ["Vacancy Site ownership is immutable."]})
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])

    def __str__(self) -> str:
        return f"{self.reference_number} — {self.title}"


class VacancyRevision(models.Model):
    """Append-only immutable history of material Vacancy edits and lifecycle events."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    vacancy = models.ForeignKey(
        Vacancy,
        on_delete=models.CASCADE,
        related_name="revisions",
    )
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancy_revisions",
    )
    version = models.PositiveIntegerField()
    event_type = models.CharField(
        max_length=32,
        choices=VacancyRevisionEvent.choices,
    )
    status = models.CharField(
        max_length=16,
        choices=VacancyStatus.choices,
    )
    changed_fields = models.JSONField(default=list, blank=True)
    snapshot = models.JSONField(default=dict, blank=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-version", "-created_at", "id")
        indexes = [
            models.Index(fields=("vacancy", "-version"), name="cms_vacrev_vac_ver"),
            models.Index(fields=("site", "-created_at"), name="cms_vacrev_site_created"),
        ]

    def __str__(self) -> str:
        return f"{self.vacancy_id} v{self.version} ({self.event_type})"
