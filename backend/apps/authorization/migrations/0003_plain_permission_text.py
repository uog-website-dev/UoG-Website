"""Plain-language permission and role text; retire six catalog codes no API checks.

Only rows that still carry the previous wording are changed, so later edits
are kept. Retired permissions stay on record but inactive, as seed_rbac does
for codes removed from the catalog. Reversible.
"""
from django.db import migrations

# code: ((old name, old description), (new name, new description))
PERMISSIONS = {'audit.logs.export': (('Export audit logs', 'Export audit history.'), ('Export activity history', 'Download the activity history.')),
 'audit.logs.view': (('View audit logs', 'Inspect authorization and platform audit history.'),
                     ('View activity history', 'See who changed what, and who was allowed or refused access.')),
 'content.documents.create': (('Create documents', 'Create draft documents within assigned Site scope.'), ('Create documents', 'Add new draft documents.')),
 'content.documents.delete': (('Delete documents', 'Delete documents under the Site retention and audit policy.'), ('Delete documents', 'Delete documents.')),
 'content.documents.publish': (('Publish documents', 'Show the Documents section to a publisher; CMS publisher grant is required.'),
                               ('Publish documents', "Open the documents publishing view. The site's publishing workflow decides who can publish.")),
 'content.documents.update': (('Update documents', 'Edit documents within assigned Site scope.'), ('Edit documents', 'Change documents and their details.')),
 'content.documents.view': (('View documents', 'Read Site-owned document records.'), ('View documents', "See a site's documents.")),
 'content.media.delete': (('Archive media', 'Archive Site assets without deleting storage identity or references.'),
                          ('Archive media', 'Archive images and files. Archived items stay on record.')),
 'content.media.upload': (('Manage media', 'Register stored objects, edit metadata and manage Page placement references in this Site.'),
                          ('Manage media', 'Upload images and files, edit their details and place them on pages.')),
 'content.media.view': (('View media', 'Read Site-owned asset metadata and placement references.'),
                        ('View media', 'See images and files in the media library, and where they are used.')),
 'content.pages.create': (('Create pages', 'Create unpublished pages within assigned site scope.'), ('Create pages', 'Add new draft pages.')),
 'content.pages.delete': (('Delete pages', 'Delete pages in the current API; no review workflow state exists.'), ('Delete pages', 'Delete pages.')),
 'content.pages.publish': (('Publish pages', 'Set page publication state; the current model has no review prerequisite.'),
                           ('Publish pages', 'Publish and unpublish pages.')),
 'content.pages.update': (('Update pages', 'Edit pages within assigned site scope.'), ('Edit pages', 'Change the content of pages.')),
 'content.pages.view': (('View pages', 'Read published pages and administer pages within assigned site scope.'),
                        ('View pages', 'See the pages of a site, including drafts.')),
 'content.posts.create': (('Create posts', 'Create draft posts within assigned Site scope.'), ('Create posts', 'Add new draft posts.')),
 'content.posts.delete': (('Delete posts', 'Delete posts within assigned Site scope.'), ('Delete posts', 'Delete posts.')),
 'content.posts.publish': (('Publish posts', 'Show the Posts section to a publisher. Publishing still requires the Site CMS publisher role.'),
                           ('Publish posts', "Open the posts publishing view. The site's publishing workflow decides who can publish.")),
 'content.posts.update': (('Update posts', 'Edit posts within assigned Site scope.'), ('Edit posts', 'Change the content of posts.')),
 'content.posts.view': (('View posts', 'Read posts within assigned Site scope.'), ('View posts', 'See news and other posts, including drafts.')),
 'menu.publish': (('Publish menus', 'Activate/deactivate menus and authorize edits to active menu structures.'),
                  ('Publish menus', 'Turn menus on or off on the public site and change live menus.')),
 'menu.read': (('Read menus', 'Inspect menus and menu items within assigned Site scope.'), ('View menus', "See a site's menus and their links.")),
 'menu.write': (('Write menus', 'Create draft menus and edit menu structures within assigned Site scope.'),
                ('Edit menus', 'Create menus and change their links before they go live.')),
 'platform.dashboard.view': (('View platform dashboard', 'Read platform aggregate overview.'), ('View dashboard', 'See the overview dashboard.')),
 'platform.organizations.create': (('Create organizations', 'Create institutional OrganizationUnits.'),
                                   ('Create organizations', 'Add new organization units.')),
 'platform.organizations.update': (('Update organizations', 'Update and transition OrganizationUnits.'),
                                   ('Edit organizations', 'Change organization details, and deactivate or archive them.')),
 'platform.organizations.view': (('View organizations', 'Read OrganizationUnit administration records.'),
                                 ('View organizations', 'See colleges, departments and other organization units.')),
 'platform.roles.assign_permissions': (('Assign role permissions', 'Set permissions on eligible custom roles.'),
                                       ('Choose role permissions', 'Choose which permissions a custom role includes.')),
 'platform.roles.create': (('Create roles', 'Create eligible custom roles.'), ('Create roles', 'Add new custom roles.')),
 'platform.roles.update': (('Update roles', 'Update eligible custom role metadata/status.'), ('Edit roles', 'Rename custom roles and turn them on or off.')),
 'platform.roles.view': (('View roles', 'Read application roles and their permissions.'), ('View roles', 'See roles and the permissions they include.')),
 'platform.sites.manage_registry': (('Manage global site registry', 'Manage global site templates and module capabilities.'),
                                    ('Manage site templates and modules', 'Change the site templates and modules available to every site.')),
 'platform.users.assign_roles': (('Assign user roles', 'Grant and revoke scoped application roles.'),
                                 ('Manage access', 'Create accounts, and give or remove roles.')),
 'platform.users.view': (('View users', 'Inspect platform user identities.'), ('View people', 'See user accounts and the roles they hold.')),
 'sites.create': (('Create sites', 'Create a Site.'), ('Create sites', 'Add new sites.')),
 'sites.update': (('Update sites', 'Update Site settings, domains, modules and lifecycle.'),
                  ('Edit sites', 'Change site settings, domains and modules, and activate, suspend or archive sites.')),
 'sites.view': (('View sites', 'Read Site, domain, module and template administration.'), ('View sites', 'See sites and their domains, modules and settings.'))}

# code: (old description, new description)
ROLES = {'editor': ('Create and edit content; cannot approve or publish.', 'Creates and edits content, but cannot publish.'),
 'organization-administrator': ('Organization-scoped administration; does not grant cross-organization authority.',
                                'Manages one organization, its sub-organizations, their sites and people.'),
 'platform-administrator': ('Narrow platform-wide governance and audit authority.',
                            'Runs the whole platform: organizations, sites, people, roles and activity history.'),
 'publisher': ('Publish content only where the workflow allows it.', 'Publishes content that is ready.'),
 'reviewer': ('Read current content. Approval uses a Site CMS reviewer assignment.', 'Reads content to review it before it is published.'),
 'site-administrator': ('Site-scoped administration; does not grant other-site authority.', 'Manages one site: its content, settings and people.'),
 'viewer': ('Read explicitly granted resources only.', 'Can look, but not change anything.')}

RETIRED = ['content.menus.manage', 'content.menus.view', 'content.pages.approve', 'content.pages.submit_review', 'content.posts.approve', 'content.posts.submit_review']


def forwards(apps, schema_editor):
    Permission = apps.get_model("authorization", "Permission")
    Role = apps.get_model("authorization", "Role")
    for code, ((old_name, old_description), (name, description)) in PERMISSIONS.items():
        Permission.objects.filter(code=code, name=old_name).update(name=name)
        Permission.objects.filter(code=code, description=old_description).update(description=description)
    for code, (old_description, description) in ROLES.items():
        Role.objects.filter(code=code, is_system=True, description=old_description).update(description=description)
    Permission.objects.filter(code__in=RETIRED, is_system=True).update(is_active=False)


def backwards(apps, schema_editor):
    Permission = apps.get_model("authorization", "Permission")
    Role = apps.get_model("authorization", "Role")
    for code, ((old_name, old_description), (name, description)) in PERMISSIONS.items():
        Permission.objects.filter(code=code, name=name).update(name=old_name)
        Permission.objects.filter(code=code, description=description).update(description=old_description)
    for code, (old_description, description) in ROLES.items():
        Role.objects.filter(code=code, is_system=True, description=description).update(description=old_description)
    Permission.objects.filter(code__in=RETIRED, is_system=True).update(is_active=True)


class Migration(migrations.Migration):
    dependencies = [("authorization", "0002_remove_userroleassignment_auth_assignment_live_uniq_and_more")]
    operations = [migrations.RunPython(forwards, backwards)]
