"""Staff research keywords, publications and profile associations."""
from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class StaffPublicationType(models.TextChoices):
    JOURNAL = "JOURNAL", "Journal article"
    CONFERENCE = "CONFERENCE", "Conference paper"
    BOOK = "BOOK", "Book"
    CHAPTER = "CHAPTER", "Book chapter"
    REPORT = "REPORT", "Report"
    THESIS = "THESIS", "Thesis"
    PREPRINT = "PREPRINT", "Preprint"
    OTHER = "OTHER", "Other"


class StaffResearchKeyword(models.Model):
    """Normalized research keyword reusable across Staff profiles."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    label = models.CharField(max_length=120)
    normalized = models.CharField(max_length=120, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("label", "id")

    def __str__(self):
        return self.label


class StaffProfileKeyword(models.Model):
    """Ordered keyword assignment on a Staff profile."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_profile = models.ForeignKey(
        "cms.StaffProfile", on_delete=models.CASCADE, related_name="keyword_links",
    )
    keyword = models.ForeignKey(
        StaffResearchKeyword, on_delete=models.CASCADE, related_name="profile_links",
    )
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("sort_order", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("staff_profile", "keyword"),
                name="staff_profile_keyword_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("staff_profile", "sort_order"), name="staff_kw_profile_order"),
        ]


class StaffPublication(models.Model):
    """Shareable scholarly publication record (manual entry; no auto ORCID sync)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    home_site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="staff_publications",
        help_text="Site that created/stewards this publication record.",
    )
    title = models.CharField(max_length=500)
    authors = models.CharField(max_length=1000, blank=True, default="")
    year = models.PositiveSmallIntegerField(null=True, blank=True)
    venue = models.CharField(max_length=500, blank=True, default="")
    doi = models.CharField(max_length=255, blank=True, default="")
    doi_normalized = models.CharField(max_length=255, blank=True, default="")
    url = models.CharField(max_length=2048, blank=True, default="")
    publication_type = models.CharField(
        max_length=32,
        choices=StaffPublicationType.choices,
        default=StaffPublicationType.OTHER,
    )
    description = models.TextField(blank=True, default="")
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+", editable=False,
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+", editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-year", "title", "id")
        indexes = [
            models.Index(fields=("home_site", "year"), name="staff_pub_site_year"),
            models.Index(fields=("doi_normalized",), name="staff_pub_doi_norm"),
        ]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])


class StaffPublicationAssociation(models.Model):
    """Many-to-many link between StaffProfile and StaffPublication with display order."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_profile = models.ForeignKey(
        "cms.StaffProfile", on_delete=models.CASCADE, related_name="publication_links",
    )
    publication = models.ForeignKey(
        StaffPublication, on_delete=models.CASCADE, related_name="staff_links",
    )
    sort_order = models.PositiveIntegerField(default=0)
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+", editable=False,
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+", editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("staff_profile", "publication"),
                name="staff_publication_assoc_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("staff_profile", "sort_order"), name="staff_pub_assoc_order"),
        ]

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])
