"""Site Administrator assignment of Event Managers to Events."""
from __future__ import annotations

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.audit.writer import record_event
from apps.authorization.models import RolePermission, UserRoleAssignment
from apps.cms.event_access import admin_site_event, load_site
from apps.cms.event_domain import (
    EVENT_MANAGER_PERMISSION,
    has_event_manager_role,
    require_events_admin,
)
from apps.cms.event_manager_models import EventManagerAssignment


class EventManagerSerializer(serializers.Serializer):
    user_id = serializers.IntegerField()
    name = serializers.CharField()
    email = serializers.CharField(allow_blank=True)
    username = serializers.CharField()


class AssignedEventSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    title = serializers.CharField(allow_blank=True)
    status = serializers.CharField()
    starts_at = serializers.DateTimeField(allow_null=True)


class EventManagerAssignmentSerializer(EventManagerSerializer):
    assigned_at = serializers.DateTimeField()


class EventManagerDirectoryEntry(EventManagerSerializer):
    events = AssignedEventSerializer(many=True)


class EventManagerListResponse(serializers.Serializer):
    results = EventManagerAssignmentSerializer(many=True)


class EventManagerDirectoryResponse(serializers.Serializer):
    results = EventManagerDirectoryEntry(many=True)


class AssignManagerInput(serializers.Serializer):
    user_id = serializers.IntegerField(min_value=1)

    def to_internal_value(self, data):
        if isinstance(data, dict) and set(data) - {"user_id"}:
            raise serializers.ValidationError({
                key: ["Unknown field."] for key in sorted(set(data) - {"user_id"})
            })
        return super().to_internal_value(data)


def _user_fields(user) -> dict:
    name = " ".join(part for part in (user.first_name, user.last_name) if part).strip()
    return {
        "user_id": user.pk,
        "name": name or user.username,
        "email": user.email or "",
        "username": user.username,
    }


def site_event_manager_users(site):
    """Active users holding a live Site-scoped role that grants Event Manager access."""
    role_ids = RolePermission.objects.filter(
        permission__code=EVENT_MANAGER_PERMISSION,
        permission__is_active=True,
        permission__is_system=True,
        role__is_active=True,
    ).values("role_id")
    user_ids = (
        UserRoleAssignment.objects.filter(
            scope=UserRoleAssignment.Scope.SITE,
            site_id=site.pk,
            role_id__in=role_ids,
            revoked_at__isnull=True,
        )
        .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()))
        .values("user_id")
    )
    return get_user_model().objects.filter(pk__in=user_ids, is_active=True).order_by(
        "first_name", "last_name", "username", "pk",
    )


def _no_store(response: Response) -> Response:
    response["Cache-Control"] = "private, no-store"
    return response


class SiteEventManagerDirectory(APIView):
    """Everyone who can be assigned to Events on this Site, with their Events."""

    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(
        operation_id="v1_sites_event_managers_list",
        tags=["Events"],
        responses={200: EventManagerDirectoryResponse},
        description=(
            "Site Administrator only. Lists users holding the Event Manager role on this Site "
            "and the Events each one is assigned to."
        ),
    )
    def get(self, request, site_pk):
        site = load_site(site_pk)
        require_events_admin(request.user, site)
        users = list(site_event_manager_users(site))
        assignments = (
            EventManagerAssignment.objects.filter(site_id=site.pk, user_id__in=[u.pk for u in users])
            .select_related("event")
            .order_by("event__starts_at", "event__title", "event_id")
        )
        by_user: dict[int, list] = {}
        for row in assignments:
            by_user.setdefault(row.user_id, []).append({
                "id": row.event_id,
                "title": row.event.title,
                "status": row.event.status,
                "starts_at": row.event.starts_at,
            })
        results = [{**_user_fields(user), "events": by_user.get(user.pk, [])} for user in users]
        return _no_store(Response({"results": results}))


class SiteEventManagers(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(
        operation_id="v1_sites_events_managers_list",
        tags=["Events"],
        responses={200: EventManagerListResponse},
        description="Site Administrator only. Event Managers assigned to this Event.",
    )
    def get(self, request, site_pk, event_id):
        _site, event = admin_site_event(request, site_pk, event_id)
        rows = (
            EventManagerAssignment.objects.filter(event_id=event.pk, site_id=event.site_id)
            .select_related("user")
            .order_by("user__first_name", "user__last_name", "user__username")
        )
        results = [{**_user_fields(row.user), "assigned_at": row.created_at} for row in rows]
        return _no_store(Response({"results": results}))

    @extend_schema(
        operation_id="v1_sites_events_managers_assign",
        tags=["Events"],
        request=AssignManagerInput,
        responses={200: EventManagerAssignmentSerializer, 201: EventManagerAssignmentSerializer},
        description=(
            "Site Administrator only. Assign an Event Manager to this Event. The user must already "
            "hold the Event Manager role on this Site. Repeating an assignment is harmless."
        ),
    )
    def post(self, request, site_pk, event_id):
        site, event = admin_site_event(request, site_pk, event_id)
        payload = AssignManagerInput(data=request.data or {})
        payload.is_valid(raise_exception=True)
        user = get_user_model().objects.filter(
            pk=payload.validated_data["user_id"], is_active=True,
        ).first()
        if user is None or not has_event_manager_role(user, site):
            raise ValidationError({
                "user_id": ["Give this person the Event Manager role on this site first."],
            })
        created = False
        with transaction.atomic():
            row = EventManagerAssignment.objects.filter(event_id=event.pk, user_id=user.pk).first()
            if row is None:
                try:
                    with transaction.atomic():
                        row = EventManagerAssignment.objects.create(
                            event=event, site_id=event.site_id, user=user, assigned_by=request.user,
                        )
                        created = True
                except IntegrityError:
                    row = EventManagerAssignment.objects.get(event_id=event.pk, user_id=user.pk)
            if created:
                record_event(
                    action="EVENT_MANAGER_ASSIGNED",
                    entity_type="cms.event",
                    entity_id=event.pk,
                    after={"user": user.pk},
                    changed_fields=["managers"],
                )
        body = {**_user_fields(user), "assigned_at": row.created_at}
        return _no_store(Response(body, status=201 if created else 200))


class SiteEventManagerDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    http_method_names = ["delete", "head", "options"]

    @extend_schema(
        operation_id="v1_sites_events_managers_remove",
        tags=["Events"],
        responses={204: None},
        description="Site Administrator only. Remove an Event Manager from this Event.",
    )
    def delete(self, request, site_pk, event_id, user_id):
        _site, event = admin_site_event(request, site_pk, event_id)
        with transaction.atomic():
            deleted, _ = EventManagerAssignment.objects.filter(
                event_id=event.pk, site_id=event.site_id, user_id=user_id,
            ).delete()
            if not deleted:
                raise NotFound("This person isn't assigned to the Event.")
            record_event(
                action="EVENT_MANAGER_REMOVED",
                entity_type="cms.event",
                entity_id=event.pk,
                before={"user": user_id},
                changed_fields=["managers"],
            )
        return _no_store(Response(status=204))

