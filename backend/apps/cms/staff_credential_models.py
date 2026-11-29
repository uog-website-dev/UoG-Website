"""Ordered Staff qualifications and professional experience."""
from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class StaffQualification(models.Model):
    """Degree/credential row on a canonical Staff profile."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_profile = models.ForeignKey(
        "cms.StaffProfile",
        on_delete=models.CASCADE,
        related_name="qualifications",
    )
    degree = models.CharField(max_length=255)
    field = models.CharField(max_length=255, blank=True, default="")
    institution = models.CharField(max_length=255, blank=True, default="")
    year_completed = models.PositiveSmallIntegerField(null=True, blank=True)
    verification_note = models.CharField(max_length=255, blank=True, default="")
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
        indexes = [
            models.Index(fields=("staff_profile", "sort_order"), name="staff_qual_profile_order"),
        ]

    def __str__(self):
        return f"{self.degree} ({self.staff_profile_id})"

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])


class StaffExperience(models.Model):
    """Employer/role experience row on a canonical Staff profile."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    staff_profile = models.ForeignKey(
        "cms.StaffProfile",
        on_delete=models.CASCADE,
        related_name="experiences",
    )
    employer = models.CharField(max_length=255)
    role_title = models.CharField(max_length=255, blank=True, default="")
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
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
            models.CheckConstraint(
                condition=Q(ends_on__isnull=True) | Q(starts_on__isnull=True) | Q(ends_on__gte=models.F("starts_on")),
                name="staff_experience_date_order",
            ),
        ]
        indexes = [
            models.Index(fields=("staff_profile", "sort_order"), name="staff_exp_profile_order"),
        ]

    def __str__(self):
        return f"{self.employer} ({self.staff_profile_id})"

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            self.full_clean()
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])
