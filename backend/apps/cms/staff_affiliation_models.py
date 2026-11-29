"""Staff Organization affiliations linking canonical profiles to institutional units."""
from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class StaffAffiliationType(models.TextChoices):
    PRIMARY_APPOINTMENT = "PRIMARY_APPOINTMENT", "Primary appointment"
    JOINT = "JOINT", "Joint"
    SECONDARY = "SECONDARY", "Secondary"
    VISITING = "VISITING", "Visiting"
    ADJUNCT = "ADJUNCT", "Adjunct"
    RESEARCH = "RESEARCH", "Research center"
    OTHER = "OTHER", "Other"


class StaffAffiliationVisibility(models.TextChoices):
    PUBLIC = "PUBLIC", "Public"
    HIDDEN = "HIDDEN", "Hidden"


class StaffAffiliation(models.Model):
    """Associates a StaffProfile with an Organization without cloning the profile."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_profile = models.ForeignKey(
        "cms.StaffProfile",
        on_delete=models.CASCADE,
        related_name="affiliations",
    )
    organization = models.ForeignKey(
        "organizations.OrganizationUnit",
        on_delete=models.PROTECT,
        related_name="staff_affiliations",
    )
    is_primary = models.BooleanField(
        default=False,
        help_text="At most one effective (active) primary affiliation per Staff profile.",
    )
    position = models.CharField(max_length=255, blank=True, default="")
    rank = models.CharField(max_length=128, blank=True, default="")
    affiliation_type = models.CharField(
        max_length=32,
        choices=StaffAffiliationType.choices,
        default=StaffAffiliationType.OTHER,
    )
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
    visibility = models.CharField(
        max_length=12,
        choices=StaffAffiliationVisibility.choices,
        default=StaffAffiliationVisibility.PUBLIC,
    )
    sort_order = models.PositiveIntegerField(default=0)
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
        ordering = ("sort_order", "is_primary", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("staff_profile", "organization"),
                name="staff_affiliation_profile_org_uniq",
            ),
            models.CheckConstraint(
                condition=Q(ends_on__isnull=True) | Q(starts_on__isnull=True) | Q(ends_on__gte=models.F("starts_on")),
                name="staff_affiliation_date_order",
            ),
        ]
        indexes = [
            models.Index(fields=("organization", "visibility"), name="staff_aff_org_vis"),
            models.Index(fields=("staff_profile", "sort_order"), name="staff_aff_profile_order"),
            models.Index(fields=("organization", "sort_order"), name="staff_aff_org_order"),
            models.Index(fields=("staff_profile", "is_primary"), name="staff_aff_profile_primary"),
            models.Index(fields=("organization", "visibility", "rank"), name="staff_aff_org_vis_rank"),
            models.Index(fields=("rank",), name="staff_aff_rank"),
        ]

    def __str__(self):
        return f"{self.staff_profile_id}@{self.organization_id}"

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])
