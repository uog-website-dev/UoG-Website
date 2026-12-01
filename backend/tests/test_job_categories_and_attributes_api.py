"""P0-JOB-003: Site-scoped Vacancy Categories, Employment Attributes, Reassignment, Filters & Isolation."""
import pytest

from apps.api.models import Category
from apps.authorization.models import AuthorizationAuditEvent
from apps.cms.job_vacancy_models import Vacancy, VacancyRevision
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_jobs(site):
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)


def _sibling_college(owner, code: str, name: str) -> OrganizationUnit:
    college_type = OrganizationType.objects.get(code="COLLEGE")
    return OrganizationUnit.objects.create(
        code=code, name=name, organization_type=college_type, parent=owner.parent
    )


def _vacancy_payload(org_id: int, **overrides):
    data = {
        "organization": org_id,
        "reference_number": "UOG-J3-001",
        "title": "Senior Research Fellow",
        "summary": "Lead university research programs.",
        "description": "<p>Structured vacancy notice.</p>",
        "positions_count": 2,
        "location": "Gondar, Maraki Campus",
        "workplace_mode": "HYBRID",
        "employment_type": "FULL_TIME",
        "experience_level": "SENIOR",
        "experience_years_min": 3,
        "experience_years_max": 7,
        "salary_disclosure": "RANGE",
        "salary_min": "25000.00",
        "salary_max": "35000.00",
        "salary_currency": "ETB",
        "salary_period": "MONTHLY",
        "salary_note": "University research scale",
        "closes_at": "2027-12-31T17:00:00Z",
    }
    data.update(overrides)
    return data


def test_category_crud_slug_stability_ordering_and_seed_defaults(client, oidc, owner, settings):
    """AC01 & AC03: Create, seed, rename (slug stable unless changed), order, deactivate, Site-scoped slug uniqueness."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    org_b = _sibling_college(owner, "J3-COL-B", "College of Law")
    site_a = Site.objects.create(code="J3-CAT-A", name="Site A", organization_unit=owner)
    site_b = Site.objects.create(code="J3-CAT-B", name="Site B", organization_unit=org_b)
    _enable_jobs(site_a)
    _enable_jobs(site_b)

    _site_admin_client(client, oidc, site_a)
    cat_url = f"/api/v1/sites/{site_a.pk}/vacancy-categories/"

    # Seed recommended starter categories (Academic, Administrative, Technical, Research)
    seeded = client.post(f"{cat_url}seed-defaults/", {}, content_type="application/json")
    assert seeded.status_code == 200, seeded.content
    seeded_slugs = [c["slug"] for c in seeded.json()["results"]]
    assert seeded_slugs == ["academic", "administrative", "technical", "research"]

    # Create custom configurable category (not hardcoded)
    created = client.post(
        cat_url,
        {"name": "Clinical & Health", "position": 5, "description": "Hospital roles"},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    cat = created.json()
    assert cat["slug"] == "clinical-health"
    assert cat["position"] == 5
    assert cat["is_active"] is True

    # Duplicate slug within same Site fails
    dup = client.post(
        cat_url,
        {"name": "Another Clinical", "slug": "clinical-health"},
        content_type="application/json",
    )
    assert dup.status_code in (400, 409)
    assert "slug" in dup.json()["error"]["details"]

    # AC03: Renaming display name keeps slug stable when slug is not explicitly supplied
    renamed = client.patch(
        f"{cat_url}{cat['id']}/",
        {"name": "Clinical & Medical Services", "position": 1},
        content_type="application/json",
    )
    assert renamed.status_code == 200, renamed.content
    assert renamed.json()["name"] == "Clinical & Medical Services"
    assert renamed.json()["slug"] == "clinical-health"
    assert renamed.json()["position"] == 1

    # Explicitly changing slug works
    explicit_slug = client.patch(
        f"{cat_url}{cat['id']}/",
        {"slug": "clinical-medical"},
        content_type="application/json",
    )
    assert explicit_slug.status_code == 200
    assert explicit_slug.json()["slug"] == "clinical-medical"

    # Ordering reflected in list (position 1 first)
    listed = client.get(cat_url)
    assert listed.status_code == 200
    assert listed.json()["results"][0]["slug"] == "clinical-medical"

    # Deactivate category
    deactivated = client.patch(
        f"{cat_url}{cat['id']}/",
        {"is_active": False},
        content_type="application/json",
    )
    assert deactivated.status_code == 200
    assert deactivated.json()["is_active"] is False

    # Same slug on unrelated Site is allowed
    _site_admin_client(client, oidc, site_b)
    other = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancy-categories/",
        {"name": "Academic", "slug": "academic"},
        content_type="application/json",
    )
    assert other.status_code == 201


def test_vacancy_categories_and_structured_employment_attributes(client, oidc, owner, settings):
    """AC02: Assign Site categories + workplace, experience, and optional salary disclosure."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="J3-ATTR", name="Attributes Site", organization_unit=owner)
    _enable_jobs(site)
    SiteDomain.objects.create(site=site, hostname="jobs-attr.uog.edu.et", is_primary=True, status="ACTIVE")
    activate_site(site.pk)
    _site_admin_client(client, oidc, site)

    cat_res = client.post(
        f"/api/v1/sites/{site.pk}/vacancy-categories/",
        {"name": "Research", "slug": "research"},
        content_type="application/json",
    )
    assert cat_res.status_code == 201
    research_id = cat_res.json()["id"]

    # Invalid structured attributes produce field-level errors
    bad = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _vacancy_payload(
            owner.pk,
            reference_number="UOG-BAD-1",
            experience_years_min=5,
            experience_years_max=2,
            salary_disclosure="RANGE",
            salary_min="50000.00",
            salary_max="20000.00",
        ),
        content_type="application/json",
    )
    assert bad.status_code == 400
    bad_details = bad.json()["error"]["details"]
    assert "experience_years_max" in bad_details
    assert "salary_max" in bad_details

    # Valid structured attributes + category assignment
    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _vacancy_payload(owner.pk, categories=[research_id]),
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    body = created.json()
    assert body["categories"] == [research_id]
    assert body["category_items"][0]["slug"] == "research"
    assert body["workplace_mode"] == "HYBRID"
    assert body["experience_level"] == "SENIOR"
    assert body["experience_years_min"] == 3
    assert body["experience_years_max"] == 7
    assert body["salary_disclosure"] == "RANGE"
    assert body["salary_min"] == "25000.00"
    assert body["salary_max"] == "35000.00"

    # NOT_DISCLOSED hides salary amounts on public rendering
    hidden_sal = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _vacancy_payload(
            owner.pk,
            reference_number="UOG-J3-002",
            title="Confidential Director",
            categories=[research_id],
            salary_disclosure="NOT_DISCLOSED",
            salary_min="40000.00",
            salary_max="60000.00",
        ),
        content_type="application/json",
    )
    assert hidden_sal.status_code == 201
    pub = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{hidden_sal.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=hidden_sal["ETag"],
    )
    assert pub.status_code == 200

    client.defaults.clear()
    detail = client.get(
        f"/api/v1/site-context/jobs/{hidden_sal.json()['slug']}/",
        HTTP_HOST="jobs-attr.uog.edu.et",
    )
    assert detail.status_code == 200
    assert detail.json()["salary_disclosure"] == "NOT_DISCLOSED"
    assert detail.json()["salary_min"] is None
    assert detail.json()["salary_max"] is None
    assert detail.json()["workplace_mode"] == "HYBRID"


def test_inactive_category_blocked_for_new_notices_but_preserves_existing_history(
    client, oidc, owner, settings
):
    """AC04: Inactive categories cannot be assigned to new notices while existing history is preserved."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="J3-INACT", name="Inactive Cat Site", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)

    cat_id = client.post(
        f"/api/v1/sites/{site.pk}/vacancy-categories/",
        {"name": "Legacy Fellowship", "slug": "legacy-fellowship"},
        content_type="application/json",
    ).json()["id"]

    # Assign while active
    existing = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _vacancy_payload(owner.pk, reference_number="UOG-OLD-01", categories=[cat_id]),
        content_type="application/json",
    )
    assert existing.status_code == 201
    vid = existing.json()["id"]

    # Deactivate category
    assert (
        client.patch(
            f"/api/v1/sites/{site.pk}/vacancy-categories/{cat_id}/",
            {"is_active": False},
            content_type="application/json",
        ).status_code
        == 200
    )

    # New vacancy cannot be assigned inactive category
    rejected = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _vacancy_payload(owner.pk, reference_number="UOG-NEW-01", categories=[cat_id]),
        content_type="application/json",
    )
    assert rejected.status_code == 400
    assert "categories" in rejected.json()["error"]["details"]

    # Existing vacancy keeps its assigned category & history when editing other fields
    edited = client.patch(
        f"/api/v1/sites/{site.pk}/vacancies/{vid}/",
        {"title": "Updated Legacy Role", "categories": [cat_id]},
        content_type="application/json",
        HTTP_IF_MATCH=existing["ETag"],
    )
    assert edited.status_code == 200, edited.content
    assert edited.json()["categories"] == [cat_id]
    assert edited.json()["category_items"][0]["is_active"] is False

    # Duplicating skips inactive categories so new draft never inherits an inactive category
    dup = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vid}/duplicate/",
        {},
        content_type="application/json",
    )
    assert dup.status_code == 201
    assert dup.json()["categories"] == []


def test_deleting_referenced_category_blocked_and_safe_reassignment_succeeds(
    client, oidc, owner, settings
):
    """AC05: Deleting a category used by vacancies requires reassignment or is blocked."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="J3-DEL", name="Delete Cat Site", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)

    cat_url = f"/api/v1/sites/{site.pk}/vacancy-categories/"
    source_id = client.post(
        cat_url, {"name": "Temporary Tech", "slug": "temp-tech"}, content_type="application/json"
    ).json()["id"]
    target_id = client.post(
        cat_url, {"name": "Technical", "slug": "technical"}, content_type="application/json"
    ).json()["id"]
    unused_id = client.post(
        cat_url, {"name": "Unused Cat", "slug": "unused-cat"}, content_type="application/json"
    ).json()["id"]

    # Unused category deletes cleanly
    assert client.delete(f"{cat_url}{unused_id}/").status_code == 204

    # Attach source category to a vacancy
    vac = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _vacancy_payload(owner.pk, reference_number="UOG-DEL-01", categories=[source_id]),
        content_type="application/json",
    )
    assert vac.status_code == 201
    vid = vac.json()["id"]

    # Deleting referenced category without reassignment is blocked (409)
    blocked = client.delete(f"{cat_url}{source_id}/")
    assert blocked.status_code == 409, blocked.content
    assert blocked.json()["error"]["details"]["vacancy_count"] == 1
    assert Category.objects.filter(pk=source_id).exists()

    # Deleting with active same-Site reassignment succeeds atomically
    reassigned = client.delete(f"{cat_url}{source_id}/?reassign_to={target_id}")
    assert reassigned.status_code == 200, reassigned.content
    assert reassigned.json()["reassigned_count"] == 1
    assert not Category.objects.filter(pk=source_id).exists()

    refreshed = Vacancy.objects.get(pk=vid)
    assert [str(c.pk) for c in refreshed.categories.all()] == [target_id]
    assert VacancyRevision.objects.filter(vacancy_id=vid, changed_fields=["categories"]).exists()


def test_cross_site_taxonomy_modification_and_injection_blocked(client, oidc, owner, settings):
    """AC06: Another Site's private taxonomy cannot be modified or injected."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    org_b = _sibling_college(owner, "J3-ISO-B", "Other College")
    site_a = Site.objects.create(code="J3-ISO-A", name="Site A", organization_unit=owner)
    site_b = Site.objects.create(code="J3-ISO-B", name="Site B", organization_unit=org_b)
    _enable_jobs(site_a)
    _enable_jobs(site_b)

    # Site B creates a private category
    _site_admin_client(client, oidc, site_b)
    site_b_cat_id = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancy-categories/",
        {"name": "Private B Category", "slug": "private-b"},
        content_type="application/json",
    ).json()["id"]

    # Also create a non-JOBS category on Site A (kind=POSTS)
    post_cat = Category.objects.create(
        site=site_a, kind=Category.Kind.POSTS, code="POST_NEWS", name="News", slug="news"
    )

    # Site A Admin attempts cross-Site taxonomy mutation & injection
    actor_a = _site_admin_client(client, oidc, site_a)
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancy-categories/").status_code == 403
    assert (
        client.patch(
            f"/api/v1/sites/{site_b.pk}/vacancy-categories/{site_b_cat_id}/",
            {"name": "Hijacked"},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/sites/{site_b.pk}/vacancy-categories/{site_b_cat_id}/"
        ).status_code
        == 403
    )
    assert AuthorizationAuditEvent.objects.filter(
        actor=actor_a, outcome="DENY", site_id=str(site_b.pk)
    ).exists()

    # Cross-Site category UUID injection into Site A vacancy fails with 400
    injected_foreign = client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/",
        _vacancy_payload(owner.pk, reference_number="UOG-INJ-1", categories=[site_b_cat_id]),
        content_type="application/json",
    )
    assert injected_foreign.status_code == 400
    assert "categories" in injected_foreign.json()["error"]["details"]

    # Wrong-kind (POSTS) category UUID injection fails with 400
    injected_posts = client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/",
        _vacancy_payload(owner.pk, reference_number="UOG-INJ-2", categories=[str(post_cat.pk)]),
        content_type="application/json",
    )
    assert injected_posts.status_code == 400
    assert "categories" in injected_posts.json()["error"]["details"]


def test_public_filters_and_widgets_reflect_only_applicable_categories(
    client, oidc, owner, settings
):
    """AC07: Public filters and widgets reflect ONLY applicable active Site categories."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    org_b = _sibling_college(owner, "J3-PUB-B", "Other College")
    site_a = Site.objects.create(code="J3-PUB-A", name="Site A", organization_unit=owner)
    site_b = Site.objects.create(code="J3-PUB-B", name="Site B", organization_unit=org_b)
    _enable_jobs(site_a)
    _enable_jobs(site_b)
    SiteDomain.objects.create(site=site_a, hostname="jobs-pub-a.uog.edu.et", is_primary=True, status="ACTIVE")
    SiteDomain.objects.create(site=site_b, hostname="jobs-pub-b.uog.edu.et", is_primary=True, status="ACTIVE")
    activate_site(site_a.pk)
    activate_site(site_b.pk)

    # Site B creates and publishes a vacancy in Site B's category
    _site_admin_client(client, oidc, site_b)
    b_cat_id = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancy-categories/",
        {"name": "Site B Only", "slug": "site-b-only"},
        content_type="application/json",
    ).json()["id"]
    b_vac = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancies/",
        _vacancy_payload(org_b.pk, reference_number="UOG-B-PUB", categories=[b_cat_id]),
        content_type="application/json",
    )
    client.post(
        f"/api/v1/sites/{site_b.pk}/vacancies/{b_vac.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=b_vac["ETag"],
    )

    # Site A creates 4 categories:
    # 1. academic (has 1 PUBLISHED vacancy) -> SHOULD appear in public filters
    # 2. research (has 1 PUBLISHED vacancy) -> SHOULD appear
    # 3. draft-only (only DRAFT vacancy) -> MUST NOT appear
    # 4. inactive-cat (deactivated after publish) -> MUST NOT appear in filters
    # 5. unused-cat (0 vacancies) -> MUST NOT appear
    _site_admin_client(client, oidc, site_a)
    cat_url = f"/api/v1/sites/{site_a.pk}/vacancy-categories/"
    acad_id = client.post(cat_url, {"name": "Academic", "slug": "academic", "position": 1}, content_type="application/json").json()["id"]
    res_id = client.post(cat_url, {"name": "Research", "slug": "research", "position": 2}, content_type="application/json").json()["id"]
    draft_cat_id = client.post(cat_url, {"name": "Draft Only", "slug": "draft-only", "position": 3}, content_type="application/json").json()["id"]
    inact_cat_id = client.post(cat_url, {"name": "Retired Cat", "slug": "retired-cat", "position": 4}, content_type="application/json").json()["id"]
    client.post(cat_url, {"name": "Unused Cat", "slug": "unused-cat", "position": 5}, content_type="application/json")

    vac_url = f"/api/v1/sites/{site_a.pk}/vacancies/"
    v_acad = client.post(vac_url, _vacancy_payload(owner.pk, reference_number="UOG-A-1", title="Lecturer", categories=[acad_id]), content_type="application/json")
    v_res = client.post(vac_url, _vacancy_payload(owner.pk, reference_number="UOG-A-2", title="Researcher", categories=[res_id, inact_cat_id]), content_type="application/json")
    client.post(vac_url, _vacancy_payload(owner.pk, reference_number="UOG-A-3", title="Draft Role", categories=[draft_cat_id]), content_type="application/json")

    client.post(f"{vac_url}{v_acad.json()['id']}/publish/", {}, content_type="application/json", HTTP_IF_MATCH=v_acad["ETag"])
    client.post(f"{vac_url}{v_res.json()['id']}/publish/", {}, content_type="application/json", HTTP_IF_MATCH=v_res["ETag"])
    client.patch(f"{cat_url}{inact_cat_id}/", {"is_active": False}, content_type="application/json")

    # Public category endpoint & job board return ONLY applicable active categories (academic, research)
    client.defaults.clear()
    pub_cats = client.get("/api/v1/site-context/jobs/categories/", HTTP_HOST="jobs-pub-a.uog.edu.et")
    assert pub_cats.status_code == 200
    slugs = [c["slug"] for c in pub_cats.json()["results"]]
    assert slugs == ["academic", "research"]

    pub_board = client.get("/api/v1/site-context/jobs/", HTTP_HOST="jobs-pub-a.uog.edu.et")
    assert pub_board.status_code == 200
    assert [c["slug"] for c in pub_board.json()["categories"]] == ["academic", "research"]
    assert pub_board.json()["count"] == 2

    # Filtering public job board by category slug & UUID works and stays Site-scoped
    by_slug = client.get("/api/v1/site-context/jobs/?category=academic", HTTP_HOST="jobs-pub-a.uog.edu.et")
    assert by_slug.status_code == 200
    assert [r["title"] for r in by_slug.json()["results"]] == ["Lecturer"]

    by_uuid = client.get(f"/api/v1/site-context/jobs/?category={res_id}", HTTP_HOST="jobs-pub-a.uog.edu.et")
    assert by_uuid.status_code == 200
    assert [r["title"] for r in by_uuid.json()["results"]] == ["Researcher"]

    # Foreign category slug returns 0 results on Site A
    foreign_filter = client.get("/api/v1/site-context/jobs/?category=site-b-only", HTTP_HOST="jobs-pub-a.uog.edu.et")
    assert foreign_filter.status_code == 200
    assert foreign_filter.json()["count"] == 0

    # Widget query with source=jobs&category=academic returns only matching Site A vacancies
    widget = client.get(
        "/api/v1/site-context/widgets/?source=jobs&category=academic",
        HTTP_HOST="jobs-pub-a.uog.edu.et",
    )
    assert widget.status_code == 200, widget.content
    assert [r["title"] for r in widget.json()["results"]] == ["Lecturer"]
