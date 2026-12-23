"""Regression tests for non-destructive COI imports."""
from io import BytesIO

import pytest
from django.core.management.base import CommandError
from django.db import transaction

from apps.cms.management.commands import import_coi_courses as courses
from apps.cms.management.commands import import_coi_site as website
from apps.media.uploads import ObjectStorage
from .test_media_assets import media_world
from .test_media_uploads import png

pytestmark = pytest.mark.django_db


def test_rehearsal_processes_image_without_persistent_storage(media_world, monkeypatch):
    monkeypatch.setattr(website, "ASSETS", {"test": ("https://example.org/test.png", "Campus")})
    monkeypatch.setattr(website.urllib.request, "urlopen", lambda *args, **kwargs: BytesIO(png()))
    monkeypatch.setattr(ObjectStorage, "put", lambda *args, **kwargs: pytest.fail("persistent write"))
    with transaction.atomic():
        assets = website.Command()._import_assets(media_world.a, media_world.actor, apply=False)
        assert website.MediaAsset.objects.get(pk=assets["test"]).status == "READY"
        transaction.set_rollback(True)
    assert not website.MediaAsset.objects.filter(pk=assets["test"]).exists()


def test_curriculum_import_preserves_history_and_conflicts(media_world):
    site, actor = media_world.a, media_world.actor
    org = site.organization_unit
    cmd = courses.Command()
    raw = {"code": "CS", "title": "Computing", "url": "https://coi.uog.edu.et/cs/",
           "courses": [{"code": "CS101", "semester": 1, "ects": 3}]}
    course_map = cmd._upsert_courses(site, org, actor, {"CS101": {"title": "Intro"}})
    program = cmd._upsert_programs(site, org, actor, [raw])["CS"]
    cmd._upsert_curriculum(site, actor, program, course_map, raw)
    first = program.curriculum_versions.get()
    with pytest.raises(CommandError):
        cmd._check_conflicts(site, [raw], replace=False)
    with pytest.raises(CommandError):
        cmd._check_conflicts(site, [dict(raw, courses=[])], replace=True)
    with pytest.raises(CommandError):
        cmd._check_conflicts(site, [dict(raw, url="https://example.org/")], replace=True)
    cmd._check_conflicts(site, [raw], replace=True)
    raw["courses"][0]["ects"] = 4
    for _ in range(2):
        cmd._upsert_curriculum(site, actor, program, course_map, raw)
    first.refresh_from_db()
    assert not first.is_current and first.status == "PUBLISHED"
    assert program.curriculum_versions.count() == 2
    assert program.curriculum_versions.get(is_current=True).based_on_id == first.pk
    assignments = courses.CourseCatalogCurriculumAssignment.objects.filter(program=program)
    assert assignments.get(curriculum_version=1).ects == 3
    assert assignments.get(curriculum_version=2).ects == 4
