"""Database-backed authorization administration API."""
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Max, Min, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.authentication import KeycloakBearerAuthentication

from .access import (
    assignment_covers_target,
    authorized_assignment_ids,
    is_platform_administrator,
    live_assignments,
)
from .catalog import PLATFORM_ADMIN, SITE_MEMBERSHIP_ROLE_CODES, STANDARD_ROLES, capability_for
from .models import AuthorizationAuditEvent, Permission, Role, RolePermission, UserRoleAssignment
from .permissions import ManagementPermission
from .serializers import (
    SiteUserCreateSerializer,
    AssignmentCreateSerializer,
    AssignmentSerializer,
    AuthorizationAuditSerializer,
    EffectivePermissionSerializer,
    EffectiveScopeQuerySerializer,
    PermissionSerializer,
    PermissionSetSerializer,
    RoleSerializer,
    SiteAssignableRoleSerializer,
    SiteDirectoryUserSerializer,
    SiteIdentitySearchSerializer,
    UserIdentitySearchSerializer,
)
from .services import effective_permissions, permission_granted, record_decision


class AuthorizationViewSet(viewsets.GenericViewSet):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, ManagementPermission]
    http_method_names = ["get", "post", "put", "patch", "head", "options"]
    permission_by_action = {}

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


@extend_schema(tags=["Authorization"])
class PermissionViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, AuthorizationViewSet):
    queryset = Permission.objects.order_by("module", "code")
    serializer_class = PermissionSerializer
    pagination_class = None
    permission_by_action = {"list": "platform.roles.view", "retrieve": "platform.roles.view"}


@extend_schema(tags=["Authorization"])
@extend_schema_view(
    list=extend_schema(description="Lists standard and custom application roles, with registered active permission codes."),
    create=extend_schema(description="Create a custom role. System role codes are reserved."),
)
class RoleViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, AuthorizationViewSet):
    queryset = Role.objects.prefetch_related("permission_links__permission").order_by("is_system", "name", "code")
    serializer_class = RoleSerializer
    permission_by_action = {
        "list": "platform.roles.view", "retrieve": "platform.roles.view",
        "create": "platform.roles.create", "partial_update": "platform.roles.update",
        "update": "platform.roles.update",
        "permissions": {"GET": "platform.roles.view", "PUT": "platform.roles.assign_permissions"},
    }
    lookup_field = "code"

    def get_serializer(self, *args, **kwargs):
        if self.action == "permissions" and "data" in kwargs:
            kwargs["context"] = self.get_serializer_context()
        return super().get_serializer(*args, **kwargs)

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action == "permissions" and self.request.method == "PUT":
            return queryset.filter(is_system=False)
        if self.action in {"update", "partial_update"}:
            return queryset.filter(is_system=False)
        if is_platform_administrator(self.request.user):
            return queryset
        codes = set(live_assignments(self.request.user, "platform.roles.view").values_list("role__code", flat=True))
        for code, _name, _description, template_permissions in STANDARD_ROLES:
            if template_permissions and all(
                permission_granted(self.request.user, item, audit=False)
                for item in template_permissions
            ):
                codes.add(code)
        return queryset.filter(code__in=codes)

    def perform_create(self, serializer):
        if "is_active" in serializer.initial_data:
            raise serializers.ValidationError({"is_active": ["New roles start active. Turn the role off after creating it."]})
        if serializer.validated_data.get("is_active") is False:
            raise serializers.ValidationError({"is_active": ["New roles start active. Turn the role off after creating it."]})
        role = serializer.save(is_system=False)
        record_decision(user=self.request.user, action="ROLE_CREATED", outcome="CHANGE", role_code=role.code, request=self.request)

    def perform_update(self, serializer):
        before = {"name": serializer.instance.name, "description": serializer.instance.description, "is_active": serializer.instance.is_active}
        if serializer.instance.is_system:
            raise PermissionDenied("Built-in roles can't be changed.")
        with transaction.atomic():
            role = serializer.save()
            record_decision(user=self.request.user, action="ROLE_UPDATED", outcome="CHANGE", role_code=role.code,
                            details={"before": before, "after": {"name": role.name, "description": role.description, "is_active": role.is_active}}, request=self.request)

    @action(detail=True, methods=["get", "put"], url_path="permissions")
    def permissions(self, request, code=None):
        role = self.get_object()
        if request.method == "GET":
            if role.is_system:
                allowed = next((codes for code, _name, _description, codes in STANDARD_ROLES if code == role.code), ())
                permissions = Permission.objects.filter(code__in=allowed, is_active=True).order_by("code")
                permission_codes = sorted(permissions.values_list("code", flat=True))
            else:
                permissions = Permission.objects.filter(role_links__role=role, is_active=True).order_by("code")
                permission_codes = list(permissions.values_list("code", flat=True))
            return Response({"role": RoleSerializer(role).data, "permissions": PermissionSerializer(permissions, many=True).data, "permission_codes": permission_codes})
        if role.is_system:
            raise PermissionDenied("Built-in roles can't be changed. Create a new role to choose different permissions.")
        payload = PermissionSetSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        permissions = list(Permission.objects.filter(code__in=payload.validated_data["permissions"], is_active=True, is_system=True))
        if not is_platform_administrator(request.user):
            for assigned_code in payload.validated_data["permissions"]:
                capability = capability_for(assigned_code)
                if not capability or not capability.delegable or not permission_granted(request.user, assigned_code, audit=False):
                    raise PermissionDenied("You can only add permissions that you hold yourself.")
        with transaction.atomic():
            before = list(role.permission_links.values_list("permission__code", flat=True))
            RolePermission.objects.filter(role=role).exclude(permission__in=permissions).delete()
            RolePermission.objects.bulk_create([RolePermission(role=role, permission=permission) for permission in permissions], ignore_conflicts=True)
            record_decision(user=request.user, action="ROLE_PERMISSIONS_REPLACED", outcome="CHANGE", role_code=role.code,
                            details={"before": sorted(before), "after": payload.validated_data["permissions"]}, request=request)
        role.refresh_from_db()
        return Response({"role": RoleSerializer(role).data, "permissions": payload.validated_data["permissions"]})


@extend_schema(tags=["Authorization"])
class AssignmentViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, AuthorizationViewSet):
    queryset = UserRoleAssignment.objects.all()
    serializer_class = AssignmentSerializer
    permission_by_action = {
        "list": "platform.users.view", "create": "platform.users.assign_roles",
        "revoke": "platform.users.assign_roles", "scope": "platform.users.assign_roles",
        "effective": "platform.users.view",
        "site_users": "platform.users.view", "site_user_search": "platform.users.view",
        "user_search": "platform.users.view",
        "site_roles": "platform.users.view",
        "site_create_user": "platform.users.assign_roles",
    }

    def get_queryset(self):
        permission_code = "platform.users.view" if self.action in {"list", "effective", "site_users", "site_user_search", "site_roles"} else "platform.users.assign_roles"
        allowed = authorized_assignment_ids(self.request.user, permission_code)
        query = UserRoleAssignment.objects.select_related("user", "role", "organization", "site", "assigned_by", "revoked_by")
        # None means unrestricted (platform scope). Such accounts still get the
        # Site, role and search filters below; returning early here used to
        # ignore them, so a platform administrator's search matched everyone.
        if allowed is not None and not allowed:
            return query.none()
        query = query if allowed is None else query.filter(pk__in=allowed)
        site_value = self.request.query_params.get("site")
        if site_value is not None:
            if not site_value.isdecimal() or int(site_value) < 1:
                raise serializers.ValidationError({"site": ["Supply a positive Site id."]})
            site_id = int(site_value)
            from apps.sites.models import Site
            site = get_object_or_404(Site.objects.only("pk", "organization_unit_id"), pk=site_id)
            if not permission_granted(self.request.user, "platform.users.view", organization_id=site.organization_unit_id, site_id=site.pk, request=self.request):
                raise PermissionDenied("You cannot view users for this Site.")
            query = query.filter(scope=UserRoleAssignment.Scope.SITE, site_id=site_id, revoked_at__isnull=True)
        if self.request.query_params.get("role"):
            role_filter = self.request.query_params["role"]
            query = query.filter(role_id=int(role_filter)) if role_filter.isdecimal() else query.filter(role__code=role_filter)
        if self.request.query_params.get("search"):
            term = self.request.query_params["search"].strip()[:120]
            query = query.filter(Q(user__username__icontains=term) | Q(user__email__icontains=term) | Q(user__first_name__icontains=term) | Q(user__last_name__icontains=term))
        return query

    def get_serializer_class(self):
        return AssignmentCreateSerializer if self.action == "create" else AssignmentSerializer

    @extend_schema(request=SiteUserCreateSerializer,responses={201:AssignmentSerializer},description="Create a Keycloak identity and one Site-only membership. Requires assign_roles in that Site. No realm roles or privileged flags are accepted. Picture is optional base64 PNG/JPEG/WebP, at most 2 MiB and 4 million pixels, normalized to a private 128px JPEG. Validation returns field errors; provider outages return 503 without Site access.")
    @action(detail=False,methods=["post"],url_path="site-create-user")
    def site_create_user(self,request):
        from apps.accounts.site_provisioning import create_site_user
        serializer=SiteUserCreateSerializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except serializers.ValidationError:
            record_decision(user=request.user,action="SITE_USER_CREATE_VALIDATION",outcome="DENY",site_id=str(request.data.get("site",""))[:64],request=request)
            raise
        assignment=create_site_user(actor=request.user,request=request,**serializer.validated_data)
        return Response(AssignmentSerializer(assignment).data,status=201)

    @extend_schema(parameters=[
        OpenApiParameter("site", int, required=True, description="Site id. Results are limited to active assignments in this Site."),
        OpenApiParameter("search", str), OpenApiParameter("role", str),
        OpenApiParameter("ordering", str, enum=["name", "-name", "assigned_at", "-assigned_at"]),
        OpenApiParameter("page", int),
    ], responses=SiteDirectoryUserSerializer(many=True), description="Site-scoped user directory. Requires platform.users.view in the selected Site; each result contains the user's active Site role assignments.")
    @action(detail=False, methods=["get"], url_path="site-users", permission_classes=[IsAuthenticated, ManagementPermission])
    def site_users(self, request):
        """Browsable site-scoped assignments; never returns other Site memberships."""
        site_value = request.query_params.get("site")
        if not site_value or not site_value.isdecimal() or int(site_value) < 1:
            raise serializers.ValidationError({"site": ["A positive Site id is required."]})
        site_id = int(site_value)
        from apps.sites.models import Site
        site = get_object_or_404(Site.objects.only("pk", "organization_unit_id"), pk=site_id)
        if not permission_granted(request.user, "platform.users.view", organization_id=site.organization_unit_id, site_id=site.pk, request=request):
            raise PermissionDenied("You cannot view users for this Site.")
        query = self.filter_queryset(self.get_queryset().filter(user__is_active=True,scope=UserRoleAssignment.Scope.SITE, site_id=site_id, revoked_at__isnull=True).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())))
        ordering = request.query_params.get("ordering", "name")
        order_fields = {"name": ("user__last_name", "user__first_name", "user__username", "role_id"), "-name": ("-user__last_name", "-user__first_name", "-user__username", "role_id"), "assigned_at": ("assigned_at", "pk"), "-assigned_at": ("-assigned_at", "pk")}
        # One row per member, in the order members first appear in the
        # assignment ordering above. Paginating these in SQL means a page loads
        # only its own members' assignments and profile pictures, not the
        # whole Site directory.
        member_order = {
            "name": ("user__last_name", "user__first_name", "user__username", "user_id"),
            "-name": ("-user__last_name", "-user__first_name", "-user__username", "user_id"),
            "assigned_at": ("earliest", "user_id"),
            "-assigned_at": ("-latest", "user_id"),
        }
        if ordering not in order_fields:
            raise serializers.ValidationError({"ordering": ["Choose name or assigned_at, optionally prefixed with '-'."]})
        members = (query.order_by().values("user_id", "user__last_name", "user__first_name", "user__username")
                   .annotate(earliest=Min("assigned_at"), latest=Max("assigned_at")).order_by(*member_order[ordering]))
        page = self.paginate_queryset(members)
        member_ids = [row["user_id"] for row in (page if page is not None else members)]
        people = {user_id: None for user_id in member_ids}
        import base64
        for assignment in query.filter(user_id__in=member_ids).select_related("user__account_profile").order_by(*order_fields[ordering]):
            if people[assignment.user_id] is None:
                profile=getattr(assignment.user,"account_profile",None)
                picture = "data:image/jpeg;base64,"+base64.b64encode(bytes(profile.picture)).decode() if profile and profile.picture and profile.state=="ACTIVE" else ""
                people[assignment.user_id] = {
                    "user": assignment.user_id,
                    "user_name": assignment.user.get_username(),
                    "user_email": assignment.user.email,
                    "user_first_name": assignment.user.first_name,
                    "user_last_name": assignment.user.last_name,
                    "profile_picture": picture,
                    "assignments": [],
                }
            people[assignment.user_id]["assignments"].append(AssignmentSerializer(assignment).data)
        directory = [person for person in people.values() if person is not None]
        return self.get_paginated_response(directory) if page is not None else Response(directory)

    @extend_schema(parameters=[OpenApiParameter("site", int, required=True), OpenApiParameter("search", str)], responses=SiteIdentitySearchSerializer(many=True), description="Search existing platform identities. Results include active roles already assigned in this Site so the interface can prevent duplicate grants. Requires platform.users.view in that Site.")
    @action(detail=False, methods=["get"], url_path="site-user-search")
    def site_user_search(self, request):
        site_value = request.query_params.get("site")
        term = request.query_params.get("search", "").strip()[:120]
        if not site_value or not site_value.isdecimal() or int(site_value) < 1:
            raise serializers.ValidationError({"site": ["A positive Site id is required."]})
        from apps.sites.models import Site
        site = get_object_or_404(Site, pk=int(site_value))
        if not permission_granted(request.user, "platform.users.view", organization_id=site.organization_unit_id, site_id=site.pk, request=request):
            raise PermissionDenied("You cannot search users for this Site.")
        user_model = get_user_model()
        matches = user_model.objects.filter(is_active=True)
        if term:
            matches = matches.filter(Q(username__icontains=term) | Q(email__icontains=term) | Q(first_name__icontains=term) | Q(last_name__icontains=term))
        matches = list(matches.order_by("last_name", "first_name", "username")[:20])
        assigned = {}
        for user_id, role_id in UserRoleAssignment.objects.filter(
            scope=UserRoleAssignment.Scope.SITE, site=site, revoked_at__isnull=True,
        ).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())).values_list("user_id", "role_id"):
            assigned.setdefault(user_id, []).append(role_id)
        result = [{"id": user.pk, "username": user.get_username(), "email": user.email, "first_name": user.first_name, "last_name": user.last_name, "assigned_role_ids": assigned.get(user.pk, [])} for user in matches]
        return Response(SiteIdentitySearchSerializer(result, many=True).data)

    @extend_schema(
        parameters=[OpenApiParameter("search", str, required=True, description="At least two characters of a name, email or username.")],
        responses=UserIdentitySearchSerializer(many=True),
        description="Find active platform identities to grant a role to. Same policy as site-user-search: requires platform.users.view; returns at most 20 matches and no role data.",
    )
    @action(detail=False, methods=["get"], url_path="user-search")
    def user_search(self, request):
        term = request.query_params.get("search", "").strip()[:120]
        if len(term) < 2:
            raise serializers.ValidationError({"search": ["Type at least two characters."]})
        matches = (
            get_user_model().objects.filter(is_active=True)
            .filter(Q(username__icontains=term) | Q(email__icontains=term) | Q(first_name__icontains=term) | Q(last_name__icontains=term))
            .order_by("last_name", "first_name", "username")[:20]
        )
        result = [{"id": user.pk, "username": user.get_username(), "email": user.email, "first_name": user.first_name, "last_name": user.last_name} for user in matches]
        return Response(UserIdentitySearchSerializer(result, many=True).data)

    @extend_schema(parameters=[OpenApiParameter("site", int, required=True)], responses=SiteAssignableRoleSerializer(many=True), description="Returns active roles and whether the caller can assign each one within the selected Site, based on delegated permissions.")
    @action(detail=False, methods=["get"], url_path="site-roles")
    def site_roles(self, request):
        site_value = request.query_params.get("site")
        if not site_value or not site_value.isdecimal() or int(site_value) < 1:
            raise serializers.ValidationError({"site": ["A positive Site id is required."]})
        from apps.sites.models import Site
        site = get_object_or_404(Site.objects.only("pk", "organization_unit_id"), pk=int(site_value))
        if not permission_granted(request.user, "platform.users.view", organization_id=site.organization_unit_id, site_id=site.pk, request=request):
            raise PermissionDenied("You cannot view roles for this Site.")
        roles = list(
            Role.objects.filter(is_active=True, code__in=SITE_MEMBERSHIP_ROLE_CODES)
            .prefetch_related("permission_links__permission")
            .order_by("name")
        )
        platform_admin = is_platform_administrator(request.user)
        can_manage_site_users = platform_admin or permission_granted(
            request.user,
            "platform.users.assign_roles",
            organization_id=site.organization_unit_id,
            site_id=site.pk,
            audit=False,
        )
        result = RoleSerializer(roles, many=True).data
        for role, item in zip(roles, result):
            # Site membership roles are peer-managed within the Site when the
            # caller holds assign_roles there. Capability-by-capability
            # delegation would otherwise block Site Admin, Publisher and Viewer.
            item["assignable"] = can_manage_site_users and role.code in SITE_MEMBERSHIP_ROLE_CODES
        return Response(result)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        role = values["role"]
        if values["user"].pk == request.user.pk:
            raise PermissionDenied("You can't change your own access. Ask another administrator.")
        scope = values["scope"]
        organization = values.get("organization")
        site = values.get("site")
        target_org_id = organization.pk if organization else None
        target_site_id = site.pk if site else None
        site_membership_grant = (
            scope == UserRoleAssignment.Scope.SITE and role.code in SITE_MEMBERSHIP_ROLE_CODES
        )
        if not is_platform_administrator(request.user):
            if not site_membership_grant:
                # Delegators may only grant capabilities they hold in the exact target scope.
                target_codes = set(role.permission_links.filter(permission__is_active=True, permission__is_system=True).values_list("permission__code", flat=True))
                if any(
                    (capability_for(code) is None or not capability_for(code).delegable)
                    or not permission_granted(
                        request.user, code, organization_id=target_org_id, site_id=target_site_id, audit=False,
                    )
                    for code in target_codes
                ):
                    raise PermissionDenied("This role includes permissions you don't hold there, so you can't give it.")
            delegations = live_assignments(request.user, "platform.users.assign_roles")
            if not any(
                (item.scope == UserRoleAssignment.Scope.ORGANIZATION and assignment_covers_target(item, organization_id=target_org_id, site_id=target_site_id))
                or (item.scope == UserRoleAssignment.Scope.SITE and scope == UserRoleAssignment.Scope.SITE and item.site_id == target_site_id)
                for item in delegations
            ):
                raise PermissionDenied("You can only give roles within the organizations and sites you manage.")
            if scope == UserRoleAssignment.Scope.PLATFORM:
                raise PermissionDenied("Only a platform administrator can give whole-platform roles.")
            if role.is_system and role.code == "organization-administrator" and scope != UserRoleAssignment.Scope.ORGANIZATION:
                raise PermissionDenied("Organization Administrator can only be given for an organization.")
            if role.is_system and role.code == "site-administrator" and scope != UserRoleAssignment.Scope.SITE:
                raise PermissionDenied("Site Administrator can only be given for a site.")
            if role.code == "platform-administrator":
                raise PermissionDenied("Only a platform administrator can make someone a platform administrator.")
        try:
            with transaction.atomic():
                assignment = UserRoleAssignment.objects.create(
                    user=values["user"], role=role, scope=scope, organization=organization, site=site,
                    assigned_by=request.user, expires_at=values.get("expires_at"),
                )
                record_decision(user=request.user, action="ROLE_ASSIGNED", outcome="CHANGE", assignment=assignment,
                                details={"assignment_id": assignment.pk, "before": {"roles": []}, "after": {"roles": [role.code]}}, request=request)
        except IntegrityError as exc:
            raise serializers.ValidationError({"assignment": ["This person already has this role there."]}) from exc
        return Response(AssignmentSerializer(assignment).data, status=201)

    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        assignment = self.get_object()
        if assignment.user_id == request.user.pk:
            raise PermissionDenied("You can't remove your own access. Ask another administrator.")
        if assignment.revoked_at is not None:
            return Response(AssignmentSerializer(assignment).data)
        with transaction.atomic():
            if assignment.scope == UserRoleAssignment.Scope.SITE and assignment.role.code == "site-administrator" and assignment.site_id:
                from apps.sites.models import Site
                get_object_or_404(Site.objects.select_for_update(), pk=assignment.site_id)
                active_admins = UserRoleAssignment.objects.filter(
                    scope=UserRoleAssignment.Scope.SITE, site_id=assignment.site_id,
                    role__code="site-administrator", role__is_active=True, revoked_at__isnull=True,
                ).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())).count()
                if active_admins <= 1:
                    raise PermissionDenied("This is the site's last Site Administrator. Add another one before removing this role.")
            assignment.revoked_at = timezone.now()
            assignment.revoked_by = request.user
            assignment.save(update_fields=["revoked_at", "revoked_by"])
            record_decision(user=request.user, action="ROLE_REVOKED", outcome="CHANGE", assignment=assignment,
                            details={"assignment_id": assignment.pk, "before": {"roles": [assignment.role.code]}, "after": {"roles": []}}, request=request)
        return Response(AssignmentSerializer(assignment).data)

    @action(detail=True, methods=["patch"], url_path="scope")
    def scope(self, request, pk=None):
        assignment = self.get_object()
        if assignment.user_id == request.user.pk:
            raise PermissionDenied("You can't change your own access. Ask another administrator.")
        if assignment.revoked_at is not None:
            raise PermissionDenied("This role has already been removed.")
        payload = AssignmentCreateSerializer(data={
            "user": assignment.user_id,
            "role": assignment.role_id,
            "scope": request.data.get("scope", assignment.scope),
            "organization": request.data.get("organization", assignment.organization_id),
            "site": request.data.get("site", assignment.site_id),
            "expires_at": request.data.get("expires_at", assignment.expires_at),
        })
        payload.is_valid(raise_exception=True)
        values = payload.validated_data
        if not is_platform_administrator(request.user):
            delegations = live_assignments(request.user, "platform.users.assign_roles")
            new_org_id = values.get("organization").pk if values.get("organization") else None
            new_site_id = values.get("site").pk if values.get("site") else None
            if not any(
                (item.scope == UserRoleAssignment.Scope.ORGANIZATION and assignment_covers_target(item, organization_id=new_org_id, site_id=new_site_id))
                or (item.scope == UserRoleAssignment.Scope.SITE and values["scope"] == UserRoleAssignment.Scope.SITE and item.site_id == new_site_id)
                for item in delegations
            ):
                raise PermissionDenied("You can only give roles within the organizations and sites you manage.")
            target_codes = set(assignment.role.permission_links.filter(
                permission__is_active=True, permission__is_system=True,
            ).values_list("permission__code", flat=True))
            if any(
                not capability_for(code)
                or not capability_for(code).delegable
                or not permission_granted(
                    request.user, code,
                    organization_id=values.get("organization").pk if values.get("organization") else None,
                    site_id=values.get("site").pk if values.get("site") else None,
                    audit=False,
                ) for code in target_codes
            ):
                raise PermissionDenied("You can't give this role there.")
        before = {"scope": assignment.scope, "organization": assignment.organization_id, "site": assignment.site_id}
        with transaction.atomic():
            leaving_site = (
                assignment.role.code == "site-administrator"
                and assignment.scope == UserRoleAssignment.Scope.SITE
                and (values["scope"] != UserRoleAssignment.Scope.SITE or values.get("site").pk != assignment.site_id
                     or (values.get("expires_at") is not None and values["expires_at"] <= timezone.now()))
            )
            if leaving_site:
                from apps.sites.models import Site
                get_object_or_404(Site.objects.select_for_update(), pk=assignment.site_id)
                active_admins = UserRoleAssignment.objects.filter(
                    scope=UserRoleAssignment.Scope.SITE, site_id=assignment.site_id,
                    role__code="site-administrator", role__is_active=True, revoked_at__isnull=True,
                ).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())).count()
                if active_admins <= 1:
                    raise PermissionDenied("This is the site's last Site Administrator. Add another one first.")
            assignment.scope = values["scope"]
            assignment.organization = values.get("organization")
            assignment.site = values.get("site")
            assignment.expires_at = values.get("expires_at", assignment.expires_at)
            assignment.full_clean()
            assignment.save(update_fields=["scope", "organization", "site", "expires_at"])
            record_decision(user=request.user, action="ROLE_SCOPE_CHANGED", outcome="CHANGE", assignment=assignment,
                            details={"before": before, "after": {"scope": assignment.scope,
                                "organization": assignment.organization_id, "site": assignment.site_id}}, request=request)
        return Response(AssignmentSerializer(assignment).data)

    @extend_schema(
        parameters=[
            OpenApiParameter("scope", str, enum=["PLATFORM", "ORGANIZATION", "SITE"], required=True, description="PLATFORM rejects organization and site. ORGANIZATION requires organization and rejects site. SITE requires site."),
            OpenApiParameter("organization", int, required=False, description="Organization id. Required for ORGANIZATION. With a site, it must be that site's owner."),
            OpenApiParameter("site", int, required=False, description="Site id. Required for SITE. When organization is omitted, ownership is read from the Site."),
        ],
        responses={200: EffectivePermissionSerializer},
        description=(
            "Registered effective permissions for one active user at one validated scope. "
            "Requires platform.users.view in that scope, or an active database platform-administrator assignment. "
            "Keycloak realm roles do not grant access. Expired, revoked, inactive-role and inactive-permission grants are omitted. "
            "The platform-administrator policy returns only that role's approved capability set. "
            "A denied caller receives 403 and no permission list. Unknown users, sites and organizations return 404. "
            "Malformed identifiers and inconsistent scope combinations return 400."
        ),
    )
    @action(detail=False, methods=["get"], url_path=r"users/(?P<user_id>[^/.]+)/effective")
    def effective(self, request, user_id=None):
        target = get_object_or_404(
            get_user_model(), pk=_positive_id(user_id, "user_id"), is_active=True,
        )
        for name in ("scope", "organization", "site"):
            if len(request.query_params.getlist(name)) > 1:
                raise serializers.ValidationError({name: ["Supply this query parameter only once."]})
        query = EffectiveScopeQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        scope = query.validated_data["scope"]
        organization_id = query.validated_data.get("organization")
        site_id = query.validated_data.get("site")
        organization, site = _resolve_effective_scope(scope, organization_id, site_id)
        normalized_org_id = organization.pk if organization is not None else None
        normalized_site_id = site.pk if site is not None else None
        if not is_platform_administrator(request.user) and target.pk != request.user.pk:
            if not permission_granted(
                request.user, "platform.users.view",
                organization_id=normalized_org_id, site_id=normalized_site_id, request=request,
            ):
                raise PermissionDenied("You can only inspect users in a scope you are authorized to view.")
        if not is_platform_administrator(request.user) and target.pk == request.user.pk:
            allowed_scopes = live_assignments(request.user)
            if not any(
                assignment_covers_target(item, organization_id=normalized_org_id, site_id=normalized_site_id)
                for item in allowed_scopes
            ):
                raise PermissionDenied("The requested effective permissions are outside your assigned scope.")
        permissions = effective_permissions(
            target, organization_id=normalized_org_id, site_id=normalized_site_id,
        )
        result = {
            "user": target.pk, "organization": normalized_org_id,
            "site": normalized_site_id, "permissions": permissions,
        }
        return Response(EffectivePermissionSerializer(result).data)


@extend_schema(tags=["Authorization"])
class AuthorizationAuditViewSet(mixins.ListModelMixin, AuthorizationViewSet):
    queryset = AuthorizationAuditEvent.objects.select_related("actor").order_by("-created_at", "-id")
    serializer_class = AuthorizationAuditSerializer
    permission_by_action = {"list": "audit.logs.view"}

    def get_queryset(self):
        query = super().get_queryset()
        if is_platform_administrator(self.request.user):
            return query
        assignments = live_assignments(self.request.user, "audit.logs.view")
        if any(item.scope == UserRoleAssignment.Scope.PLATFORM for item in assignments):
            return query
        subject_ids = set()
        assignment_ids = authorized_assignment_ids(self.request.user, "audit.logs.view") or []
        subject_ids.update(UserRoleAssignment.objects.filter(pk__in=assignment_ids).values_list("user_id", flat=True))
        for item in assignments:
            if item.scope == UserRoleAssignment.Scope.ORGANIZATION:
                from apps.authorization.access import organization_ids_in_scope
                org_ids = organization_ids_in_scope(item.organization_id)
                subject_ids.update(UserRoleAssignment.objects.filter(organization_id__in=org_ids).values_list("user_id", flat=True))
            elif item.scope == UserRoleAssignment.Scope.SITE:
                subject_ids.update(UserRoleAssignment.objects.filter(site_id=item.site_id).values_list("user_id", flat=True))
        return query.filter(Q(actor=self.request.user) | Q(subject_user_id__in=[str(pk) for pk in subject_ids]))


@extend_schema(tags=["Authorization"])
class EffectivePermissionViewSet(viewsets.GenericViewSet):
    """Self-service permission report; reveals no other users without admin rights."""
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    serializer_class = EffectivePermissionSerializer
    http_method_names = ["get", "head", "options"]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response

    def list(self, request):
        from apps.authorization.access import effective_scope_for_site
        organization_id = request.query_params.get("organization")
        site_id = request.query_params.get("site")
        if site_id is not None:
            site_id = _positive_id(site_id, "site")
            organization_id = effective_scope_for_site(site_id)
            if organization_id is None:
                raise NotFound()
        else:
            organization_id = _positive_id(organization_id, "organization") if organization_id is not None else None
        if site_id is not None:
            site_id = _positive_id(site_id, "site")
            organization_id = effective_scope_for_site(site_id)
            if organization_id is None:
                raise NotFound()
        if not is_platform_administrator(request.user):
            from .access import assignment_covers_target
            assignments = live_assignments(request.user)
            if organization_id is not None or site_id is not None:
                if not any(assignment_covers_target(item, organization_id=organization_id, site_id=site_id) for item in assignments):
                    raise PermissionDenied("The requested scope is outside your authority.")
            elif not assignments.filter(scope=UserRoleAssignment.Scope.PLATFORM).exists():
                raise PermissionDenied("Platform-wide effective permissions require platform scope.")
        permissions = effective_permissions(request.user, organization_id=organization_id, site_id=site_id)
        return Response({"user": request.user.pk, "organization": organization_id, "site": site_id, "permissions": permissions})


def _positive_id(value, field):
    try:
        result = int(value)
    except (TypeError, ValueError) as exc:
        raise serializers.ValidationError({field: ["Expected an integer identifier."]}) from exc
    if result <= 0 or result > 9223372036854775807:
        raise serializers.ValidationError({field: ["Expected a positive identifier."]})
    return result


def _resolve_effective_scope(scope, organization_id, site_id):
    """Load the requested scope and reject an organization that does not own the site."""
    from apps.organizations.models import OrganizationUnit
    from apps.sites.models import Site

    organization = None
    site = None
    if organization_id is not None:
        organization = get_object_or_404(OrganizationUnit, pk=organization_id)
    if site_id is not None:
        site = get_object_or_404(Site, pk=site_id)
    if scope == "SITE" and organization is not None and site.organization_unit_id != organization.pk:
        raise serializers.ValidationError({"site": ["The site does not belong to the selected organization."]})
    if scope == "SITE" and organization is None:
        organization = site.organization_unit
    return organization, site
