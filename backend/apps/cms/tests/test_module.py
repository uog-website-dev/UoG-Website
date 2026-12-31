"""The CMS app loads, routes securely, and keeps module gates testable."""
import importlib
from pathlib import Path

import pytest
from django.apps import apps as django_apps
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.db import IntegrityError, connection, transaction
from django.db.migrations.loader import MigrationLoader
from django.urls import get_resolver

from apps.cms.models import Page, PageRedirect, SiteContent
from apps.sites.models import Module, ModuleDependency, SiteModule
from apps.sites.module_schema import empty_module_schema
from apps.sites.selectors.modules import capability_is_shipped, module_is_available, usable_modules
from apps.sites.services.modules import enable_module_for_site

CONTENT_CODES = {"PAGES", "POSTS", "MENUS", "DOCUMENTS"}


def test_cms_packages_import_and_application_loads():
    for suffix in (
        "", ".apps", ".models", ".page_sql", ".blocks", ".blocks_sql",
        ".workflow_sql", ".revision_sql",
        ".api", ".api.serializers", ".api.workflow", ".api.revisions",
        ".api.pages", ".api.documents", ".api.public",
        ".api.menus", ".api.menu_delivery", ".menu_api_sql", ".menu_cache",
        ".api.urls", ".api.sidebars", ".sidebar_models", ".services.sidebars",
        ".selectors", ".selectors.pages", ".services", ".services.pages",
        ".services.workflow", ".services.revisions",
        ".services.publication_cache", ".menu_models", ".migrations", ".tests",
        ".services.menus", ".services.menu_delivery", ".selectors.menus",
        ".selectors.menu_delivery", ".menu_sql",
    ):
        importlib.import_module(f"apps.cms{suffix}")
    config = django_apps.get_app_config("cms")
    assert config.name == "apps.cms"
    assert "apps.cms" in settings.INSTALLED_APPS
    assert {model.__name__ for model in config.get_models()} == {
        "SiteContent", "Page", "PageRedirect", "Document", "LegacyCMSRoleReconciliation",
        "ContentWorkflowTransition", "PublishedContentSnapshot",
        "ContentRevision", "SitePublicationVersion",
        "Menu", "MenuItem", "MenuInheritance", "MenuDeliveryVersion", "MenuLocationAssignment",
        "SectionTemplate", "ContactSubmission", "Sidebar",
    }


def test_cms_mounts_scoped_workflow_revision_admin_and_public_routes():
    assert "cms" in get_resolver().namespace_dict
    urls = importlib.import_module("apps.cms.api.urls")
    assert {
        pattern.name for pattern in urls.urlpatterns
    } == {
        "content-workflow",
        "content-workflow-history",
        "content-revision-list", "content-revision-detail",
        "content-revision-restore",
    }
    site_urls = importlib.import_module("apps.sites.api.urls")
    assert any("pages" in str(pattern.pattern) for pattern in site_urls.urlpatterns)
    context_urls = importlib.import_module("apps.sites.api.context_urls")
    assert {
        "site-context", "public-menus", "public-page-list", "public-homepage",
        "public-page-detail", "public-post-list", "public-post-detail", "public-media-image",
        "public-document-list", "public-document-categories",
    } <= {pattern.name for pattern in context_urls.urlpatterns}



def test_django_check_passes():
    call_command("check")


@pytest.mark.django_db
def test_cms_migrations_are_repeatable_and_applied():
    call_command("makemigrations", "cms", "--check", "--dry-run", verbosity=0)
    call_command("migrate", "--check", verbosity=0)
    loader = MigrationLoader(connection, ignore_no_migrations=True)
    assert ("cms", "0001_initial") in loader.disk_migrations
    assert ("cms", "0001_initial") in loader.applied_migrations
    migration = loader.disk_migrations[("cms", "0001_initial")]
    # The content table must exist only after the Site table it depends on.
    assert ("sites", "0007_sitedomain_audit") in migration.dependencies
    # P2-CMS-002 adds Page/PageRedirect and the route-rule trigger.
    page_migration = next(
        name for app, name in loader.disk_migrations if app == "cms" and name.startswith("0002_")
    )
    assert ("cms", page_migration) in loader.applied_migrations
    page_graph = loader.disk_migrations[("cms", page_migration)]
    assert ("cms", "0001_initial") in page_graph.dependencies
    operations = [type(operation).__name__ for operation in page_graph.operations]
    assert "RunSQL" in operations  # cms_validate_page trigger rules
    workflow_migration = next(
        name for app, name in loader.disk_migrations
        if app == "cms" and name.startswith("0004_")
    )
    workflow_graph = loader.disk_migrations[("cms", workflow_migration)]
    assert ("cms", workflow_migration) in loader.applied_migrations
    assert ("audit", "0002_common_writer") in workflow_graph.dependencies
    assert "RunSQL" in [
        type(operation).__name__ for operation in workflow_graph.operations
    ]
    revision_graph = loader.disk_migrations[("cms", "0006_sitecontent_revision_number_contentrevision")]
    assert ("cms", "0006_sitecontent_revision_number_contentrevision") in loader.applied_migrations
    assert "RunSQL" in [
        type(operation).__name__ for operation in revision_graph.operations
    ]
    assert ("cms", "0007_sitepublicationversion_pages_module") in loader.applied_migrations
    assert ("cms", "0008_menu_menuitem") in loader.disk_migrations
    assert ("cms", "0008_menu_menuitem") in loader.applied_migrations
    assert ("cms", "0009_menu_integrity") in loader.applied_migrations
    assert ("cms", "0010_menu_api_contract") in loader.applied_migrations
    pages_graph = loader.disk_migrations[
        ("cms", "0007_sitepublicationversion_pages_module")
    ]
    assert any(
        type(operation).__name__ == "RunSQL"
        for operation in pages_graph.operations
    )


@pytest.mark.django_db
def test_content_modules_are_platform_available_without_site_activation():
    assert CONTENT_CODES <= set(Module.objects.values_list("code", flat=True))
    for code in CONTENT_CODES:
        module = Module.objects.get(code=code)
        assert module.status == "IMPLEMENTED"
        assert module.is_enabled is True
        assert capability_is_shipped(code)
    # Planned registry rows stay unusable until their implementation ships.
    planned = Module.objects.create(
        code="UNSHIPPED", name="Unshipped", description="Registered but not implemented.",
    )
    assert planned.status == "PLANNED"
    assert not capability_is_shipped(planned.code)
    planned.status = "IMPLEMENTED"
    with pytest.raises(ValidationError):
        planned.save()
    assert CONTENT_CODES <= set(usable_modules().values_list("code", flat=True))
    assert set(SiteModule.objects.values_list("module__code", flat=True)) <= {"AUDIT"}


@pytest.mark.django_db
def test_registry_database_gates_activation():
    planned = Module.objects.create(
        code="UNSHIPPED", name="Unshipped", description="Registered but not implemented.",
    )
    with pytest.raises(IntegrityError), transaction.atomic():
        Module.objects.filter(pk=planned.pk).update(status="IMPLEMENTED")
    with pytest.raises(IntegrityError), transaction.atomic():
        Module.objects.filter(pk=planned.pk).update(is_enabled=True)
    planned.refresh_from_db()
    assert planned.status == "PLANNED" and planned.is_enabled is False


@pytest.mark.django_db
def test_a_site_cannot_enable_a_planned_module(sites):
    site, _ = sites
    module = Module.objects.create(
        code="UNSHIPPED", name="Unshipped", description="Registered but not implemented.",
    )
    with pytest.raises(ValidationError):
        enable_module_for_site(site.pk, module.pk)
    with pytest.raises(IntegrityError), transaction.atomic():
        SiteModule.objects.bulk_create([SiteModule(site=site, module=module)])
    assert set(SiteModule.objects.values_list("module__code", flat=True)) <= {"AUDIT"}


@pytest.mark.django_db
def test_documents_is_optional_and_requires_media(sites):
    from apps.sites.services.modules import disable_module_for_site, enable_module_for_site

    site, _ = sites
    documents = Module.objects.get(code="DOCUMENTS")
    media = Module.objects.get(code="MEDIA")
    media.is_enabled = True
    media.save(update_fields=("is_enabled",))
    assert ModuleDependency.objects.filter(module=documents, requires=media).exists()
    assert not SiteModule.objects.filter(site=site, module=documents, is_enabled=True).exists()
    with pytest.raises(ValidationError, match="MEDIA"):
        enable_module_for_site(site.pk, documents.pk)
    enable_module_for_site(site.pk, media.pk)
    enable_module_for_site(site.pk, documents.pk)
    assert module_is_available(site.pk, "DOCUMENTS")
    with pytest.raises(ValidationError, match="DOCUMENTS"):
        disable_module_for_site(site.pk, media.pk)
    disable_module_for_site(site.pk, documents.pk)
    assert not module_is_available(site.pk, "DOCUMENTS")


def test_documented_strategy_matches_the_migration():
    doc = Path(settings.BASE_DIR).parent / "docs" / "architecture" / "cms-content-data-model.md"
    if not doc.exists():
        pytest.skip("The runtime image ships code only; docs live in the checkout.")
    text = doc.read_text(encoding="utf-8")
    for model in (SiteContent, Page, PageRedirect):
        for index in model._meta.indexes:
            assert index.name in text, f"{index.name} is undocumented"
    # Content-table indexes lead with the ownership column; the Page table
    # has no site column (multi-table child), so its index leads with parent
    # and the cross-table route key lives in the documented trigger instead.
    assert all(index.fields[0] == "site" for index in SiteContent._meta.indexes)
    assert all(index.fields[0] == "parent" for index in Page._meta.indexes)
    assert "no per-Site database or schema" in " ".join(text.split())
    for rule in (
        "page_route_uniq", "page_homepage_uniq", "page_acyclic",
        "cms_validate_page",
    ):
        assert rule in text, f"the {rule} rule is undocumented"
