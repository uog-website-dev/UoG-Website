"""Staff leadership assignments linking canonical profiles to Organizations."""
from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class StaffLeadershipRole(models.TextChoices):
    DEAN = "DEAN", "Dean"
    VICE_DEAN = "VICE_DEAN", "Vice Dean"
    DIRECTOR = "DIRECTOR", "Director"
    DEPARTMENT_HEAD = "DEPARTMENT_HEAD", "Department Head"
    CHAIR = "CHAIR", "Chair"
    COORDINATOR = "COORDINATOR", "Coordinator"
    OTHER = "OTHER", "Other"


# Roles that default to exclusive occupancy per Organization when overlapping.
DEFAULT_EXCLUSIVE_LEADERSHIP_ROLES = frozenset(
    {
        StaffLeadershipRole.DEAN,
        StaffLeadershipRole.DIRECTOR,
        StaffLeadershipRole.DEPARTMENT_HEAD,
        StaffLeadershipRole.CHAIR,
    }
)


class StaffLeadershipAssignment(models.Model):
    """Current or historical leadership role for a Staff profile at an Organization."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_profile = models.ForeignKey(
        "cms.StaffProfile",
        on_delete=models.CASCADE,
        related_name="leadership_assignments",
    )
    organization = models.ForeignKey(
        "organizations.OrganizationUnit",
        on_delete=models.PROTECT,
        related_name="staff_leadership_assignments",
    )
    role = models.CharField(
        max_length=32,
        choices=StaffLeadershipRole.choices,
        default=StaffLeadershipRole.OTHER,
    )
    role_title = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text="Public display title. Defaults to the role label when blank.",
    )
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
    is_public = models.BooleanField(
        default=True,
        help_text="When false, the assignment is hidden from public leadership listings.",
    )
    is_exclusive = models.BooleanField(
        default=False,
        help_text=(
            "When true, overlapping assignments for the same Organization and role are rejected."
        ),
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
        ordering = ("sort_order", "role", "id")
        constraints = [
            models.CheckConstraint(
                condition=Q(ends_on__isnull=True) | Q(starts_on__isnull=True) | Q(ends_on__gte=models.F("starts_on")),
                name="staff_leadership_date_order",
            ),
        ]
        indexes = [
            models.Index(fields=("organization", "role", "is_public"), name="staff_lead_org_role_pub"),
            models.Index(fields=("staff_profile", "sort_order"), name="staff_lead_profile_order"),
            models.Index(fields=("organization", "sort_order"), name="staff_lead_org_order"),
            models.Index(fields=("organization", "role", "starts_on", "ends_on"), name="staff_lead_org_role_dates"),
        ]

    def __str__(self):
        return f"{self.role}:{self.staff_profile_id}@{self.organization_id}"

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])
