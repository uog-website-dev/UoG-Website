"""Who's Who applications stay private until review, approval, and publication."""
import pytest
from tests.test_media_uploads import pdf_document

from apps.cms.tests.test_assistant import _login
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.cms.whoswho_models import WhoDocument, WhoProfile, WhoProfileStatus
from apps.sites.models import Module, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site

pytestmark = pytest.mark.django_db

APPLICATION = {
    "full_name": "Amina Bekele",
    "professional_title": "Professor",
    "category": "academic",
    "affiliation": "College of Medicine",
    "headline": "Community health researcher",
    "short_biography": "Amina leads community health research.",
    "biography": "Professor Amina Bekele has served the university for twenty years.",
    "achievements": "Founded the community clinic programme.",
    "contributions": "Trained rural health officers.",
    "education": [{"qualification": "MD", "institution": "University of Gondar", "year": "1998"}],
    "career": [{"position": "Professor", "organization": "University of Gondar", "years": "2004-present"}],
    "applicant_email": "amina@example.test",
    "applicant_phone": "0911000000",
    "consent_to_publish": True,
}


def _enable(site):
    activate_site(site.pk)
    SiteDomain.objects.get_or_create(
        site=site,
        hostname=f"site-{site.pk}.uog.edu.et",
        defaults={"is_primary": True, "status": SiteDomain.Status.ACTIVE},
    )
    module = Module.objects.get(code="WHO_IS_WHO")
    if not module.is_enabled:
        module.is_enabled = True
        module.save(update_fields=("is_enabled",))
    enable_module_for_site(site.pk, module.pk)


def _act(client, site, profile_id, action, payload=None):
    return client.post(
        f"/api/v1/sites/{site.pk}/whoswho/{profile_id}/{action}/",
        payload or {},
        content_type="application/json",
    )


def test_application_requires_review_approval_and_publication(client, oidc, sites):
    site, other = sites
    _enable(site)
    _enable(other)
    host = f"site-{site.pk}.uog.edu.et"
    submitted = client.post(
        "/api/v1/site-context/whoswho/applications/",
        APPLICATION,
        content_type="application/json",
        HTTP_HOST=host,
    )
    assert submitted.status_code == 201
    receipt = submitted.json()
    assert receipt["status"] == WhoProfileStatus.IN_REVIEW
    assert receipt["reference_number"].startswith("UOG-WW-")
    assert "applicant_email" not in receipt
    profile = WhoProfile.objects.get(site=site, reference_number=receipt["reference_number"])
    hidden = client.get("/api/v1/site-context/whoswho/profiles/amina-bekele/", HTTP_HOST=host)
    assert hidden.status_code == 404

    _login(client, oidc, username="whoswho-admin", role="site-administrator", site=site)
    skipped = _act(client, site, profile.pk, "publish")
    assert skipped.status_code == 400
    approved_too_soon = _act(client, site, profile.pk, "approve")
    assert approved_too_soon.status_code == 400
    reviewed = _act(client, site, profile.pk, "review", {"notes": "Biography is complete."})
    assert reviewed.status_code == 200
    assert reviewed.json()["reviewed"] is True
    still_private = client.get("/api/v1/site-context/whoswho/", HTTP_HOST=host)
    assert still_private.status_code == 200
    assert still_private.json()["recent"] == []
    unpublished_approve = _act(client, site, profile.pk, "publish")
    assert unpublished_approve.status_code == 400
    approved = _act(client, site, profile.pk, "approve")
    assert approved.status_code == 200
    assert approved.json()["status"] == WhoProfileStatus.APPROVED
    approved_hidden = client.get("/api/v1/site-context/whoswho/profiles/amina-bekele/", HTTP_HOST=host)
    assert approved_hidden.status_code == 404
    published = _act(client, site, profile.pk, "publish")
    assert published.status_code == 200
    visible = client.get("/api/v1/site-context/whoswho/profiles/amina-bekele/", HTTP_HOST=host)
    assert visible.status_code == 200
    body = visible.json()
    assert body["full_name"] == "Amina Bekele"
    assert "applicant_email" not in body
    assert "review_notes" not in body
    crossed = client.get("/api/v1/site-context/whoswho/profiles/amina-bekele/", HTTP_HOST=f"site-{other.pk}.uog.edu.et")
    assert crossed.status_code == 404
    unpublished = _act(client, site, profile.pk, "unpublish")
    assert unpublished.status_code == 200
    assert unpublished.json()["status"] == WhoProfileStatus.APPROVED
    gone = client.get("/api/v1/site-context/whoswho/profiles/amina-bekele/", HTTP_HOST=host)
    assert gone.status_code == 404
    deleted = client.delete(f"/api/v1/sites/{site.pk}/whoswho/{profile.pk}/")
    assert deleted.status_code == 204
    assert not WhoProfile.objects.filter(pk=profile.pk).exists()


def test_admin_draft_cannot_skip_review(client, oidc, sites):
    site = sites[0]
    _enable(site)
    _login(client, oidc, username="whoswho-editor", role="site-administrator", site=site)
    created = client.post(
        f"/api/v1/sites/{site.pk}/whoswho/",
        {
            "full_name": "Dawit Alemu",
            "short_biography": "Alumnus and mentor.",
            "biography": "Dawit Alemu supports student mentoring.",
        },
        content_type="application/json",
    )
    assert created.status_code == 201
    profile_id = created.json()["id"]
    assert created.json()["status"] == WhoProfileStatus.DRAFT
    assert _act(client, site, profile_id, "publish").status_code == 400
    assert _act(client, site, profile_id, "approve").status_code == 400
    assert _act(client, site, profile_id, "submit").status_code == 200
    assert _act(client, site, profile_id, "publish").status_code == 400
    assert _act(client, site, profile_id, "review").status_code == 200
    assert _act(client, site, profile_id, "approve").status_code == 200
    assert _act(client, site, profile_id, "publish").status_code == 200


def test_draft_review_keeps_application_number_and_private_documents(client, oidc, sites):
    site = sites[0]
    _enable(site)
    host = f"site-{site.pk}.uog.edu.et"
    draft = client.post(
        "/api/v1/site-context/whoswho/applications/draft/",
        {**APPLICATION, "first_name": "Amina", "last_name": "Bekele", "consent_to_publish": False},
        content_type="application/json",
        HTTP_HOST=host,
    )
    assert draft.status_code == 201
    body = draft.json()
    reference = body["reference_number"]
    token = body["access_token"]
    assert reference.startswith("UOG-WW-")
    assert body["status"] == WhoProfileStatus.DRAFT
    uploaded = client.post(
        "/api/v1/site-context/whoswho/applications/documents/",
        {
            "reference_number": reference,
            "applicant_email": APPLICATION["applicant_email"],
            "access_token": token,
            "document_type": "cv",
            "file": SimpleUploadedFile("amina-cv.pdf", pdf_document(), content_type="application/pdf"),
        },
        HTTP_HOST=host,
    )
    assert uploaded.status_code == 201
    submitted = client.post(
        "/api/v1/site-context/whoswho/applications/submit/",
        {
            "reference_number": reference,
            "applicant_email": APPLICATION["applicant_email"],
            "access_token": token,
            "full_name": APPLICATION["full_name"],
            "short_biography": APPLICATION["short_biography"],
            "biography": APPLICATION["biography"],
            "consent_to_publish": True,
        },
        content_type="application/json",
        HTTP_HOST=host,
    )
    assert submitted.status_code == 200
    tracked = client.post(
        "/api/v1/site-context/whoswho/applications/status/",
        {"reference_number": reference, "applicant_email": APPLICATION["applicant_email"]},
        content_type="application/json",
        HTTP_HOST=host,
    )
    assert tracked.status_code == 200
    detail = tracked.json()
    assert detail["reference_number"] == reference
    assert detail["status"] == WhoProfileStatus.IN_REVIEW
    assert set(detail) == {"reference_number", "status", "status_label"}
    assert tracked["Cache-Control"] == "private, no-store"
    assert "access_token" not in detail
    hidden = client.get("/api/v1/site-context/whoswho/profiles/amina-bekele/", HTTP_HOST=host)
    assert hidden.status_code == 404
    document = WhoDocument.objects.get(profile__reference_number=reference)
    public_file = client.get(
        f"/api/v1/sites/{site.pk}/whoswho/{document.profile_id}/documents/{document.pk}/file/",
        HTTP_HOST=host,
    )
    assert public_file.status_code in {401, 403}
    _login(client, oidc, username="whoswho-files", role="site-administrator", site=site)
    private_file = client.get(f"/api/v1/sites/{site.pk}/whoswho/{document.profile_id}/documents/{document.pk}/file/")
    assert private_file.status_code == 200
    accepted = client.get(
        f"/api/v1/sites/{site.pk}/whoswho/{document.profile_id}/documents/{document.pk}/file/",
        HTTP_ACCEPT="application/octet-stream",
    )
    assert accepted.status_code == 200
    assert accepted["Content-Disposition"].startswith("attachment")


def test_application_requires_consent_and_ignores_honeypot(client, sites):
    site = sites[0]
    _enable(site)
    host = f"site-{site.pk}.uog.edu.et"
    refused = client.post(
        "/api/v1/site-context/whoswho/applications/",
        {**APPLICATION, "consent_to_publish": False},
        content_type="application/json",
        HTTP_HOST=host,
    )
    assert refused.status_code == 400
    trapped = client.post(
        "/api/v1/site-context/whoswho/applications/",
        {**APPLICATION, "website": "https://spam.example"},
        content_type="application/json",
        HTTP_HOST=host,
    )
    assert trapped.status_code == 201
    assert WhoProfile.objects.filter(site=site).count() == 0


def test_site_specialists_and_public_directory(client, oidc, sites):
    from apps.sites.services.modules import disable_module_for_site

    site, other = sites
    _enable(site)
    _enable(other)
    host = f"site-{site.pk}.uog.edu.et"
    base = f"/api/v1/sites/{site.pk}/whoswho/"
    public = "/api/v1/site-context/whoswho/profiles/"
    _login(client, oidc, username="who-admin", role="site-administrator", site=site)
    response = client.post(base, {**APPLICATION, "featured": True}, content_type="application/json")
    assert response.status_code == 201, response.content
    pk = response.json()["id"]
    assert _act(client, site, pk, "submit").status_code == 200
    for role, allowed, denied in [
        ("reviewer", "review", "approve"),
        ("approver", "approve", "publish"),
        ("publisher", "publish", "review"),
    ]:
        _login(client, oidc, username=f"who-{role}", role=f"whoswho-{role}", site=site)
        assert client.get(base).status_code == 200
        assert client.get(f"/api/v1/sites/{other.pk}/whoswho/").status_code == 403
        assert client.post(base, APPLICATION, content_type="application/json").status_code == 403
        assert client.delete(f"{base}{pk}/").status_code == 403
        assert _act(client, site, pk, denied).status_code == 403
        assert client.get(public, HTTP_HOST=host).json()["count"] == 0
        result = _act(client, site, pk, allowed)
        assert result.status_code == 200, result.content
    assert not result.json()["applicant_email"]
    assert client.get(public + "?page_size=1", HTTP_HOST=host).json()["results"][0]["id"] == pk
    assert client.get(public + "?page_size=101", HTTP_HOST=host).status_code == 400
    assert client.get(public, HTTP_HOST=f"site-{other.pk}.uog.edu.et").json()["count"] == 0
    assert _act(client, site, pk, "unpublish").status_code == 200
    assert not client.get(public, HTTP_HOST=host).json()["results"]
    disable_module_for_site(site.pk, Module.objects.get(code="WHO_IS_WHO").pk)
    assert _act(client, site, pk, "publish").status_code == 403


@pytest.mark.parametrize(("name", "content"), [
    ("fake.pdf", b"plain text"),
    ("broken.pdf", b"%PDF-1.4 broken"),
    ("renamed.png", b"invalid image"),
    ("legacy.doc", b"unsupported"),
    ("large.pdf", b"x" * (3 * 1024 * 1024 + 1)),
])
def test_invalid_attachment_rejected_before_storage(client, sites, name, content):
    site = sites[0]
    _enable(site)
    host = f"site-{site.pk}.uog.edu.et"
    base = "/api/v1/site-context/whoswho/applications/"
    draft = client.post(base + "draft/", APPLICATION, content_type="application/json", HTTP_HOST=host).json()
    response = client.post(base + "documents/", {
        "applicant_email": APPLICATION["applicant_email"],
        "reference_number": draft["reference_number"], "access_token": draft["access_token"],
        "file": SimpleUploadedFile(name, content, content_type="application/pdf"),
    }, HTTP_HOST=host)
    assert response.status_code == 400, response.content
    assert not WhoDocument.objects.filter(site=site).exists()


@pytest.mark.django_db(transaction=True)
def test_parallel_first_references_and_late_draft_save(sites):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier, Event

    from django.db import connections, transaction
    from apps.cms.api.whoswho import _next_reference, _owned_draft, _token_hash, APPLICANT_EDITABLE

    site = sites[0]
    barrier = Barrier(2)
    email = APPLICATION["applicant_email"]

    def allocate(index):
        try:
            with transaction.atomic():
                barrier.wait(timeout=10)
                number = _next_reference(site)
                WhoProfile.objects.create(site=site, slug=f"person-{index}", full_name=f"Person {index}",
                                          reference_number=number, applicant_email=email,
                                          access_token_hash=_token_hash("secret"))
                return number
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        numbers = list(pool.map(allocate, range(2)))
        assert len(set(numbers)) == 2
        started = Event()

        def late_edit():
            try:
                with transaction.atomic():
                    started.set()
                    return _owned_draft(site, numbers[0], email, "secret").status in APPLICANT_EDITABLE
            finally:
                connections.close_all()

        with transaction.atomic():
            profile = _owned_draft(site, numbers[0], email, "secret")
            profile.status = WhoProfileStatus.IN_REVIEW
            profile.save()
            future = pool.submit(late_edit)
            assert started.wait(10)
            assert not future.done()
        assert not future.result(timeout=10)


def _draft(client, host, **extra):
    response = client.post(
        "/api/v1/site-context/whoswho/applications/draft/",
        {**APPLICATION, "consent_to_publish": False},
        content_type="application/json",
        HTTP_HOST=host,
        **extra,
    )
    assert response.status_code == 201, response.content
    return response.json()


def test_full_application_with_eight_documents_is_not_throttled(client, sites, settings):
    """Draft, the maximum 8 uploads and submit fit one visitor's budgets."""
    from django.core.cache import cache

    cache.clear()
    settings.TRUSTED_PROXY_HOSTS = ["10.0.0.8"]
    site = sites[0]
    _enable(site)
    host = f"site-{site.pk}.uog.edu.et"
    proxied = {"REMOTE_ADDR": "10.0.0.8", "HTTP_X_REAL_IP": "198.51.100.7"}
    body = _draft(client, host, **proxied)
    for index in range(8):
        uploaded = client.post(
            "/api/v1/site-context/whoswho/applications/documents/",
            {
                "reference_number": body["reference_number"],
                "applicant_email": APPLICATION["applicant_email"],
                "access_token": body["access_token"],
                "document_type": "cv",
                "file": SimpleUploadedFile(f"cv-{index}.pdf", pdf_document(), content_type="application/pdf"),
            },
            HTTP_HOST=host,
            **proxied,
        )
        assert uploaded.status_code == 201, (index, uploaded.status_code)
    submitted = client.post(
        "/api/v1/site-context/whoswho/applications/submit/",
        {**APPLICATION, "reference_number": body["reference_number"], "access_token": body["access_token"]},
        content_type="application/json",
        HTTP_HOST=host,
        **proxied,
    )
    assert submitted.status_code == 200, submitted.content
    # A second visitor behind the same proxy has an independent budget.
    _draft(client, host, REMOTE_ADDR="10.0.0.8", HTTP_X_REAL_IP="198.51.100.8")


def test_status_lookup_limits_failed_guesses_per_email(client, sites):
    """Rotating addresses does not allow enumerating application numbers for one email."""
    from django.core.cache import cache

    from apps.cms.api.whoswho import STATUS_MISS_LIMIT

    cache.clear()
    site = sites[0]
    _enable(site)
    host = f"site-{site.pk}.uog.edu.et"
    body = _draft(client, host)

    def lookup(reference, address):
        return client.post(
            "/api/v1/site-context/whoswho/applications/status/",
            {"reference_number": reference, "applicant_email": APPLICATION["applicant_email"]},
            content_type="application/json",
            HTTP_HOST=host,
            REMOTE_ADDR=address,
        )

    for index in range(STATUS_MISS_LIMIT):
        assert lookup(f"UOG-WW-2099-{index:06d}", f"203.0.113.{index + 1}").status_code == 404
    blocked = lookup(body["reference_number"], "203.0.113.200")
    assert blocked.status_code == 429
    # Another applicant's lookups are unaffected.
    other = client.post(
        "/api/v1/site-context/whoswho/applications/status/",
        {"reference_number": body["reference_number"], "applicant_email": "someone-else@example.test"},
        content_type="application/json",
        HTTP_HOST=host,
        REMOTE_ADDR="203.0.113.201",
    )
    assert other.status_code == 404
