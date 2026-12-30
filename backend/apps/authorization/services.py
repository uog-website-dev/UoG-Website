"""Central fail-closed authorization evaluation and audit services."""
from django.db import transaction
from django.utils import timezone

from apps.audit.context import current_audit_context

from .catalog import PLATFORM_ADMIN, capability_for
from .models import AuthorizationAuditEvent, Permission, UserRoleAssignment


@transaction.atomic
def record_decision(*, user, action, outcome, permission_code="", assignment=None,
                   role_code="", resource_type="", resource_id="", organization_id=None, site_id=None,
                   details=None, request=None):
    """Persist a bounded, secret-free authorization event."""
    context = current_audit_context()
    # Preserve the target even when access was granted through a broader assignment.
    if assignment:
        if organization_id is None:
            organization_id = assignment.organization_id
        if site_id is None:
            site_id = assignment.site_id
    return AuthorizationAuditEvent.objects.create(
        actor=user if user and getattr(user, "is_authenticated", False) else None,
        action=action[:80],
        outcome=outcome,
        permission_code=permission_code[:120],
        subject_user_id=str(assignment.user_id) if assignment else "",
        role_code=assignment.role.code if assignment else role_code[:80],
        scope=assignment.scope if assignment else "",
        organization_id=str(organization_id) if organization_id else "",
        site_id=str(site_id) if site_id else "",
        resource_type=resource_type[:80],
        resource_id=str(resource_id)[:120] if resource_id is not None else "",
        request_id=getattr(request, "request_id", None) or context.request_id,
        details=details if isinstance(details, dict) else {},
    )


def assignment_matches(assignment, *, organization_id=None, site_id=None, scope_cache=None):
    """A broad scope can cover descendants; narrower scopes never broaden."""
    if assignment.scope == UserRoleAssignment.Scope.PLATFORM:
        return True
    if assignment.scope == UserRoleAssignment.Scope.SITE:
        return site_id is not None and assignment.site_id == site_id
    if assignment.scope != UserRoleAssignment.Scope.ORGANIZATION or organization_id is None:
        return False
    # Reuse only structural lookups within this single evaluation. Membership,
    # role and permission liveness are still read from the DB on every call.
    scope_cache = {} if scope_cache is None else scope_cache
    if site_id is not None:
        from apps.sites.models import Site
        key = ("owner", site_id)
        if key not in scope_cache:
            scope_cache[key] = Site.objects.filter(pk=site_id).values_list("organization_unit_id", flat=True).first()
        owning_organization_id = scope_cache[key]
        if owning_organization_id is None or owning_organization_id != organization_id:
            return False
    if assignment.organization_id == organization_id:
        return True
    from apps.organizations.selectors.hierarchy import get_ancestors
    try:
        key = ("ancestors", organization_id)
        if key not in scope_cache:
            scope_cache[key] = {row.pk for row in get_ancestors(organization_id, include_self=True)}
        return assignment.organization_id in scope_cache[key]
    except Exception:
        return False


def permission_granted(user, permission_code, *, organization_id=None, site_id=None, request=None, audit=True):
    """Evaluate one registered active capability from database assignments.

    No token claims, Django groups, staff flags or client-supplied role names
    are authorization sources. Unknown catalog codes and unknown DB codes deny.
    """
    capability = capability_for(permission_code)
    if (not capability or not user or not getattr(user, "is_authenticated", False)
            or not getattr(user, "is_active", False)):
        if audit and user and getattr(user, "is_authenticated", False):
            record_decision(user=user, action="PERMISSION_CHECK", outcome="DENY", permission_code=permission_code,
                            site_id=site_id, organization_id=organization_id, request=request)
        return False
    try:
        permission = Permission.objects.get(code=permission_code, is_active=True, is_system=True)
    except Permission.DoesNotExist:
        if audit:
            record_decision(user=user, action="PERMISSION_CHECK", outcome="DENY", permission_code=permission_code,
                            site_id=site_id, organization_id=organization_id, request=request)
        return False

    # This is the only platform-wide bypass. It is an explicit, active,
    # database-backed assignment (never a Keycloak claim or Django staff flag)
    # and is recorded separately for review.
    from .access import is_platform_administrator
    if is_platform_administrator(user) and permission_code in PLATFORM_ADMIN:
        if audit:
            record_decision(user=user, action="PLATFORM_ADMIN_BYPASS", outcome="ALLOW",
                            permission_code=permission_code, organization_id=organization_id,
                            site_id=site_id, request=request)
        return True

    now = timezone.now()
    assignments = (
        UserRoleAssignment.objects.select_related("role")
        .filter(user=user, revoked_at__isnull=True, role__is_active=True,
                role__permission_links__permission_id=permission.pk)
        .filter(Q_expiry(now))
    )
    if organization_id is None and site_id is None:
        # A scope-less query is a platform-level query, not a wildcard. Only
        # platform grants (or the explicit platform-admin bypass above) apply.
        assignments = assignments.filter(scope=UserRoleAssignment.Scope.PLATFORM)
    scope_cache = {}
    for assignment in assignments:
        if not assignment_matches(assignment, organization_id=organization_id, site_id=site_id, scope_cache=scope_cache):
            continue
        if audit:
            record_decision(user=user, action="PERMISSION_CHECK", outcome="ALLOW", permission_code=permission_code,
                            assignment=assignment, site_id=site_id, organization_id=organization_id, request=request)
        return True
    if audit:
        record_decision(user=user, action="PERMISSION_CHECK", outcome="DENY", permission_code=permission_code,
                            site_id=site_id, organization_id=organization_id, request=request)
    return False


def Q_expiry(now):
    from django.db.models import Q
    return Q(expires_at__isnull=True) | Q(expires_at__gt=now)


def effective_permissions(user, *, organization_id=None, site_id=None):
    """Return registered active capability codes granted at a given scope."""
    return effective_permission_sets(user, [(organization_id, site_id)])[0]


def effective_permission_sets(user, scopes):
    """One live assignment snapshot for several scopes; never a persistent auth cache.

    Uses the same capability, bypass and scope rules as permission_granted.
    Prefetch once rather than executing a permission check per catalog entry.
    """
    if not user or not getattr(user, "is_authenticated", False) or not user.is_active:
        return [[] for _ in scopes]
    from django.db.models import Prefetch
    from .models import RolePermission
    registered = {code for code in Permission.objects.filter(is_active=True, is_system=True)
                  .values_list("code", flat=True) if capability_for(code)}
    assignments = list(UserRoleAssignment.objects.select_related("role").filter(
        user=user, revoked_at__isnull=True, role__is_active=True,
    ).filter(Q_expiry(timezone.now())).prefetch_related(Prefetch(
        "role__permission_links", queryset=RolePermission.objects.select_related("permission").filter(
            permission__is_active=True, permission__is_system=True,
        ), to_attr="live_permission_links",
    )))
    bypass = any(a.scope == UserRoleAssignment.Scope.PLATFORM and a.role.is_system
                 and a.role.code == "platform-administrator" for a in assignments)
    results = []
    scope_cache = {}
    for organization_id, site_id in scopes:
        granted = registered.intersection(PLATFORM_ADMIN) if bypass else set()
        for assignment in assignments:
            if organization_id is None and site_id is None and assignment.scope != UserRoleAssignment.Scope.PLATFORM:
                continue
            if assignment_matches(assignment, organization_id=organization_id, site_id=site_id, scope_cache=scope_cache):
                granted.update(link.permission.code for link in assignment.role.live_permission_links
                               if link.permission.code in registered)
        results.append(sorted(granted))
    return results


def assignment_target_scope(*, scope, organization=None, site=None):
    """Validate and normalize assignment scope for serializers/services."""
    if scope == UserRoleAssignment.Scope.PLATFORM:
        if organization is not None or site is not None:
            raise ValueError("Platform assignments cannot include an organization or site.")
        return {"scope": scope, "organization": None, "site": None}
    if scope == UserRoleAssignment.Scope.ORGANIZATION:
        if organization is None or site is not None:
            raise ValueError("Organization assignments require exactly one organization.")
        return {"scope": scope, "organization": organization, "site": None}
    if scope == UserRoleAssignment.Scope.SITE:
        if organization is None or site is None or site.organization_unit_id != organization.pk:
            raise ValueError("Site assignments require a site and its owning organization.")
        return {"scope": scope, "organization": organization, "site": site}
    raise ValueError("Unknown assignment scope.")
