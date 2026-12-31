"""Site-scoped Page authoring and host-resolved public delivery contracts."""
from apps.cms.tests.support import grant_cms_role
import pytest
from django.contrib.auth import get_user_model

from apps.cms.models import (
    ContentRole,
    ContentStatus,
    Page,
    SitePublicationVersion,
)
from apps.cms.services.pages import change_route
from apps.cms.services.publication_cache import (
    current_publication_version,
    get_public_cache,
    public_cache_key,
)
from apps.cms.tests.support import transition_with_site_role
from apps.sites.models import Module, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import (
    disable_module_for_site,
    enable_module_for_site,
)


pytestmark = pytest.mark.django_db

ADMIN_PAGES = "/api/v1/sites/{site_id}/pages/"
PUBLIC_PAGES = "/api/v1/site-context/pages/"


def _grant_database_platform_admin(username="devuser"):
    from django.core.management import call_command
    from apps.authorization.models import Role, UserRoleAssignment

    call_command("seed_rbac", verbosity=0)
    user = get_user_model().objects.get(username=username)
    UserRoleAssignment.objects.get_or_create(
        user=user,
        role=Role.objects.get(code="platform-administrator"),
        scope="PLATFORM",
    )
    return user


def _token(oidc, subject, username, roles=("platform-viewer",)):
    return oidc.header(
        sub=subject,
        preferred_username=username,
        email=f"{username}@uog.et",
        realm_access={"roles": list(roles)},
    )


def _enable_pages_module(sites):
    module = Module.objects.get(code="PAGES")
    if not module.is_enabled:
        module.is_enabled = True
        module.save(update_fields=("is_enabled",))
    for site in sites:
        enable_module_for_site(site.pk, module.pk)


def _enable_public_pages(sites):
    _enable_pages_module(sites)
    for site in sites:
        activate_site(site.pk)
        SiteDomain.objects.create(
            site=site,
            hostname=f"site-{site.pk}.uog.edu.et",
            is_primary=True,
            status=SiteDomain.Status.ACTIVE,
        )


def _publish(page, *, title=None):
    actor = get_user_model().objects.create_user(
        username=f"public-{page.slug}-{Page.objects.count()}",
    )
    if title is not None:
        page.title = title
        page.updated_by = actor
        page.save()
    transition_with_site_role(page, "submit", actor)
    reviewer = get_user_model().objects.create_user(
        username=f"reviewer-{page.slug}-{Page.objects.count()}",
    )
    transition_with_site_role(page, "approve", reviewer)
    publisher = get_user_model().objects.create_user(
        username=f"publisher-{page.slug}-{Page.objects.count()}",
    )
    return transition_with_site_role(page, "publish", publisher)


def test_admin_pages_are_site_scoped_filterable_and_conditionally_updated(
    client, oidc, pages_module, sites,
):
    site, other_site = sites
    _enable_pages_module((site,))
    client.defaults.update(oidc.header())
    client.get("/api/me/")
    _grant_database_platform_admin()
    page_url = ADMIN_PAGES.format(site_id=site.pk)
    created = client.post(
        page_url,
        {"title": "Admissions", "slug": "admissions"},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    page_id = created.json()["id"]
    etag = created["ETag"]

    listed = client.get(f"{page_url}?status=DRAFT&search=admissions")
    assert listed.status_code == 200
    assert listed.json()["count"] == 1
    assert listed.json()["results"][0]["id"] == page_id
    paginated = client.get(f"{page_url}?page=1&page_size=1")
    assert paginated.status_code == 200
    assert paginated.json()["count"] == 1
    assert client.get(f"{page_url}?site_id={other_site.pk}").status_code == 400

    detail = client.get(f"{page_url}{page_id}/")
    assert detail.status_code == 200
    assert detail["ETag"] == etag
    assert client.get(
        f"{ADMIN_PAGES.format(site_id=other_site.pk)}{page_id}/",
    ).status_code == 404

    missing_etag = client.patch(
        f"{page_url}{page_id}/",
        {"title": "Changed"},
        content_type="application/json",
    )
    assert missing_etag.status_code == 428
    changed = client.patch(
        f"{page_url}{page_id}/",
        {"title": "Changed"},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert changed.status_code == 200, changed.content
    assert changed.json()["title"] == "Changed"
    stale = client.patch(
        f"{page_url}{page_id}/",
        {"title": "Lost update"},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert stale.status_code == 409
    assert Page.objects.get(pk=page_id).title == "Changed"

    current_etag = client.get(f"{page_url}{page_id}/")["ETag"]
    renamed = client.patch(
        f"{page_url}{page_id}/",
        {"slug": "admissions-updated"},
        content_type="application/json",
        HTTP_IF_MATCH=current_etag,
    )
    assert renamed.status_code == 200, renamed.content
    assert renamed.json()["path"] == "/admissions-updated"
    assert Page.objects.get(pk=page_id).redirects.filter(
        old_path="/admissions",
    ).exists()

    submitted = client.post(
        f"{page_url}{page_id}/workflow/",
        {"action": "submit"},
        content_type="application/json",
    )
    assert submitted.status_code == 200, submitted.content
    assert submitted.json()["status"] == ContentStatus.IN_REVIEW


def test_page_authoring_requires_an_active_site_author_role(
    client, oidc, pages_module, sites,
):
    site, _ = sites
    _enable_pages_module((site,))
    outsider = get_user_model().objects.create_user(username="pages-outsider")
    denied = client.post(
        ADMIN_PAGES.format(site_id=site.pk),
        {"title": "Denied", "slug": "denied"},
        content_type="application/json",
        **_token(oidc, "5f1b2c3d-0000-4000-8000-000000000033", outsider.username),
    )
    assert denied.status_code == 403

    grant_cms_role(
        site=site, user=outsider, role=ContentRole.AUTHOR,
    )
    created = client.post(
        ADMIN_PAGES.format(site_id=site.pk),
        {"title": "Allowed", "slug": "allowed"},
        content_type="application/json",
        **_token(oidc, "5f1b2c3d-0000-4000-8000-000000000033", outsider.username),
    )
    assert created.status_code == 201, created.content
    detail_url = f"{ADMIN_PAGES.format(site_id=site.pk)}{created.json()['id']}/"
    author_token = _token(oidc, "5f1b2c3d-0000-4000-8000-000000000033", outsider.username)
    saved = client.patch(
        detail_url,
        {"seo": {"meta_title": "Accessible Page", "meta_description": "University information"}},
        content_type="application/json", HTTP_IF_MATCH=created["ETag"], **author_token,
    )
    assert saved.status_code == 200, saved.content
    reopened = client.get(detail_url, **author_token)
    assert reopened.json()["seo"] == {
        "meta_title": "Accessible Page", "meta_description": "University information",
    }
    unauthorized = get_user_model().objects.create_user(username="pages-seo-outsider")
    denied_update = client.patch(
        detail_url, {"seo": {"meta_title": "Unauthorized overwrite"}},
        content_type="application/json", HTTP_IF_MATCH=reopened["ETag"],
        **_token(oidc, "5f1b2c3d-0000-4000-0000-000000000034", unauthorized.username),
    )
    assert denied_update.status_code == 403
    assert client.get(detail_url, **author_token).json()["seo"]["meta_title"] == "Accessible Page"


def test_page_workflow_actions_and_history_are_site_role_aware(
    client, oidc, pages_module, sites,
):
    site, _ = sites
    _enable_pages_module((site,))
    author = get_user_model().objects.create_user(username="workflow-author")
    reviewer = get_user_model().objects.create_user(username="workflow-reviewer")
    grant_cms_role(
        site=site, user=author, role=ContentRole.AUTHOR,
    )
    grant_cms_role(
        site=site, user=reviewer, role=ContentRole.REVIEWER,
    )
    url = ADMIN_PAGES.format(site_id=site.pk)
    author_token = _token(
        oidc, "5f1b2c3d-0000-4000-8000-000000000071", author.username,
    )
    created = client.post(
        url, {"title": "Workflow", "slug": "workflow"},
        content_type="application/json", **author_token,
    )
    assert created.status_code == 201, created.content
    page_id = created.json()["id"]
    assert created.json()["available_actions"] == ["submit"]

    submitted = client.post(
        f"{url}{page_id}/workflow/", {"action": "submit"},
        content_type="application/json", **author_token,
    )
    assert submitted.status_code == 200, submitted.content
    assert submitted.json()["available_actions"] == []
    forged_publish = client.post(
        f"{url}{page_id}/workflow/", {"action": "publish"},
        content_type="application/json", **author_token,
    )
    assert forged_publish.status_code == 403

    reviewer_token = _token(
        oidc, "5f1b2c3d-0000-4000-8000-000000000072", reviewer.username,
    )
    detail = client.get(f"{url}{page_id}/", **reviewer_token)
    assert detail.status_code == 200
    assert detail.json()["available_actions"] == ["approve", "reject"]
    history_url = f"{url}{page_id}/workflow-history/"
    history = client.get(history_url, **reviewer_token)
    assert history.status_code == 200
    assert [(item["from_status"], item["to_status"]) for item in history.json()] == [
        ("DRAFT", "IN_REVIEW"),
    ]

    rejected = client.post(
        f"{url}{page_id}/workflow/", {"action": "reject", "comment": "Needs sources."},
        content_type="application/json", **reviewer_token,
    )
    assert rejected.status_code == 200, rejected.content
    assert rejected.json()["review_comment"] == "Needs sources."
    stale_transition = client.post(
        f"{url}{page_id}/workflow/", {"action": "reject", "comment": "Stale review."},
        content_type="application/json", **reviewer_token,
    )
    assert stale_transition.status_code == 409
    assert stale_transition.json()["error"]["code"] == "conflict"
    assert "expected IN_REVIEW" in str(stale_transition.json()["error"]["details"])
    history = client.get(history_url, **reviewer_token)
    assert history.json()[-1]["comment"] == "Needs sources."

    outsider = get_user_model().objects.create_user(username="workflow-outsider")
    denied = client.get(
        history_url,
        **_token(oidc, "5f1b2c3d-0000-4000-8000-000000000073", outsider.username),
    )
    assert denied.status_code == 403


def test_page_review_to_publication_is_site_scoped_and_keeps_live_snapshot_immutable(
    client, oidc, pages_module, settings, sites,
):
    settings.ALLOWED_HOSTS = ["*"]
    site, other_site = sites
    _enable_public_pages((site, other_site))
    author, reviewer, publisher = [
        get_user_model().objects.create_user(username=f"workflow-e2e-{role}")
        for role in ("author", "reviewer", "publisher")
    ]
    for user, role in (
        (author, ContentRole.AUTHOR),
        (reviewer, ContentRole.REVIEWER),
        (publisher, ContentRole.PUBLISHER),
    ):
        grant_cms_role(site=site, user=user, role=role)

    def auth(user, suffix):
        return _token(
            oidc, f"5f1b2c3d-0000-4000-8000-00000000008{suffix}", user.username,
        )

    page_url = ADMIN_PAGES.format(site_id=site.pk)
    created = client.post(
        page_url,
        {
            "title": "Workflow E2E",
            "slug": "workflow-e2e",
            "blocks": [{"type": "paragraph", "html": "<p>Draft copy</p>"}],
        },
        content_type="application/json",
        **auth(author, "1"),
    )
    assert created.status_code == 201, created.content
    page_id = created.json()["id"]

    submitted = client.post(
        f"{page_url}{page_id}/workflow/", {"action": "submit"},
        content_type="application/json", **auth(author, "1"),
    )
    assert submitted.status_code == 200, submitted.content
    approved = client.post(
        f"{page_url}{page_id}/workflow/",
        {"action": "approve", "comment": "Reviewed and ready."},
        content_type="application/json", **auth(reviewer, "2"),
    )
    assert approved.status_code == 200, approved.content
    publisher_view = client.get(f"{page_url}{page_id}/", **auth(publisher, "3"))
    assert publisher_view.json()["available_actions"] == ["publish", "archive"]

    published = client.post(
        f"{page_url}{page_id}/workflow/", {"action": "publish"},
        content_type="application/json", **auth(publisher, "3"),
    )
    assert published.status_code == 200, published.content
    page = Page.objects.get(pk=page_id)
    snapshot = page.publication_snapshots.get(version=1)
    assert snapshot.payload["site_id"] == site.pk
    assert snapshot.payload["title"] == "Workflow E2E"

    live = client.get(
        f"{PUBLIC_PAGES}workflow-e2e/",
        HTTP_HOST=f"site-{site.pk}.uog.edu.et",
    )
    assert live.status_code == 200, live.content
    assert live.json()["title"] == "Workflow E2E"
    assert live.json()["blocks"] == [{"type": "paragraph", "html": "<p>Draft copy</p>"}]
    assert client.get(
        f"{PUBLIC_PAGES}workflow-e2e/",
        HTTP_HOST=f"site-{other_site.pk}.uog.edu.et",
    ).status_code == 404

    etag = client.get(f"{page_url}{page_id}/", **auth(author, "1"))["ETag"]
    live_edit = client.patch(
        f"{page_url}{page_id}/", {"title": "Silent overwrite"},
        content_type="application/json", HTTP_IF_MATCH=etag, **auth(author, "1"),
    )
    # Published Pages are edited in place (apps.cms.services.published_edits),
    # but the recorded publication snapshot is never rewritten.
    assert live_edit.status_code == 200, live_edit.content
    assert page.publication_snapshots.get(version=1).payload["title"] == "Workflow E2E"


def test_database_platform_administrator_can_author_without_keycloak_role(
    client, oidc, pages_module, sites,
):
    """Platform access comes from the active DB assignment, not a duplicate claim."""
    from django.core.management import call_command
    from apps.authorization.models import Role, UserRoleAssignment

    site, _ = sites
    _enable_pages_module((site,))
    client.defaults.update(oidc.header(realm_access={"roles": ["platform-viewer"]}))
    assert client.get("/api/me/").status_code == 200
    call_command("seed_rbac", verbosity=0)
    user = get_user_model().objects.get(username="devuser")
    UserRoleAssignment.objects.create(
        user=user,
        role=Role.objects.get(code="platform-administrator"),
        scope=UserRoleAssignment.Scope.PLATFORM,
    )

    url = ADMIN_PAGES.format(site_id=site.pk)
    created = client.post(
        url,
        {"title": "Platform draft", "slug": "platform-draft"},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    listed = client.get(url)
    assert listed.status_code == 200, listed.content


def test_page_reparenting_is_same_site_and_keeps_route_history(
    client, oidc, pages_module, sites,
):
    site, other_site = sites
    _enable_pages_module((site, other_site))
    client.defaults.update(oidc.header())
    client.get("/api/me/")
    _grant_database_platform_admin()
    parent = Page.objects.create(site=site, title="Parent", slug="parent")
    foreign_parent = Page.objects.create(
        site=other_site, title="Foreign parent", slug="foreign-parent",
    )
    page = Page.objects.create(site=site, title="Child", slug="child")
    url = f"{ADMIN_PAGES.format(site_id=site.pk)}{page.pk}/"
    etag = client.get(url)["ETag"]

    moved = client.patch(
        url,
        {"parent": str(parent.pk)},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert moved.status_code == 200, moved.content
    assert moved.json()["path"] == "/parent/child"
    assert page.redirects.filter(old_path="/child").exists()

    current_etag = moved["ETag"]
    cross_site = client.patch(
        url,
        {"parent": str(foreign_parent.pk)},
        content_type="application/json",
        HTTP_IF_MATCH=current_etag,
    )
    assert cross_site.status_code == 400


def test_public_routes_are_host_scoped_published_only_and_snapshot_backed(
    client, settings, sites,
):
    settings.ALLOWED_HOSTS = ["*"]
    site, other_site = sites
    _enable_public_pages((site, other_site))
    mine = Page.objects.create(
        site=site, title="Mine", slug="mine", is_homepage=True,
    )
    foreign = Page.objects.create(site=other_site, title="Foreign", slug="foreign-only")
    draft = Page.objects.create(site=site, title="Draft", slug="still-draft")
    hidden = Page.objects.create(
        site=site, title="Hidden", slug="hidden", visibility="HIDDEN",
    )
    unlisted = Page.objects.create(
        site=site, title="Unlisted", slug="unlisted", visibility="UNLISTED",
    )
    redirected = Page.objects.create(
        site=site, title="Route history", slug="old-route",
    )
    change_route(redirected, slug="new-route")
    _publish(mine)
    _publish(foreign)
    _publish(hidden)
    _publish(unlisted)
    _publish(redirected)
    homepage_slug = Page.objects.create(
        site=site, title="Homepage path", slug="homepage",
    )
    _publish(homepage_slug)

    host = f"site-{site.pk}.uog.edu.et"
    own = client.get(
        f"{PUBLIC_PAGES}mine/",
        HTTP_HOST=host,
    )
    assert own.status_code == 200
    assert own.json()["title"] == "Mine"
    assert own.json()["publication_version"] == 1
    assert own.json()["blocks"] == mine.publication_snapshots.get().payload["blocks"]
    homepage = client.get(
        "/api/v1/site-context/homepage/", HTTP_HOST=host,
    )
    assert homepage.status_code == 200
    assert homepage.json()["slug"] == "mine"
    assert client.get(
        f"{PUBLIC_PAGES}homepage/", HTTP_HOST=host,
    ).json()["slug"] == "homepage"

    assert client.get(
        f"{PUBLIC_PAGES}still-draft/", HTTP_HOST=host,
    ).status_code == 404
    assert client.get(
        f"{PUBLIC_PAGES}foreign-only/",
        HTTP_HOST=host,
    ).status_code == 404
    assert client.get(
        f"{PUBLIC_PAGES}hidden/", HTTP_HOST=host,
    ).status_code == 404
    assert client.get(
        f"{PUBLIC_PAGES}unlisted/", HTTP_HOST=host,
    ).status_code == 200
    old_route = client.get(
        f"{PUBLIC_PAGES}old-route/", HTTP_HOST=host,
    )
    assert old_route.status_code == 308
    assert old_route["Location"] == f"{PUBLIC_PAGES}new-route/"
    assert client.get(
        f"{PUBLIC_PAGES}foreign-only/",
        HTTP_HOST=f"site-{other_site.pk}.uog.edu.et",
    ).status_code == 200
    listing = client.get(
        f"{PUBLIC_PAGES}?page=1&page_size=100", HTTP_HOST=host,
    )
    assert listing.status_code == 200
    assert {
        entry["slug"] for entry in listing.json()["results"]
    } == {"mine", "new-route", "homepage"}
    assert client.get(
        f"{PUBLIC_PAGES}mine/?site_id={other_site.pk}", HTTP_HOST=host,
    ).status_code == 400
    assert client.get(
        f"{PUBLIC_PAGES}mine/", HTTP_HOST="unregistered.uog.edu.et",
    ).status_code == 404


def test_publication_versions_invalidate_public_cache_on_unpublish(
    client, settings, sites, django_capture_on_commit_callbacks,
):
    settings.ALLOWED_HOSTS = ["*"]
    site, _ = sites
    _enable_public_pages((site,))
    page = Page.objects.create(site=site, title="Welcome", slug="welcome")
    _publish(page)
    host = f"site-{site.pk}.uog.edu.et"
    url = f"{PUBLIC_PAGES}welcome/"
    cached = client.get(url, HTTP_HOST=host)
    assert cached.status_code == 200
    old_version = current_publication_version(site.pk, page.locale)
    old_key = public_cache_key(
        site.pk, page.locale, f"page:{page.path}", version=old_version,
    )
    assert get_public_cache(site.pk, old_key) is not None
    initial_list = client.get(PUBLIC_PAGES, HTTP_HOST=host)
    assert initial_list.json()["count"] == 1
    old_list_key = public_cache_key(
        site.pk, page.locale, "list:parent=:page=1:size=20",
        version=old_version,
    )
    assert get_public_cache(site.pk, old_list_key) is not None

    next_page = Page.objects.create(
        site=site, title="Next", slug="next",
    )
    _publish(next_page)
    published_version = current_publication_version(site.pk, page.locale)
    assert published_version == old_version + 1
    refreshed_list = client.get(PUBLIC_PAGES, HTTP_HOST=host)
    assert refreshed_list.json()["count"] == 2
    assert refreshed_list["X-Publication-Version"] == str(published_version)
    assert client.get(url, HTTP_HOST=host).status_code == 200

    publisher = get_user_model().objects.create_user(username="public-unpublisher")
    with django_capture_on_commit_callbacks(execute=True):
        transition_with_site_role(page, "unpublish", publisher)
    assert SitePublicationVersion.objects.get(
        site=site, locale=page.locale,
    ).version == published_version + 1
    current_page_key = public_cache_key(
        site.pk, page.locale, f"page:{page.path}", version=published_version,
    )
    assert get_public_cache(site.pk, current_page_key) is None
    assert client.get(url, HTTP_HOST=host).status_code == 404
    assert client.get(PUBLIC_PAGES, HTTP_HOST=host).json()["count"] == 1


def test_disabling_pages_blocks_management_and_delivery_but_keeps_content(
    client, oidc, platform_admin, pages_module, settings, sites,
):
    settings.ALLOWED_HOSTS = ["*"]
    site, _ = sites
    _enable_public_pages((site,))
    host = {"HTTP_HOST": f"site-{site.pk}.uog.edu.et"}
    page_url = ADMIN_PAGES.format(site_id=site.pk)

    created = client.post(
        page_url,
        {"title": "Retained", "slug": "retained"},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    page_id = created.json()["id"]
    _publish(Page.objects.get(pk=page_id))
    assert client.get(f"{PUBLIC_PAGES}retained/", **host).status_code == 200

    disable_module_for_site(site.pk, pages_module.pk)

    retained_list = client.get(page_url)
    assert retained_list.status_code == 200
    assert retained_list.json()["count"] == 1
    assert client.get(f"{page_url}{page_id}/").status_code == 200
    assert client.post(
        page_url,
        {"title": "Blocked", "slug": "blocked"},
        content_type="application/json",
    ).status_code == 400
    assert client.get(f"{PUBLIC_PAGES}retained/", **host).status_code == 404

    enable_module_for_site(site.pk, pages_module.pk)

    restored = client.get(page_url)
    assert restored.status_code == 200
    assert restored.json()["count"] == 1
    assert Page.objects.filter(pk=page_id).exists()
    assert client.get(f"{PUBLIC_PAGES}retained/", **host).status_code == 200


def test_public_delivery_is_closed_when_the_pages_module_is_not_enabled(
    client, settings, sites,
):
    settings.ALLOWED_HOSTS = ["*"]
    site, _ = sites
    activate_site(site.pk)
    SiteDomain.objects.create(
        site=site,
        hostname=f"disabled-{site.pk}.uog.edu.et",
        is_primary=True,
        status=SiteDomain.Status.ACTIVE,
    )
    response = client.get(
        PUBLIC_PAGES,
        HTTP_HOST=f"disabled-{site.pk}.uog.edu.et",
    )
    assert response.status_code == 404


def test_disabling_pages_blocks_management_without_deleting_the_page(
    client, oidc, settings, sites,
):
    settings.ALLOWED_HOSTS = ["*"]
    site, other_site = sites
    _enable_public_pages((site,))
    client.defaults.update(oidc.header())
    client.get("/api/me/")
    _grant_database_platform_admin()
    page_url = ADMIN_PAGES.format(site_id=site.pk)
    created = client.post(
        page_url,
        {
            "title": "Admissions",
            "slug": "admissions",
            "blocks": [{
                "type": "paragraph",
                "html": "<p>Open<script>alert(1)</script></p>",
            }],
        },
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    page_id = created.json()["id"]
    assert "<script" not in created.json()["blocks"][0]["html"]
    module = Module.objects.get(code="PAGES")
    from apps.sites.services.modules import disable_module_for_site
    disable_module_for_site(site.pk, module.pk)

    listed = client.get(page_url)
    assert listed.status_code == 200
    assert listed.json()["results"][0]["id"] == page_id
    blocked = client.post(
        page_url,
        {"title": "Another", "slug": "another"},
        content_type="application/json",
    )
    assert blocked.status_code == 400
    assert blocked.json()["error"]["details"]["reason"] == "module_disabled"
    etag = client.get(f"{page_url}{page_id}/")["ETag"]
    edited = client.patch(
        f"{page_url}{page_id}/",
        {"title": "Changed"},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert edited.status_code == 400
    assert edited.json()["error"]["details"]["reason"] == "module_disabled"
    submitted = client.post(
        f"{page_url}{page_id}/workflow/",
        {"action": "submit"},
        content_type="application/json",
    )
    assert submitted.status_code == 400
    assert submitted.json()["error"]["details"]["reason"] == "module_disabled"
    assert Page.objects.get(pk=page_id).title == "Admissions"
    assert client.get(
        PUBLIC_PAGES, HTTP_HOST=f"site-{site.pk}.uog.edu.et",
    ).status_code == 404
    assert Page.objects.filter(pk=page_id).exists()
    assert not Page.objects.filter(site=other_site, slug="another").exists()


def test_homepage_assignment_publish_and_rejection_stay_on_one_site(
    client, oidc, settings, sites,
):
    settings.ALLOWED_HOSTS = ["*"]
    site, other_site = sites
    _enable_public_pages((site, other_site))
    client.defaults.update(oidc.header())
    client.get("/api/me/")
    _grant_database_platform_admin()
    page_url = ADMIN_PAGES.format(site_id=site.pk)
    created = client.post(
        page_url,
        {"title": "Welcome", "slug": "welcome"},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    page_id = created.json()["id"]
    homepage = client.post(f"{page_url}{page_id}/homepage/")
    assert homepage.status_code == 400, homepage.content
    assert homepage.json().get("error")
    assert client.post(
        f"{ADMIN_PAGES.format(site_id=other_site.pk)}{page_id}/homepage/",
    ).status_code == 404

    submitted = client.post(
        f"{page_url}{page_id}/workflow/",
        {"action": "submit"},
        content_type="application/json",
    )
    assert submitted.status_code == 200
    reviewer = get_user_model().objects.create_user(username="homepage-reviewer")
    rejected = client.post(
        f"{page_url}{page_id}/workflow/",
        {"action": "reject", "comment": "Needs a clearer title."},
        content_type="application/json",
    )
    assert rejected.status_code == 403
    grant_cms_role(
        site=site, user=reviewer, role=ContentRole.REVIEWER,
    )
    rejected = client.post(
        f"{page_url}{page_id}/workflow/",
        {"action": "reject", "comment": "Needs a clearer title."},
        content_type="application/json",
        **_token(oidc, "5f1b2c3d-0000-4000-8000-000000000044", reviewer.username),
    )
    assert rejected.status_code == 200, rejected.content
    assert rejected.json()["status"] == ContentStatus.DRAFT
    host = f"site-{site.pk}.uog.edu.et"
    assert client.get(
        "/api/v1/site-context/homepage/", HTTP_HOST=host,
    ).status_code == 404
    assert client.get(
        f"{PUBLIC_PAGES}welcome/", HTTP_HOST=host,
    ).status_code == 404


def test_page_duplicate_creates_an_independent_draft_copy(
    client, oidc, pages_module, sites,
):
    site, other_site = sites
    _enable_pages_module((site, other_site))
    client.defaults.update(oidc.header())
    client.get("/api/me/")
    _grant_database_platform_admin()
    page_url = ADMIN_PAGES.format(site_id=site.pk)
    created = client.post(
        page_url,
        {
            "title": "Admissions",
            "slug": "admissions",
            "blocks": [{"type": "paragraph", "html": "<p>Apply now</p>"}],
            "seo": {"meta_title": "Admissions"},
        },
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    page_id = created.json()["id"]

    copied = client.post(f"{page_url}{page_id}/duplicate/", {}, content_type="application/json")
    assert copied.status_code == 201, copied.content
    body = copied.json()
    assert body["id"] != page_id
    assert body["status"] == ContentStatus.DRAFT
    assert body["title"] == "Admissions (Copy)"
    assert body["slug"] == "admissions-copy"
    assert body["path"] == "/admissions-copy"
    assert body["is_homepage"] is False
    assert body["draft_of"] is None
    assert body["blocks"] == [{"type": "paragraph", "html": "<p>Apply now</p>"}]
    assert body["seo"] == {"meta_title": "Admissions"}
    assert copied["Location"].endswith(f"/pages/{body['id']}/")

    again = client.post(f"{page_url}{page_id}/duplicate/", {}, content_type="application/json")
    assert again.status_code == 201, again.content
    assert again.json()["slug"] == "admissions-copy-2"

    source = client.get(f"{page_url}{page_id}/")
    assert source.json()["slug"] == "admissions"
    assert source.json()["title"] == "Admissions"
    assert client.post(
        f"{ADMIN_PAGES.format(site_id=other_site.pk)}{page_id}/duplicate/",
        {},
        content_type="application/json",
    ).status_code == 404

    reviewer = get_user_model().objects.create_user(username="pages-duplicate-reviewer")
    grant_cms_role(site=site, user=reviewer, role=ContentRole.REVIEWER)
    denied = client.post(
        f"{page_url}{page_id}/duplicate/",
        {},
        content_type="application/json",
        **_token(oidc, "5f1b2c3d-0000-4000-8000-000000000055", reviewer.username),
    )
    assert denied.status_code == 403
