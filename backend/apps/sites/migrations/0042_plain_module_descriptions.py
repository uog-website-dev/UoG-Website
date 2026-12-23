"""Replace technical module descriptions with plain ones for administrators.

The descriptions are shown in the Admin Console (module list and each Site's
Modules page), so they describe what a module does for a Site rather than how
it is built. Only rows still holding the old wording are updated, so a
description an administrator has since edited is left alone.
"""
from django.db import migrations

DESCRIPTIONS = {
    "COURSE_CATALOG": (
        "Site-scoped academic programs and course catalog with University Main aggregation.",
        "Academic programs, courses and curricula for this Site.",
    ),
    "DOCUMENTS": (
        "Site-owned document records and publishing workflow. Requires MEDIA.",
        "Publish documents such as forms, reports and policies. Needs Media.",
    ),
    "EVENTS": (
        "Site Event Management: configure, publish and administer Site-owned Events.",
        "Create and publish events, with registration, agenda and speakers.",
    ),
    "JOB_NOTICE_BOARD": (
        "Site Job Notice Board: configure vacancy board defaults, archive visibility, timezone, public route, organization scope, and optional University Main aggregation.",
        "Post job vacancies and follow-up notices for applicants.",
    ),
    "MEDIA": (
        "Site-owned asset metadata and Page revision placement references. Object upload and public delivery remain separate capabilities.",
        "Upload and manage images and files used on this Site.",
    ),
    "MENUS": (
        "Site-owned menu trees. Editing requires the module to be enabled for the Site; disabling it keeps existing rows.",
        "Build the navigation menus shown on this Site.",
    ),
    "PAGES": (
        "Site-scoped page authoring and published-only public delivery APIs.",
        "Create, review and publish the pages of this Site.",
    ),
    "POSTS": (
        "Site-scoped post authoring and taxonomy administration. Editing requires the module to be enabled for the Site; disabling it keeps existing rows.",
        "Write and publish news and announcements with categories and tags.",
    ),
    "STAFF_DIRECTORY": (
        "Site Staff Directory: configure directory presentation, public route, organization scope, and optional University Main aggregation eligibility.",
        "List staff with their profiles, roles and contact details.",
    ),
    "VISUAL_BUILDER": (
        "Visual Page composition for Site Pages. Requires PAGES on the same Site.",
        "Design pages visually with drag-and-drop sections. Needs Pages.",
    ),
}


def _apply(apps, index_from, index_to):
    Module = apps.get_model("sites", "Module")
    for code, texts in DESCRIPTIONS.items():
        Module.objects.filter(code=code, description=texts[index_from]).update(
            description=texts[index_to],
        )


def forwards(apps, schema_editor):
    _apply(apps, 0, 1)


def backwards(apps, schema_editor):
    _apply(apps, 1, 0)


class Migration(migrations.Migration):
    dependencies = [("sites", "0041_remove_planned_modules")]

    operations = [migrations.RunPython(forwards, backwards)]
