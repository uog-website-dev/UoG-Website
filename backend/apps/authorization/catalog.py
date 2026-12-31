"""Reviewed executable capabilities and repeatable standard role templates.

Adding a catalog entry is a code-reviewed capability change; enabling role
assignments at runtime never creates new executable operations.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Capability:
    code: str
    name: str
    description: str
    module: str
    resource_type: str
    action: str
    risk: str = "LOW"
    delegable: bool = True


CAPABILITIES = (
    Capability("menu.read", "View menus", "See a site's menus and their links.", "content", "menu", "read"),
    Capability("menu.write", "Edit menus", "Create menus and change their links before they go live.", "content", "menu", "write", "HIGH", False),
    Capability("menu.publish", "Publish menus", "Turn menus on or off on the public site and change live menus.", "content", "menu", "publish", "HIGH", False),
    Capability("platform.dashboard.view", "View dashboard", "See the overview dashboard.", "platform", "dashboard", "view", "HIGH", False),
    Capability("platform.sites.manage_registry", "Manage site templates and modules", "Change the site templates and modules available to every site.", "sites", "registry", "manage", "CRITICAL", False),
    Capability("platform.organizations.view", "View organizations", "See colleges, departments and other organization units.", "organizations", "organization", "view"),
    Capability("platform.organizations.create", "Create organizations", "Add new organization units.", "organizations", "organization", "create", "HIGH", False),
    Capability("platform.organizations.update", "Edit organizations", "Change organization details, and deactivate or archive them.", "organizations", "organization", "update", "HIGH", False),
    Capability("platform.users.view", "View people", "See user accounts and the roles they hold.", "users", "user", "view"),
    Capability("platform.users.assign_roles", "Manage access", "Create accounts, and give or remove roles.", "users", "role_assignment", "manage", "CRITICAL", False),
    Capability("platform.roles.view", "View roles", "See roles and the permissions they include.", "roles", "role", "view"),
    Capability("platform.roles.create", "Create roles", "Add new custom roles.", "roles", "role", "create", "HIGH", False),
    Capability("platform.roles.update", "Edit roles", "Rename custom roles and turn them on or off.", "roles", "role", "update", "HIGH", False),
    Capability("platform.roles.assign_permissions", "Choose role permissions", "Choose which permissions a custom role includes.", "roles", "role_permission", "manage", "CRITICAL", False),
    Capability("sites.view", "View sites", "See sites and their domains, modules and settings.", "sites", "site", "view"),
    Capability("sites.create", "Create sites", "Add new sites.", "sites", "site", "create", "HIGH", False),
    Capability("sites.update", "Edit sites", "Change site settings, domains and modules, and activate, suspend or archive sites.", "sites", "site", "update", "HIGH", False),
    Capability("content.pages.view", "View pages", "See the pages of a site, including drafts.", "content", "page", "view"),
    Capability("content.pages.create", "Create pages", "Add new draft pages.", "content", "page", "create"),
    Capability("content.pages.update", "Edit pages", "Change the content of pages.", "content", "page", "update"),
    Capability("content.pages.delete", "Delete pages", "Delete pages.", "content", "page", "delete", risk="HIGH", delegable=False),
    Capability("content.pages.publish", "Publish pages", "Publish and unpublish pages.", "content", "page", "publish", risk="HIGH", delegable=False),
    Capability("content.posts.view", "View posts", "See news and other posts, including drafts.", "content", "post", "view"),
    Capability("content.posts.create", "Create posts", "Add new draft posts.", "content", "post", "create"),
    Capability("content.posts.update", "Edit posts", "Change the content of posts.", "content", "post", "update"),
    Capability("content.posts.delete", "Delete posts", "Delete posts.", "content", "post", "delete", "HIGH", False),
    Capability("content.posts.publish", "Publish posts", "Open the posts publishing view. The site's publishing workflow decides who can publish.", "content", "post", "publish", "HIGH", False),
    Capability("content.documents.view", "View documents", "See a site's documents.", "content", "document", "view"),
    Capability("content.documents.create", "Create documents", "Add new draft documents.", "content", "document", "create"),
    Capability("content.documents.update", "Edit documents", "Change documents and their details.", "content", "document", "update"),
    Capability("content.documents.delete", "Delete documents", "Delete documents.", "content", "document", "delete", "HIGH", False),
    Capability("content.documents.publish", "Publish documents", "Open the documents publishing view. The site's publishing workflow decides who can publish.", "content", "document", "publish", "HIGH", False),
    Capability("content.media.view", "View media", "See images and files in the media library, and where they are used.", "content", "media", "view"),
    Capability("content.media.upload", "Manage media", "Upload images and files, edit their details and place them on pages.", "content", "media", "upload", "HIGH", False),
    Capability("content.media.delete", "Archive media", "Archive images and files. Archived items stay on record.", "content", "media", "delete", "HIGH", False),
    Capability("whoswho.review", "Review Who's Who", "Review profiles in this Site's Who's Who workflow.", "whoswho", "profile", "review", "HIGH", False),
    Capability("whoswho.approve", "Approve Who's Who", "Approve profiles in this Site's Who's Who workflow.", "whoswho", "profile", "approve", "HIGH", False),
    Capability("whoswho.publish", "Publish Who's Who", "Publish profiles in this Site's Who's Who workflow.", "whoswho", "profile", "publish", "HIGH", False),
    Capability("payments.view", "View UoGPay payments", "See UoGPay transactions, receipts and payment reports for this Site.", "payments", "transaction", "view", "HIGH", False),
    Capability("payments.verify", "Verify UoGPay payments", "Verify, reject and reconcile UoGPay payments against bank or provider records.", "payments", "transaction", "verify", "HIGH", False),
    Capability("payments.manage", "Manage UoGPay", "Manage UoGPay categories, services, prices and payment methods.", "payments", "catalog", "manage", "HIGH", False),
    Capability("gebeya.view", "View UoGGebeya", "See the university shop catalogue, orders and reports for this Site.", "gebeya", "order", "view", "HIGH", False),
    Capability("gebeya.manage", "Manage UoGGebeya", "Manage shop categories, products, prices, stock and store settings.", "gebeya", "product", "manage", "HIGH", False),
    Capability("gebeya.fulfill", "Fulfill UoGGebeya orders", "Confirm payment, prepare and fulfill university shop orders.", "gebeya", "order", "fulfill", "HIGH", False),
    Capability("gebeya.audit", "Audit UoGGebeya", "Review shop catalogue, orders and sales reports without changing them.", "gebeya", "order", "audit", "HIGH", False),
    Capability("events.manage_assigned", "Manage assigned events", "Run the events an administrator assigns to you: details, schedule, registrations, badges, attendance and gallery.", "events", "event", "manage"),
    Capability("audit.logs.view", "View activity history", "See who changed what, and who was allowed or refused access.", "audit", "audit_event", "view", risk="HIGH", delegable=False),
    Capability("audit.logs.export", "Export activity history", "Download the activity history.", "audit", "audit_event", "export", risk="HIGH", delegable=False),
)

CAPABILITY_CODES = frozenset(item.code for item in CAPABILITIES)

PLATFORM_ADMIN = frozenset({
    "content.media.view", "content.media.upload", "content.media.delete",
    "menu.read", "menu.write", "menu.publish",
    "platform.dashboard.view", "platform.sites.manage_registry",
    "platform.organizations.view", "platform.organizations.create", "platform.organizations.update",
    "platform.users.view", "platform.users.assign_roles", "platform.roles.view", "platform.roles.create",
    "platform.roles.update", "platform.roles.assign_permissions", "sites.view", "sites.create", "sites.update",
    "content.pages.view", "content.pages.create", "content.pages.update", "content.pages.delete", "content.pages.publish",
    "content.posts.view", "content.posts.create", "content.posts.update", "content.posts.delete", "content.posts.publish",
    "content.documents.view", "content.documents.create", "content.documents.update", "content.documents.delete", "content.documents.publish",
    "audit.logs.view", "audit.logs.export",
})
ORG_ADMIN = frozenset({
    "menu.read", "menu.write", "menu.publish",
    "platform.dashboard.view", "platform.organizations.view", "platform.organizations.update",
    "platform.users.view", "platform.users.assign_roles", "platform.roles.view", "sites.view", "sites.create", "sites.update",
    "content.pages.view", "content.pages.create", "content.pages.update",
    "content.pages.delete", "content.pages.publish",
    "content.posts.view", "content.posts.create", "content.posts.update",
    "content.posts.delete", "content.posts.publish",
    "content.documents.view", "content.documents.create", "content.documents.update", "content.documents.delete", "content.documents.publish",
})
SITE_ADMIN = frozenset({
    "content.media.view", "content.media.upload", "content.media.delete",
    "menu.read", "menu.write", "menu.publish",
    "platform.dashboard.view", "platform.users.view", "platform.users.assign_roles", "sites.view", "sites.update",
    "content.pages.view", "content.pages.create", "content.pages.update",
    "content.pages.delete", "content.pages.publish",
    "content.posts.view", "content.posts.create", "content.posts.update",
    "content.posts.delete", "content.posts.publish",
    "content.documents.view", "content.documents.create", "content.documents.update", "content.documents.delete", "content.documents.publish",
    "audit.logs.view", "audit.logs.export",
})
EDITOR = frozenset({
    "sites.view", "content.media.view", "content.media.upload",
    "menu.read", "menu.write",
    "content.pages.view", "content.pages.create", "content.pages.update",
    "content.posts.view", "content.posts.create", "content.posts.update",
    "content.documents.view", "content.documents.create", "content.documents.update",
})
REVIEWER = frozenset({"sites.view", "content.media.view", "content.pages.view", "content.posts.view", "content.documents.view", "menu.read"})
PUBLISHER = frozenset({
    "sites.view", "content.media.view",
    "content.pages.view", "content.pages.publish",
    "content.posts.view", "content.posts.publish",
    "content.documents.view", "content.documents.publish",
    "menu.read", "menu.publish",
})
# Event Managers reach only the Events they are assigned to (EventManagerAssignment).
EVENT_MANAGER = frozenset({
    "sites.view", "events.manage_assigned", "content.media.view", "content.media.upload",
})
VIEWER = frozenset({
    "menu.read",
    "platform.dashboard.view", "platform.organizations.view", "platform.users.view", "platform.roles.view",
    "sites.view", "content.pages.view", "content.posts.view",
    "content.documents.view",
})

STANDARD_ROLES = (
    ("platform-administrator", "Platform Administrator", "Runs the whole platform: organizations, sites, people, roles and activity history.", PLATFORM_ADMIN),
    ("organization-administrator", "Organization Administrator", "Manages one organization, its sub-organizations, their sites and people.", ORG_ADMIN),
    ("site-administrator", "Site Administrator", "Manages one site: its content, settings and people.", SITE_ADMIN),
    ("editor", "Editor", "Creates and edits content, but cannot publish.", EDITOR),
    ("reviewer", "Reviewer", "Reads content to review it before it is published.", REVIEWER),
    ("publisher", "Publisher", "Publishes content that is ready.", PUBLISHER),
    ("whoswho-reviewer", "Who's Who Reviewer", "Can review Who's Who profiles on the assigned Site.", frozenset({"sites.view", "whoswho.review"})),
    ("whoswho-approver", "Who's Who Approver", "Can approve Who's Who profiles on the assigned Site.", frozenset({"sites.view", "whoswho.approve"})),
    ("whoswho-publisher", "Who's Who Publisher", "Can publish Who's Who profiles on the assigned Site.", frozenset({"sites.view", "whoswho.publish"})),
    ("payments-officer", "UoGPay Finance Officer", "Views, verifies and reconciles UoGPay payments on the assigned Site.", frozenset({"sites.view", "payments.view", "payments.verify"})),
    ("payments-administrator", "UoGPay Administrator", "Manages the UoGPay catalogue, payment methods and payments on the assigned Site.", frozenset({"sites.view", "payments.view", "payments.verify", "payments.manage"})),
    ("gebeya-administrator", "UoGGebeya Administrator", "Runs the university shop: catalogue, orders, fulfillment and reports on the assigned Site.", frozenset({"sites.view", "gebeya.view", "gebeya.manage", "gebeya.fulfill", "gebeya.audit"})),
    ("gebeya-product-manager", "UoGGebeya Product Manager", "Manages shop categories, products, prices and stock on the assigned Site.", frozenset({"sites.view", "gebeya.view", "gebeya.manage"})),
    ("gebeya-auditor", "UoGGebeya Auditor", "Reviews the university shop catalogue, orders and reports without changing them.", frozenset({"sites.view", "gebeya.view", "gebeya.audit"})),
    ("event-manager", "Event Manager", "Runs the events an administrator assigns to them, and nothing else on the site.", EVENT_MANAGER),
    ("viewer", "Viewer", "Can look, but not change anything.", VIEWER),
)

# Roles a Site may grant through Site user management. Platform and organization
# administrators stay out of SITE scope and are managed only at their own scopes.
SITE_MEMBERSHIP_ROLE_CODES = frozenset({
    "site-administrator",
    "editor",
    "publisher",
    "reviewer",
    "whoswho-reviewer",
    "whoswho-approver",
    "whoswho-publisher",
    "event-manager",
    "payments-officer",
    "payments-administrator",
    "gebeya-administrator",
    "gebeya-product-manager",
    "gebeya-auditor",
    "viewer",
})


def capability_for(code):
    """Return registered capability or None; database-only codes never execute."""
    return next((capability for capability in CAPABILITIES if capability.code == code), None)
