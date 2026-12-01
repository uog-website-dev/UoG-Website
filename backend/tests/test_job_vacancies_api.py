"""P0-JOB-002: Job Vacancy CRUD, validation, sanitization, duplication, archiving, concurrency, IDOR & audit."""
import pytest
from django.db import IntegrityError, transaction

from apps.audit.models import AuditEvent
from apps.authorization.models import AuthorizationAuditEvent
from apps.cms.job_vacancy_models import Vacancy, VacancyRevision, VacancyStatus
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_jobs(site):
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)


def _make_sibling_college(owner, code: str, name: str) -> OrganizationUnit:
    college_type = OrganizationType.objects.get(code="COLLEGE")
    return OrganizationUnit.objects.create(
        code=code,
        name=name,
        organization_type=college_type,
        parent=owner.parent,
    )


def _valid_payload(org_id: int, **overrides):
    base = {
        "organization": org_id,
        "reference_number": "UOG-VAC-2026-001",
        "title": "Assistant Professor of Computer Science",
        "summary": "Teach undergraduate and graduate courses in distributed systems.",
        "description": "<p>Join the <strong>Department of Computer Science</strong>.</p>",
        "duties": "<ul><li>Deliver lectures</li><li>Supervise theses</li></ul>",
        "requirements": "<p>PhD in Computer Science or equivalent.</p>",
        "positions_count": 2,
        "location": "Gondar, Maraki Campus",
        "employment_category": "ACADEMIC",
        "employment_type": "FULL_TIME",
        "opens_at": "2026-12-01T08:00:00Z",
        "closes_at": "2026-12-31T17:00:00Z",
    }
    base.update(overrides)
    return base


def test_create_reopen_edit_search_and_paginate_vacancies(client, oidc, owner, settings):
    """AC01: Site Admin creates a complete draft, reopens it, edits it, searches and paginates."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB2-A", name="College of Informatics", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)

    list_url = f"/api/v1/sites/{site.pk}/vacancies/"
    created = client.post(list_url, _valid_payload(owner.pk), content_type="application/json")
    assert created.status_code == 201, created.content
    body = created.json()
    vacancy_id = body["id"]
    etag = created["ETag"]
    assert body["site"] == site.pk
    assert body["status"] == VacancyStatus.DRAFT
    assert body["version"] == 1
    assert body["positions_count"] == 2
    assert body["slug"]

    # Reopen draft for editing
    detail_url = f"/api/v1/sites/{site.pk}/vacancies/{vacancy_id}/"
    reopened = client.get(detail_url)
    assert reopened.status_code == 200
    assert reopened.json()["title"] == "Assistant Professor of Computer Science"
    assert reopened["ETag"] == etag

    # Edit draft with valid If-Match
    patched = client.patch(
        detail_url,
        {"title": "Associate Professor of Computer Science", "positions_count": 3},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert patched.status_code == 200, patched.content
    assert patched.json()["title"] == "Associate Professor of Computer Science"
    assert patched.json()["positions_count"] == 3
    assert patched.json()["version"] == 2
    assert patched["ETag"] != etag

    # Create two more vacancies for server-side search and pagination
    for idx, title in enumerate(["Lab Technician", "Research Fellow"], start=2):
        res = client.post(
            list_url,
            _valid_payload(
                owner.pk,
                reference_number=f"UOG-VAC-2026-00{idx}",
                title=title,
                employment_category="RESEARCH" if "Research" in title else "TECHNICAL",
            ),
            content_type="application/json",
        )
        assert res.status_code == 201, res.content

    # Server-side search
    searched = client.get(f"{list_url}?search=Research")
    assert searched.status_code == 200
    assert searched.json()["count"] == 1
    assert searched.json()["results"][0]["title"] == "Research Fellow"

    # Server-side pagination
    page1 = client.get(f"{list_url}?page=1&page_size=2")
    assert page1.status_code == 200
    assert page1.json()["count"] == 3
    assert len(page1.json()["results"]) == 2
    assert page1.json()["next"] is not None

    page2 = client.get(f"{list_url}?page=2&page_size=2")
    assert page2.status_code == 200
    assert len(page2.json()["results"]) == 1

    # Organization choices endpoint returns allowed subtree
    orgs = client.get(f"/api/v1/sites/{site.pk}/vacancies/organizations/")
    assert orgs.status_code == 200
    assert any(row["id"] == owner.pk for row in orgs.json()["results"])

    # Immutable audit + revision trail recorded
    assert AuditEvent.objects.filter(action="VACANCY_CREATED", entity_id=vacancy_id).exists()
    assert AuditEvent.objects.filter(action="VACANCY_UPDATED", entity_id=vacancy_id).exists()
    history = client.get(f"/api/v1/sites/{site.pk}/vacancies/{vacancy_id}/history/")
    assert history.status_code == 200
    events = [item["event_type"] for item in history.json()["results"]]
    assert events == ["UPDATED", "CREATED"]


def test_validation_produces_field_level_errors(client, oidc, owner, settings):
    """AC02: Missing title, reference, organization or invalid values produce field-level errors."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    unrelated_org = _make_sibling_college(owner, "UNREL-ORG-J2", "Unrelated College")
    site = Site.objects.create(code="JOB2-VAL", name="Validation Site", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)
    url = f"/api/v1/sites/{site.pk}/vacancies/"

    # Missing required fields
    missing = client.post(url, {}, content_type="application/json")
    assert missing.status_code == 400
    missing_details = missing.json()["error"]["details"]
    assert "title" in missing_details
    assert "reference_number" in missing_details
    assert "organization" in missing_details

    # Invalid values: negative count, bad slug, inverted dates, out-of-hierarchy org
    invalid = client.post(
        url,
        _valid_payload(
            unrelated_org.pk,
            positions_count=-3,
            slug="Invalid Slug!!",
            opens_at="2026-12-20T08:00:00Z",
            closes_at="2026-12-01T08:00:00Z",
        ),
        content_type="application/json",
    )
    assert invalid.status_code == 400
    inv_details = invalid.json()["error"]["details"]
    assert "organization" in inv_details
    assert "positions_count" in inv_details
    assert "slug" in inv_details
    assert "closes_at" in inv_details

    # Reject unknown/immutable fields via strict serializer
    strict = client.post(
        url,
        {**_valid_payload(owner.pk), "status": "PUBLISHED", "site": 999},
        content_type="application/json",
    )
    assert strict.status_code == 400
    strict_details = strict.json()["error"]["details"]
    assert "status" in strict_details
    assert "site" in strict_details


def test_reference_uniqueness_per_site_and_allowed_across_sites(client, oidc, owner, settings):
    """AC03: Reference numbers cannot collide within a Site; duplicates across unrelated Sites are allowed."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    org_b = _make_sibling_college(owner, "COLLEGE-B-J2", "College of Medicine")
    site_a = Site.objects.create(code="JOB2-REF-A", name="Site A", organization_unit=owner)
    site_b = Site.objects.create(code="JOB2-REF-B", name="Site B", organization_unit=org_b)
    _enable_jobs(site_a)
    _enable_jobs(site_b)

    _site_admin_client(client, oidc, site_a)
    first = client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/",
        _valid_payload(owner.pk, reference_number="UOG-HR-2026-10"),
        content_type="application/json",
    )
    assert first.status_code == 201

    # Case-insensitive collision within the same Site fails with field-level error
    collision = client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/",
        _valid_payload(owner.pk, reference_number="uog-hr-2026-10", title="Different Role"),
        content_type="application/json",
    )
    assert collision.status_code in (400, 409)
    assert "reference_number" in collision.json()["error"]["details"]

    # Exact same reference number on an unrelated Site succeeds
    _site_admin_client(client, oidc, site_b)
    other_site = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancies/",
        _valid_payload(org_b.pk, reference_number="UOG-HR-2026-10", title="Clinical Lecturer"),
        content_type="application/json",
    )
    assert other_site.status_code == 201, other_site.content


def test_duplicate_creates_new_draft_and_never_silently_publishes(client, oidc, owner, settings):
    """AC04: Duplicating creates a new draft and new identity, never silently republishes."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB2-DUP", name="Duplicate Site", organization_unit=owner)
    _enable_jobs(site)
    SiteDomain.objects.create(site=site, hostname="jobs-dup.uog.edu.et", is_primary=True, status="ACTIVE")
    activate_site(site.pk)
    _site_admin_client(client, oidc, site)

    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _valid_payload(owner.pk, reference_number="UOG-DUP-01"),
        content_type="application/json",
    )
    assert created.status_code == 201
    orig_id = created.json()["id"]

    # Publish original
    pub = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{orig_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert pub.status_code == 200
    assert pub.json()["status"] == VacancyStatus.PUBLISHED

    # Duplicate the published vacancy
    dup = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{orig_id}/duplicate/",
        {},
        content_type="application/json",
    )
    assert dup.status_code == 201, dup.content
    dup_body = dup.json()
    assert dup_body["id"] != orig_id
    assert dup_body["status"] == VacancyStatus.DRAFT
    assert dup_body["published_at"] is None
    assert dup_body["duplicated_from"] == orig_id
    assert dup_body["reference_number"] == "UOG-DUP-01-COPY"
    assert dup_body["slug"] != pub.json()["slug"]

    # Public job board exposes ONLY the original published vacancy, never the duplicated draft
    client.defaults.clear()
    public = client.get("/api/v1/site-context/jobs/", HTTP_HOST="jobs-dup.uog.edu.et")
    assert public.status_code == 200
    public_ids = [item["id"] for item in public.json()["results"]]
    assert public_ids == [orig_id]


def test_rich_text_sanitized_in_admin_preview_and_public_rendering(client, oidc, owner, settings):
    """AC05: Rich text is sanitized and safe in admin preview and public rendering."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB2-XSS", name="Sanitize Site", organization_unit=owner)
    _enable_jobs(site)
    SiteDomain.objects.create(site=site, hostname="jobs-xss.uog.edu.et", is_primary=True, status="ACTIVE")
    activate_site(site.pk)
    _site_admin_client(client, oidc, site)

    dirty_desc = '<p>Safe <strong>intro</strong><script>alert(1)</script><img src=x onerror=alert(2)></p>'
    dirty_duties = '<p><a href="javascript:alert(3)">Click</a> and <a href="https://uog.edu.et/apply">Apply</a></p>'
    dirty_reqs = '<iframe src="https://evil.example"></iframe><ul><li>MSc degree</li></ul>'

    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _valid_payload(
            owner.pk,
            reference_number="UOG-XSS-01",
            description=dirty_desc,
            duties=dirty_duties,
            requirements=dirty_reqs,
        ),
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    vid = created.json()["id"]
    slug = created.json()["slug"]

    # Admin preview returns sanitized HTML
    preview = client.get(f"/api/v1/sites/{site.pk}/vacancies/{vid}/preview/")
    assert preview.status_code == 200
    for field in ("description", "duties", "requirements"):
        html = preview.json()[field]
        assert "<script" not in html.lower()
        assert "onerror" not in html.lower()
        assert "javascript:" not in html.lower()
        assert "<iframe" not in html.lower()
    assert "<strong>intro</strong>" in preview.json()["description"]
    assert "https://uog.edu.et/apply" in preview.json()["duties"]
    assert "<li>MSc degree</li>" in preview.json()["requirements"]

    # Publish and verify public list & detail also render sanitized HTML
    pub = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert pub.status_code == 200

    client.defaults.clear()
    public_detail = client.get(f"/api/v1/site-context/jobs/{slug}/", HTTP_HOST="jobs-xss.uog.edu.et")
    assert public_detail.status_code == 200
    for field in ("description", "duties", "requirements"):
        html = public_detail.json()[field]
        assert "<script" not in html.lower()
        assert "onerror" not in html.lower()
        assert "javascript:" not in html.lower()
        assert "<iframe" not in html.lower()


def test_archive_retains_admin_history_and_excludes_from_current_and_public_listings(
    client, oidc, owner, settings
):
    """AC06: Archived records remain in authorized admin history but are not current listings."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB2-ARC", name="Archive Site", organization_unit=owner)
    _enable_jobs(site)
    SiteDomain.objects.create(site=site, hostname="jobs-arc.uog.edu.et", is_primary=True, status="ACTIVE")
    activate_site(site.pk)
    _site_admin_client(client, oidc, site)

    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _valid_payload(owner.pk, reference_number="UOG-ARC-01"),
        content_type="application/json",
    )
    vid = created.json()["id"]
    slug = created.json()["slug"]

    published = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert published.status_code == 200

    # Soft archive
    archived = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vid}/archive/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=published["ETag"],
    )
    assert archived.status_code == 200
    assert archived.json()["status"] == VacancyStatus.ARCHIVED
    assert archived.json()["archived_at"] is not None

    # Excluded from default current admin listing
    current = client.get(f"/api/v1/sites/{site.pk}/vacancies/")
    assert current.status_code == 200
    assert current.json()["count"] == 0

    # Included in authorized archive view & history
    archived_list = client.get(f"/api/v1/sites/{site.pk}/vacancies/?status=ARCHIVED")
    assert archived_list.status_code == 200
    assert archived_list.json()["count"] == 1
    assert archived_list.json()["results"][0]["id"] == vid

    history = client.get(f"/api/v1/sites/{site.pk}/vacancies/{vid}/history/")
    assert history.status_code == 200
    assert [r["event_type"] for r in history.json()["results"]] == [
        "ARCHIVED",
        "PUBLISHED",
        "CREATED",
    ]

    # Excluded from public board & detail
    client.defaults.clear()
    pub_list = client.get("/api/v1/site-context/jobs/", HTTP_HOST="jobs-arc.uog.edu.et")
    assert pub_list.status_code == 200
    assert pub_list.json()["count"] == 0

    pub_detail = client.get(f"/api/v1/site-context/jobs/{slug}/", HTTP_HOST="jobs-arc.uog.edu.et")
    assert pub_detail.status_code == 404

    # Revision history rows are immutable at the PostgreSQL trigger level
    rev = VacancyRevision.objects.filter(vacancy_id=vid).first()
    assert rev is not None
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            VacancyRevision.objects.filter(pk=rev.pk).update(event_type="TAMPERED")
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            rev.delete()


def test_cross_site_idor_and_module_gate_denied_and_audited(client, oidc, owner, settings):
    """AC07: Unauthorized cross-Site reads or mutations fail and are audited."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    org_b = _make_sibling_college(owner, "COLLEGE-IDOR-B", "Other College")
    site_a = Site.objects.create(code="JOB2-IDOR-A", name="Site A", organization_unit=owner)
    site_b = Site.objects.create(code="JOB2-IDOR-B", name="Site B", organization_unit=org_b)
    site_disabled = Site.objects.create(
        code="JOB2-NO-MOD", name="Disabled Board Site", organization_unit=owner
    )
    _enable_jobs(site_a)
    _enable_jobs(site_b)

    # Create vacancy on Site B as Site B admin
    _site_admin_client(client, oidc, site_b)
    created_b = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancies/",
        _valid_payload(org_b.pk, reference_number="UOG-B-01"),
        content_type="application/json",
    )
    assert created_b.status_code == 201
    vacancy_b_id = created_b.json()["id"]
    etag_b = created_b["ETag"]

    # Switch to Site A admin
    actor_a = _site_admin_client(client, oidc, site_a)

    # Cross-Site read & mutation on Site B endpoints -> 403 + audit event
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/{vacancy_b_id}/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/{vacancy_b_id}/preview/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/{vacancy_b_id}/history/").status_code == 403
    assert (
        client.patch(
            f"/api/v1/sites/{site_b.pk}/vacancies/{vacancy_b_id}/",
            {"title": "Hijacked"},
            content_type="application/json",
            HTTP_IF_MATCH=etag_b,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/sites/{site_b.pk}/vacancies/{vacancy_b_id}/duplicate/",
            {},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/sites/{site_b.pk}/vacancies/{vacancy_b_id}/archive/",
            {},
            content_type="application/json",
            HTTP_IF_MATCH=etag_b,
        ).status_code
        == 403
    )

    assert AuthorizationAuditEvent.objects.filter(
        actor=actor_a,
        action="VACANCY_PERMISSION_CHECK",
        outcome="DENY",
        site_id=str(site_b.pk),
    ).exists()

    # Cross-Site IDOR via Site A path with Site B's UUID -> 404 (strictly scoped to site_a)
    assert client.get(f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_b_id}/").status_code == 404
    assert (
        client.patch(
            f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_b_id}/",
            {"title": "Sneaky"},
            content_type="application/json",
            HTTP_IF_MATCH=etag_b,
        ).status_code
        == 404
    )

    # Disabled JOB_NOTICE_BOARD module on authorized Site -> 403
    _site_admin_client(client, oidc, site_disabled)
    assert client.get(f"/api/v1/sites/{site_disabled.pk}/vacancies/").status_code == 403


def test_concurrent_edits_cannot_silently_overwrite_each_other(client, oidc, owner, settings):
    """AC08: Missing If-Match returns 428; stale If-Match returns 412 without overwriting."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB2-CONC", name="Concurrency Site", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)

    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _valid_payload(owner.pk, reference_number="UOG-CONC-01"),
        content_type="application/json",
    )
    vid = created.json()["id"]
    etag_v1 = created["ETag"]
    detail_url = f"/api/v1/sites/{site.pk}/vacancies/{vid}/"

    # Missing If-Match -> 428
    missing_if_match = client.patch(
        detail_url,
        {"title": "No ETag Update"},
        content_type="application/json",
    )
    assert missing_if_match.status_code == 428

    # First writer succeeds with v1 ETag -> advances to v2
    first_edit = client.patch(
        detail_url,
        {"title": "First Writer Wins"},
        content_type="application/json",
        HTTP_IF_MATCH=etag_v1,
    )
    assert first_edit.status_code == 200
    assert first_edit.json()["version"] == 2

    # Second concurrent writer using stale v1 ETag -> 412 Precondition Failed
    stale_edit = client.patch(
        detail_url,
        {"title": "Stale Writer Must Fail"},
        content_type="application/json",
        HTTP_IF_MATCH=etag_v1,
    )
    assert stale_edit.status_code == 412

    # Stale transition (archive) with v1 ETag -> 412
    stale_archive = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vid}/archive/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=etag_v1,
    )
    assert stale_archive.status_code == 412

    # First writer's data remains intact
    persisted = Vacancy.objects.get(pk=vid)
    assert persisted.title == "First Writer Wins"
    assert persisted.version == 2
    assert persisted.status == VacancyStatus.DRAFT
