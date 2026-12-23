"""Canonical Staff Directory professional profiles.

Profiles are stewarded by a home Site and Organization. They are not Keycloak
or HR accounts. Soft archive retains relationships and audit history.
"""
from __future__ import annotations

import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils.text import slugify


class StaffProfileStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PUBLISHED = "PUBLISHED", "Published"
    ARCHIVED = "ARCHIVED", "Archived"


class StaffProfileCategory(models.TextChoices):
    FACULTY = "FACULTY", "Faculty"
    ACADEMIC_STAFF = "ACADEMIC_STAFF", "Academic staff"
    ADMINISTRATIVE = "ADMINISTRATIVE", "Administrative"
    RESEARCH = "RESEARCH", "Research"
    OTHER = "OTHER", "Other"


DEFAULT_CONTACT_VISIBILITY = {
    "photo": True,
    "institutional_email": False,
    "office_phone": False,
    "office_location": True,
    "professional_website": True,
    "approved_external_links": True,
    "social_links": True,
}

CANONICAL_STAFF_PROFILE_FIELDS = (
    "institutional_identifier",
    "full_name",
    "display_name",
    "slug",
    "category",
    "professional_title",
    "steward_organization",
    "photo_asset",
    "photo_alt_text",
    "institutional_email",
    "office_phone",
    "office_location",
    "professional_website",
    "approved_external_links",
    "social_links",
    "contact_visibility",
    "biography",
    "teaching_interests",
    "responsibilities",
    "about_sections",
    "orcid",
    "google_scholar_url",
    "research_url",
)


class StaffProfile(models.Model):
    """One reusable professional profile. Stewardship is Site + Organization scoped."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    home_site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="staff_profiles",
        help_text="Site that stewards this canonical profile. Immutable.",
    )
    steward_organization = models.ForeignKey(
        "organizations.OrganizationUnit",
        on_delete=models.PROTECT,
        related_name="staff_profiles",
        help_text="Organization that owns stewardship of this profile.",
    )
    institutional_identifier = models.CharField(
        max_length=64,
        blank=True,
        default="",
        help_text="Authoritative institutional ID when available. Unique when set.",
    )
    full_name = models.CharField(max_length=255, blank=True, default="")
    display_name = models.CharField(max_length=255, blank=True, default="")
    slug = models.SlugField(max_length=255, blank=True, default="")
    category = models.CharField(
        max_length=32,
        choices=StaffProfileCategory.choices,
        default=StaffProfileCategory.OTHER,
    )
    professional_title = models.CharField(max_length=255, blank=True, default="")
    photo_asset = models.ForeignKey(
        "media.MediaAsset",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="staff_profile_photos",
        help_text="Site-owned Media Library image. Clearing the FK does not delete the asset.",
    )
    photo_alt_text = models.CharField(max_length=255, blank=True, default="")
    institutional_email = models.EmailField(blank=True, default="")
    office_phone = models.CharField(max_length=64, blank=True, default="")
    office_location = models.CharField(max_length=255, blank=True, default="")
    professional_website = models.CharField(max_length=2048, blank=True, default="")
    approved_external_links = models.JSONField(default=list, blank=True)
    social_links = models.JSONField(
        default=list,
        blank=True,
        help_text="Social media profiles as [{platform, url}]; one link per platform.",
    )
    contact_visibility = models.JSONField(
        default=dict,
        blank=True,
        help_text="Per-field public visibility flags for photo and contact details.",
    )
    biography = models.TextField(blank=True, default="")
    teaching_interests = models.TextField(blank=True, default="")
    responsibilities = models.TextField(blank=True, default="")
    about_sections = models.JSONField(
        default=list,
        blank=True,
        help_text="Optional titled About sections as [{title, body}].",
    )
    orcid = models.CharField(max_length=19, blank=True, default="")
    google_scholar_url = models.CharField(max_length=2048, blank=True, default="")
    research_url = models.CharField(max_length=2048, blank=True, default="")
    directory_sort_key = models.CharField(
        max_length=500,
        blank=True,
        default="",
        editable=False,
        help_text="Normalized public display name for alphabetical directory sorting.",
    )
    directory_letter = models.CharField(
        max_length=1,
        blank=True,
        default="",
        editable=False,
        help_text="Latin A–Z initial after honorific stripping; blank for non-Latin initials.",
    )
    status = models.CharField(
        max_length=12,
        choices=StaffProfileStatus.choices,
        default=StaffProfileStatus.DRAFT,
    )
    published_at = models.DateTimeField(null=True, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)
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
        ordering = ("full_name", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("slug",),
                condition=~models.Q(slug=""),
                name="staff_profile_slug_uniq",
            ),
            models.UniqueConstraint(
                fields=("institutional_identifier",),
                condition=~models.Q(institutional_identifier=""),
                name="staff_profile_institutional_id_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("home_site", "status"), name="staff_profile_site_status"),
            models.Index(fields=("steward_organization", "status"), name="staff_profile_org_status"),
            models.Index(fields=("full_name",), name="staff_profile_full_name"),
            models.Index(fields=("status", "directory_letter", "directory_sort_key"), name="staff_dir_letter_sort"),
            models.Index(fields=("directory_sort_key", "id"), name="staff_dir_sort_key"),
        ]

    def __str__(self):
        return self.display_name or self.full_name or str(self.pk)

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        names = set(field_names)
        if "home_site_id" in names or "home_site" in names:
            instance._original_home_site_id = instance.home_site_id
        return instance

    def clean(self):
        from apps.cms.staff_profile_domain import validate_staff_profile

        validate_staff_profile(self, require_publishable=False)

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            if (
                not self._state.adding
                and getattr(self, "_original_home_site_id", self.home_site_id) != self.home_site_id
            ):
                raise ValidationError({"home_site": "Staff profile stewardship Site cannot be reassigned."})
            if not self.slug and (self.display_name or self.full_name):
                self.slug = slugify(self.display_name or self.full_name)[:255]
            if not self.display_name and self.full_name:
                self.display_name = self.full_name
            from apps.cms.staff_directory_names import directory_keys_for_profile

            self.directory_sort_key, self.directory_letter = directory_keys_for_profile(
                display_name=self.display_name or "",
                full_name=self.full_name or "",
            )
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])
            self._original_home_site_id = self.home_site_id
