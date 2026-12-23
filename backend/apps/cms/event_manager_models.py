"""Event Manager assignments: which Events a Site's Event Managers may run."""
from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class EventManagerAssignment(models.Model):
    """Grants one user management of one Event.

    The user must also hold the `events.manage_assigned` permission on the
    Event's Site (the Event Manager role). Either one alone grants nothing.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "cms.Event", on_delete=models.CASCADE, related_name="manager_assignments",
    )
    site = models.ForeignKey(
        "sites.Site", on_delete=models.PROTECT, related_name="event_manager_assignments",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="event_manager_assignments",
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
        related_name="+", editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = [
            models.UniqueConstraint(fields=("event", "user"), name="event_manager_once"),
        ]
        indexes = [
            models.Index(fields=("site", "user"), name="event_manager_site_user"),
        ]

    def __str__(self):
        return f"Event manager {self.user_id} for {self.event_id}"
