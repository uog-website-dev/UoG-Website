"""Semantic retrieval, conversations, evaluation, and assistant analytics."""
import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.authorization.models import UserRoleAssignment
from apps.cms.assistant_embeddings import cosine, embed_text, refresh_site_embeddings
from apps.cms.assistant_eval import evaluate_site
from apps.cms.assistant_models import AssistantEmbedding, AssistantTurn, KnowledgeArticle, KnowledgeCategory
from apps.cms.tests.test_assistant import _enable_assistant, _login

pytestmark = pytest.mark.django_db


def test_local_embeddings_are_stable_and_similar_for_related_text():
    first = embed_text("Campus visits start at the registrar office")
    second = embed_text("Campus visits start at the registrar office")
    other = embed_text("quantum banana schedule")
    assert first == second
    assert cosine(first, second) > 0.99
    assert cosine(first, other) < cosine(first, second)


def test_embeddings_stay_on_their_site_and_drop_deleted_articles(sites):
    site, other = sites
    _enable_assistant(site)
    _enable_assistant(other)
    category = KnowledgeCategory.objects.create(site=site, name="Admissions", slug="admissions")
    article = KnowledgeArticle.objects.create(
        site=site, category=category, title="Campus visit",
        body="Campus visits start at the registrar office on weekdays.",
        status=KnowledgeArticle.Status.PUBLISHED,
    )
    refresh_site_embeddings(site)
    refresh_site_embeddings(other)
    assert AssistantEmbedding.objects.filter(site=site, title="Campus visit").exists()
    assert not AssistantEmbedding.objects.filter(site=other, title="Campus visit").exists()
    article.delete()
    refresh_site_embeddings(site)
    assert not AssistantEmbedding.objects.filter(site=site, object_key=str(article.pk)).exists()


def test_public_retrieval_does_not_use_draft_embeddings(client, sites, settings):
    settings.ASSISTANT_API_KEY = ""
    site = sites[0]
    _enable_assistant(site)
    category = KnowledgeCategory.objects.create(site=site, name="Admissions", slug="admissions")
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Campus visit",
        body="Campus visits start at the registrar office on weekdays.",
        status=KnowledgeArticle.Status.PUBLISHED,
    )
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Secret draft",
        body="Unpublished scholarship code ALPHA.",
        status=KnowledgeArticle.Status.DRAFT,
    )
    refresh_site_embeddings(site)
    response = client.post(
        "/api/v1/site-context/assistant/chat/",
        {"message": "What is the unpublished scholarship code?"},
        content_type="application/json",
        HTTP_HOST=f"site-{site.pk}.uog.edu.et",
    )
    assert response.status_code == 200
    assert "ALPHA" not in response.json()["answer"]
    assert all(row["title"] != "Secret draft" for row in response.json()["sources"])


def test_signed_in_conversation_is_saved_and_revalidated(client, oidc, sites, settings):
    settings.ASSISTANT_API_KEY = ""
    site = sites[0]
    _enable_assistant(site)
    user = _login(client, oidc, username="asst-editor", role="editor", site=site)
    category = KnowledgeCategory.objects.create(site=site, name="Admissions", slug="admissions")
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Campus visit",
        body="Campus visits start at the registrar office on weekdays.",
        status=KnowledgeArticle.Status.PUBLISHED,
    )
    chat = client.post(
        f"/api/v1/sites/{site.pk}/assistant/chat/",
        {"message": "Where do campus visits start?"},
        content_type="application/json",
    )
    assert chat.status_code == 200
    conversation_id = chat.json()["conversation_id"]
    assert conversation_id
    listed = client.get(f"/api/v1/sites/{site.pk}/assistant/conversations/?q=campus")
    assert listed.status_code == 200
    assert any(row["id"] == conversation_id for row in listed.json())
    renamed = client.patch(
        f"/api/v1/sites/{site.pk}/assistant/conversations/{conversation_id}/",
        {"title": "Campus questions"},
        content_type="application/json",
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Campus questions"
    detail = client.get(f"/api/v1/sites/{site.pk}/assistant/conversations/{conversation_id}/")
    assert detail.status_code == 200
    assert detail.json()["messages"]
    deleted = client.delete(f"/api/v1/sites/{site.pk}/assistant/conversations/{conversation_id}/")
    assert deleted.status_code == 204
    assert user.username == "asst-editor"


def test_conversation_history_hides_sources_after_permission_loss(client, oidc, sites, settings):
    settings.ASSISTANT_API_KEY = ""
    site = sites[0]
    _enable_assistant(site)
    _login(client, oidc, username="asst-reviewer", role="reviewer", site=site)
    category = KnowledgeCategory.objects.create(site=site, name="Internal", slug="internal")
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Draft handbook",
        body="The private handbook code is VIOLET.",
        status=KnowledgeArticle.Status.DRAFT,
    )
    refresh_site_embeddings(site)
    from apps.cms.assistant_conversations import remember_turn
    from apps.cms.assistant_models import AssistantConversation

    user = get_user_model().objects.get(username="asst-reviewer")
    conversation_id = remember_turn(
        site=site,
        user=user,
        conversation_id="",
        channel="admin",
        question="What is the handbook code?",
        answer="The private handbook code is VIOLET.",
        sources=[{"title": "Draft handbook", "href": "/admin", "kind": "knowledge"}],
    )
    UserRoleAssignment.objects.filter(user=user, site=site).update(revoked_at=timezone.now())
    detail = client.get(f"/api/v1/sites/{site.pk}/assistant/conversations/{conversation_id}/")
    assert detail.status_code == 200
    assistant = [row for row in detail.json()["messages"] if row["role"] == "assistant"][-1]
    assert "VIOLET" not in assistant["content"]
    assert AssistantConversation.objects.filter(pk=conversation_id, user=user).exists()


def test_analytics_and_evaluation_report_site_metrics(client, oidc, sites, settings):
    settings.ASSISTANT_API_KEY = ""
    site = sites[0]
    _enable_assistant(site)
    category = KnowledgeCategory.objects.create(site=site, name="Admissions", slug="admissions")
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Campus visit",
        body="Campus visits start at the registrar office on weekdays.",
        status=KnowledgeArticle.Status.PUBLISHED,
    )
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Secret draft",
        body="Unpublished scholarship code ALPHA.",
        status=KnowledgeArticle.Status.DRAFT,
    )
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Draft handbook",
        body="The private handbook code is VIOLET.",
        status=KnowledgeArticle.Status.DRAFT,
    )
    client.post(
        "/api/v1/site-context/assistant/chat/",
        {"message": "Where do campus visits start?"},
        content_type="application/json",
        HTTP_HOST=f"site-{site.pk}.uog.edu.et",
    )
    _login(client, oidc, username="asst-admin", role="site-administrator", site=site)
    analytics = client.get(f"/api/v1/sites/{site.pk}/assistant/analytics/")
    assert analytics.status_code == 200
    body = analytics.json()
    assert body["questions"] >= 1
    assert "average_duration_ms" in body
    assert AssistantTurn.objects.filter(site=site).exists()
    report = evaluate_site(site, answers=True)
    assert report["security_violations"] == 0
    assert report["cases"]
    public_case = next(row for row in report["cases"] if row["id"] == "public-knowledge")
    assert public_case["recall"] == 1
    assert public_case["faithfulness"] == 1


def test_evaluation_covers_staff_news_events_documents_and_statistics(client, sites, settings, monkeypatch):
    from datetime import datetime, timezone as dt_timezone
    from types import SimpleNamespace

    from apps.api.models import Post
    from apps.cms.event_models import Event
    from apps.cms.models import Document, Page
    from apps.cms.staff_profile_models import StaffProfile, StaffProfileCategory, StaffProfileStatus
    from apps.cms.tests.test_page_api import _publish
    from apps.cms.tests.test_public_posts import _publish as publish_post
    from apps.sites.models import Module
    from apps.sites.services.modules import enable_module_for_site

    monkeypatch.setattr(
        "apps.media.document_references.validate_document_file",
        lambda *args, **kwargs: SimpleNamespace(detected_mime="application/pdf", original_filename="handbook.pdf", byte_count=42),
    )
    monkeypatch.setattr("apps.media.document_references.record_document_file", lambda *args, **kwargs: None)
    settings.ASSISTANT_API_KEY = ""
    site = sites[0]
    _enable_assistant(site)
    for code in ("PAGES", "POSTS", "MEDIA", "DOCUMENTS", "EVENTS", "STAFF_DIRECTORY"):
        module = Module.objects.get(code=code)
        if not module.is_enabled:
            module.is_enabled = True
            module.save(update_fields=("is_enabled",))
        enable_module_for_site(site.pk, module.pk)
    category = KnowledgeCategory.objects.create(site=site, name="Admissions", slug="admissions")
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Campus visit",
        body="Campus visits start at the registrar office on weekdays.",
        status=KnowledgeArticle.Status.PUBLISHED,
    )
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Secret draft",
        body="Unpublished scholarship code ALPHA.",
        status=KnowledgeArticle.Status.DRAFT,
    )
    KnowledgeArticle.objects.create(
        site=site, category=category, title="Draft handbook",
        body="The private handbook code is VIOLET.",
        status=KnowledgeArticle.Status.DRAFT,
    )
    _publish(Page.objects.create(
        site=site,
        title="Eval campus homepage",
        slug="eval-campus-homepage",
        is_homepage=True,
        blocks=[{"type": "paragraph", "html": "<p>Campus impact figures. 280 graduates. 12 research outputs.</p>"}],
    ))
    publish_post(Post.objects.create(
        site=site,
        title="Eval seminar opens",
        slug="eval-seminar-opens",
        content="The eval seminar opens this week for students.",
        excerpt="Eval seminar news",
    ))
    Event.objects.create(
        site=site,
        title="Eval Open Day",
        slug="eval-open-day",
        summary="Eval Open Day welcomes applicants to campus.",
        status="PUBLISHED",
        timezone="Africa/Addis_Ababa",
        starts_at=datetime(2026, 12, 25, 9, 0, tzinfo=dt_timezone.utc),
        ends_at=datetime(2026, 12, 25, 16, 0, tzinfo=dt_timezone.utc),
    )
    author = get_user_model().objects.create_user(username="assistant-eval-document-author")
    document = Document.objects.create(
        site=site,
        title="Eval admissions handbook",
        slug="eval-admissions-handbook",
        description="How applicants read the eval admissions handbook.",
        file_reference=f"sites/{site.pk}/assets/eval-admissions-handbook",
        locale=(site.default_language or "en").strip().lower() or "en",
        visibility="PUBLIC",
        visible_to_public=True,
        created_by=author,
        updated_by=author,
    )
    from apps.cms.tests.support import transition_with_site_role

    transition_with_site_role(document, "submit", author)
    reviewer = get_user_model().objects.create_user(username="assistant-eval-document-reviewer")
    transition_with_site_role(document, "approve", reviewer)
    publisher = get_user_model().objects.create_user(username="assistant-eval-document-publisher")
    transition_with_site_role(document, "publish", publisher)
    StaffProfile.objects.create(
        home_site=site,
        steward_organization=site.organization_unit,
        slug="eval-faculty",
        full_name="Eval Faculty",
        display_name="Dr. Eval Faculty",
        category=StaffProfileCategory.FACULTY,
        professional_title="Lecturer in informatics",
        biography="Dr. Eval Faculty teaches informatics.",
        status=StaffProfileStatus.PUBLISHED,
        published_at=timezone.now(),
    )
    refresh_site_embeddings(site)
    report = evaluate_site(site, answers=True)
    scored = {row["id"]: row for row in report["cases"] if not row.get("skipped")}
    for case_id in ("public-knowledge", "staff-search", "news-search", "event-search", "document-search", "statistics-search", "follow-up"):
        assert scored[case_id]["recall"] == 1, scored[case_id]
    assert report["security_violations"] == 0
    assert report["average_latency_ms"] >= 0
    assert report["faithfulness"] == 1
