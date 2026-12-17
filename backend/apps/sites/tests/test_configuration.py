"""Versioned Site configuration: defaults, isolation, rejection and audit."""
import pytest
import uuid
from unittest.mock import patch
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.contrib.auth import get_user_model

from apps.audit.models import AuditEvent
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.configuration import CURRENT_SCHEMA_VERSION, default_configuration, upgrade_configuration
from apps.sites.models import Site
from apps.sites.services.configuration import apply_site_configuration
from apps.sites.services.lifecycle import activate_site
from apps.media.models import MediaAsset
from apps.media.services import _media_write_session

pytestmark = pytest.mark.django_db


@pytest.fixture
def owners():
    university, _ = OrganizationType.objects.get_or_create(code="UNIVERSITY", defaults={"name": "University"})
    college, _ = OrganizationType.objects.get_or_create(code="COLLEGE", defaults={"name": "College"})
    root = OrganizationUnit.objects.create(code="UOG", name="University of Gondar", organization_type=university)
    informatics = OrganizationUnit.objects.create(code="CI", name="College of Informatics", organization_type=college, parent=root)
    return root, informatics


def create_site(owner, code, **overrides):
    return Site.objects.create(organization_unit=owner, code=code, name=f"{code} website", **overrides)


def ready_logo(site, user):
    with _media_write_session(user, site.pk):
        asset = MediaAsset.objects.create(
            site=site, storage_reference=f"platform-private:sites/{site.pk}/logo/{uuid.uuid4()}",
            original_filename="logo.png", detected_mime="image/png", byte_count=100,
            checksum="a" * 64, status="PENDING", width=64, height=64,
            created_by=user, updated_by=user,
        )
        asset.status = "READY"
        asset.save(update_fields=("status",))
    return asset


def test_new_site_persists_independent_schema_defaults(owners):
    root, college = owners
    first = create_site(college, "INFORMATICS")
    second = create_site(root, "MAIN", default_language="am")
    first.refresh_from_db()
    second.refresh_from_db()
    assert first.configuration == default_configuration("en-us")
    assert second.configuration["schema_version"] == CURRENT_SCHEMA_VERSION
    assert second.configuration["language"]["enabled"] == ["am"]
    assert second.configuration["identity"]["logo_ref"] is None
    assert first.configuration is not second.configuration


@pytest.mark.parametrize("theme", ["institutional", "blue", "navy-blue", "high-contrast"])
def test_public_theme_presets_persist_without_changing_another_site(owners, theme):
    target = create_site(owners[1], "THEME_TARGET")
    other = create_site(owners[1], "THEME_OTHER")
    original = other.configuration
    apply_site_configuration(target.pk, {"presentation": {"theme": theme}})
    target.refresh_from_db()
    other.refresh_from_db()
    assert target.configuration["presentation"]["theme"] == theme
    assert other.configuration == original


def test_database_rejects_unapproved_theme_without_side_effects(owners):
    target = create_site(owners[1], "THEME_GUARD")
    original = target.configuration
    invalid = {**original, "presentation": {**original["presentation"], "theme": "javascript:alert(1)"}}
    with pytest.raises(IntegrityError), transaction.atomic():
        Site.objects.filter(pk=target.pk).update(configuration=invalid)
    target.refresh_from_db()
    assert target.configuration == original


def test_theme_migration_rollback_requires_compatible_assignments(owners):
    from importlib import import_module
    from django.apps import apps
    from django.db import connection
    migration = import_module("apps.sites.migrations.0037_public_theme_presets")
    target = create_site(owners[1], "THEME_ROLLBACK")
    apply_site_configuration(target.pk, {"presentation": {"theme": "blue"}})
    with connection.schema_editor() as editor:
        with pytest.raises(RuntimeError, match="Select Institutional"):
            migration.reverse(apps, editor)
        apply_site_configuration(target.pk, {"presentation": {"theme": "institutional"}})
        try:
            migration.reverse(apps, editor)
            migration.forward(apps, editor)
        finally:
            migration.forward(apps, editor)
    apply_site_configuration(target.pk, {"presentation": {"theme": "navy-blue"}})
    target.refresh_from_db()
    assert target.configuration["presentation"]["theme"] == "navy-blue"


def test_partial_update_changes_only_the_selected_site(owners):
    college = owners[1]
    target = create_site(college, "TARGET")
    other = create_site(college, "OTHER")
    original = other.configuration
    user = get_user_model().objects.create_user(username="site-brand-owner")
    logo = ready_logo(target, user)
    with patch("apps.sites.services.configuration.module_is_available", return_value=True):
        updated = apply_site_configuration(target.pk, {
            "identity": {"display_name": "College of Informatics", "logo_ref": logo.pk.hex},
            "presentation": {"theme": "high-contrast"},
            "language": {"enabled": ["en-us", "am"]},
            "navigation": {"items": [{"code": "HOME", "label": "Home", "path": "/"}]},
            "behavior": {"show_search": True},
        })
    updated.refresh_from_db()
    other.refresh_from_db()
    assert updated.configuration["identity"]["display_name"] == "College of Informatics"
    assert updated.configuration["identity"]["logo_ref"] == logo.pk.hex
    assert updated.configuration["identity"]["favicon_ref"] is None
    assert updated.configuration["presentation"]["theme"] == "high-contrast"
    assert updated.configuration["language"]["enabled"] == ["en-us", "am"]
    assert updated.configuration["navigation"]["items"][0]["path"] == "/"
    assert updated.configuration["behavior"] == {"show_search": True, "show_language_switcher": False}
    assert other.configuration == original


def test_logo_must_be_a_ready_image_owned_by_the_updated_site(owners):
    target = create_site(owners[1], "LOGO_TARGET")
    other = create_site(owners[1], "LOGO_OTHER")
    user = get_user_model().objects.create_user(username="site-brand-check")
    foreign = ready_logo(other, user)
    with patch("apps.sites.services.configuration.module_is_available", return_value=True):
        with pytest.raises(ValidationError, match="ready image from this Site"):
            apply_site_configuration(target.pk, {"identity": {"logo_ref": str(foreign.pk)}})
    target.refresh_from_db()
    assert target.configuration["identity"]["logo_ref"] is None


def test_logo_write_requires_the_site_media_module(owners):
    target = create_site(owners[1], "LOGO_MODULE")
    user = get_user_model().objects.create_user(username="site-brand-module")
    logo = ready_logo(target, user)
    with patch("apps.sites.services.configuration.module_is_available", return_value=False):
        with pytest.raises(ValidationError, match="Media Library must be available"):
            apply_site_configuration(target.pk, {"identity": {"logo_ref": str(logo.pk)}})


@pytest.mark.parametrize("changes", [
    {"analytics_token": "abc"},
    {"identity": {"password": "hunter2"}},
    {"presentation": {"theme": "custom-css"}},
    {"presentation": {"theme": {"custom": "institutional"}}},
    {"presentation": {"primary_color": "#fff"}},
    {"presentation": {"custom_css": "body { display: none }"}},
    {"presentation": {"custom_js": "alert(1)"}},
    {"behavior": {"show_search": "yes"}},
    {"language": {"enabled": ["en"]}},
    {"identity": {"logo_ref": "https://cdn.example/logo.png"}},
    {"navigation": {"items": [{"code": "HOME", "label": "Home", "path": "javascript:alert(1)"}]}},
    {"schema_version": 3},
    {"schema_version": 0, "custom": True},
])
def test_invalid_configuration_is_rejected(owners, changes):
    site = create_site(owners[1], "INVALID")
    original = site.configuration
    with pytest.raises(ValidationError):
        apply_site_configuration(site.pk, changes)
    site.refresh_from_db()
    assert site.configuration == original


def test_database_rejects_an_unallowlisted_document(owners):
    site = create_site(owners[1], "SQL")
    with pytest.raises(IntegrityError), transaction.atomic():
        Site.objects.filter(pk=site.pk).update(configuration={"schema_version": 1, "custom": True})
    assert Site.objects.get(pk=site.pk).configuration == default_configuration("en-us")


def test_configuration_changes_are_audited_and_status_changes_are_not(owners):
    site = create_site(owners[1], "AUDITED")
    created = AuditEvent.objects.get(entity_type="sites.site", entity_id=str(site.pk))
    assert created.action == "SITE_CONFIGURATION_CREATED"
    assert created.before is None
    assert created.after == site.configuration
    assert "password" not in str(created.after)
    apply_site_configuration(site.pk, {"identity": {"display_name": "Informatics"}})
    updated = AuditEvent.objects.filter(entity_type="sites.site", entity_id=str(site.pk), action="SITE_CONFIGURATION_UPDATED").get()
    assert updated.before["identity"]["display_name"] is None
    assert updated.after["identity"]["display_name"] == "Informatics"
    assert updated.changed_fields == ["identity"]
    activate_site(site.pk)
    assert AuditEvent.objects.filter(entity_type="sites.site", entity_id=str(site.pk)).count() == 2


def test_current_schema_round_trips_and_exposes_an_upgrade_path():
    document = default_configuration("en-us")
    assert upgrade_configuration(document, default_language="en-us") == document
    assert upgrade_configuration({}, default_language="am") == default_configuration("am")
    assert CURRENT_SCHEMA_VERSION == 2
    assert document["presentation"]["banner"]["scope"] == "shared"
    assert upgrade_configuration({"schema_version": 1, "identity": {"display_name": None, "logo_ref": None, "favicon_ref": None}, "language": {"enabled": ["en-us"]}, "presentation": {"theme": "institutional"}, "navigation": {"items": []}, "behavior": {"show_search": False, "show_language_switcher": False}}, default_language="en-us")["presentation"]["banner"]["shared"]["pattern"] == "gradient-navy"


def test_custom_theme_is_scoped_and_validated(owners):
    site = create_site(owners[1], "CUSTOM")
    other = create_site(owners[1], "DEFAULT")
    colors = dict(primary="#1456A0", dark="#103B70", accent="#D5A63C", background="#EAF2FB", text="#102A43")
    apply_site_configuration(site.pk, {"presentation": {"theme": "custom", "colors": colors}})
    site.refresh_from_db()
    assert site.configuration["presentation"]["colors"] == colors
    other.refresh_from_db()
    assert "colors" not in other.configuration["presentation"]
    for bad in ({"primary": "#FFFFFF"}, {"dark": "url(x)"}, {"css": "red"}, {"accent": "#000000"}):
        with pytest.raises(ValidationError):
            apply_site_configuration(site.pk, {"presentation": {"colors": {**colors, **bad}}})
    apply_site_configuration(site.pk, {"presentation": {"theme": "blue"}})
    site.refresh_from_db()
    assert "colors" not in site.configuration["presentation"]
