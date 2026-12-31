"""Public and administration endpoints for the site assistant."""
import time

from django.core.cache import cache
from django.http import StreamingHttpResponse
from django.utils.text import slugify
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import serializers
from rest_framework.exceptions import NotFound, Throttled
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.renderers import BaseRenderer, JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site
from apps.authorization.permissions import HasApplicationPermission
from apps.authorization.services import effective_permissions
from apps.cms.assistant_domain import (
    activate_agent,
    answer_question,
    appearance_payload,
    create_agent,
    delete_agent,
    feedback_summary,
    public_provider_settings,
    save_appearance,
    save_feedback,
    save_provider_settings,
    stream_answer,
    update_agent,
)
from apps.cms.assistant_models import KnowledgeArticle, KnowledgeCategory
from apps.core.client_ip import client_address
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available

ASSISTANT_MODULE = "ASSISTANT"


class EventStreamRenderer(BaseRenderer):
    media_type = "text/event-stream"
    format = "event-stream"
    charset = "utf-8"

    def render(self, data, accepted_media_type=None, renderer_context=None):
        return data


class ChatRequest(serializers.Serializer):
    message = serializers.CharField(min_length=2, max_length=2000)
    history = serializers.ListField(child=serializers.DictField(), required=False, max_length=16)
    stream = serializers.BooleanField(required=False, default=False)
    conversation_id = serializers.CharField(required=False, allow_blank=True, max_length=64)


def _resolved_site(request):
    site = getattr(request, "site", None)
    if site is None:
        raise NotFound()
    return site


def _require_assistant(site_id):
    if not module_is_available(site_id, ASSISTANT_MODULE):
        raise NotFound()


def _optional_user(request):
    if not request.headers.get("Authorization"):
        return None
    try:
        authenticated = KeycloakBearerAuthentication().authenticate(request)
    except Exception:
        return None
    return authenticated[0] if authenticated else None


def _client_address(request) -> str:
    """Real visitor IP; X-Real-IP is trusted only from settings.TRUSTED_PROXY_HOSTS."""
    return client_address(request)


def _bump(key, ceiling) -> bool:
    # Redis INCR preserves the original expiry, including on rejected requests.
    if cache.add(key, 1, 60):
        return True
    try:
        count = cache.incr(key)
    except ValueError:  # expired between ADD and INCR
        return False
    return count <= ceiling


def _throttle(request, bucket="assistant-chat", limit=30, *, site=None, user=None):
    site_part = site.pk if site is not None else "none"
    keys = [(f"{bucket}:client:{site_part}:{_client_address(request)}", limit)]
    if getattr(user, "is_authenticated", False):
        keys.append((f"{bucket}:user:{user.pk}", limit))
    if site is not None:
        keys.append((f"{bucket}:site:{site.pk}", limit * 10))
    return all(_bump(key, ceiling) for key, ceiling in keys)


def _chat_context(request, site, user):
    permissions = []
    modules = list(getattr(request, "enabled_module_codes", []) or [])
    if user is not None and getattr(user, "is_authenticated", False):
        organization_id = effective_scope_for_site(site.pk)
        permissions = effective_permissions(user, organization_id=organization_id, site_id=site.pk)
        if not modules:
            from apps.sites.selectors.modules import enabled_modules_for_site
            modules = list(enabled_modules_for_site(site.pk).values_list("code", flat=True))
    return permissions, modules


def _wants_stream(request, payload) -> bool:
    accept = request.headers.get("Accept", "")
    return bool(payload.validated_data.get("stream")) or "text/event-stream" in accept


def _chat(request, site, user, *, admin_links=False):
    if not _throttle(request, site=site, user=user):
        from apps.cms.assistant_analytics import record_turn

        record_turn(
            site=site,
            user=user,
            request_id=getattr(request, "request_id", "") or "",
            channel="admin" if admin_links else "public",
            provider={},
            outcome="throttled",
            duration_ms=0,
            source_count=0,
            used_model=False,
        )
        raise Throttled(detail="Please wait a moment before asking again.")
    payload = ChatRequest(data=request.data)
    payload.is_valid(raise_exception=True)
    permissions, modules = _chat_context(request, site, user)
    kwargs = {
        "site": site,
        "message": payload.validated_data["message"],
        "history": payload.validated_data.get("history") or [],
        "user": user,
        "permissions": permissions,
        "modules": modules,
        "admin_links": admin_links,
        "request_id": getattr(request, "request_id", "") or "",
        "conversation_id": payload.validated_data.get("conversation_id") or "",
    }
    if _wants_stream(request, payload):
        response = StreamingHttpResponse(stream_answer(**kwargs), content_type="text/event-stream")
        response["Cache-Control"] = "private, no-store"
        response["X-Accel-Buffering"] = "no"
        return response
    return Response(answer_question(**kwargs))


class PublicAssistantChat(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    renderer_classes = [JSONRenderer, EventStreamRenderer]

    @extend_schema(tags=["Assistant"], request=ChatRequest, responses=OpenApiTypes.OBJECT, description="Answers from this Site's published content. Set stream to receive text/event-stream.")
    def post(self, request):
        site = _resolved_site(request)
        _require_assistant(site.pk)
        return _chat(request, site, _optional_user(request))


class PublicAssistantAppearance(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        site = _resolved_site(request)
        _require_assistant(site.pk)
        response = Response(appearance_payload(site))
        response["Cache-Control"] = "private, no-store"
        return response


class PublicAssistantFeedback(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(tags=["Assistant"], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        site = _resolved_site(request)
        _require_assistant(site.pk)
        if not _throttle(request, "assistant-feedback", 40, site=site):
            raise Throttled(detail="Please wait a moment before rating again.")
        try:
            return Response(save_feedback(site, request.data if isinstance(request.data, dict) else {}))
        except ValueError as exc:
            raise serializers.ValidationError({"rating": [str(exc)]}) from exc


class SiteAssistantAppearanceView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    required_permission = "sites.update"

    def initial(self, request, *args, **kwargs):
        if request.method == "PATCH":
            self.permission_classes = [IsAuthenticated, HasApplicationPermission]
            self.required_permission = "sites.update"
        else:
            self.permission_classes = [IsAuthenticated]
        super().initial(request, *args, **kwargs)

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT)
    def get(self, request, site_pk):
        site = _site_or_404(site_pk)
        return Response({**appearance_payload(site), "feedback": feedback_summary(site)})

    @extend_schema(tags=["Assistant"], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def patch(self, request, site_pk):
        site = _site_or_404(site_pk)
        try:
            saved = save_appearance(site, request.data if isinstance(request.data, dict) else {})
        except ValueError as exc:
            raise serializers.ValidationError({"appearance": [str(exc)]}) from exc
        return Response({**saved, "feedback": feedback_summary(site)})


class SiteAssistantChat(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    renderer_classes = [JSONRenderer, EventStreamRenderer]

    @extend_schema(tags=["Assistant"], request=ChatRequest, responses=OpenApiTypes.OBJECT)
    def post(self, request, site_pk):
        site = Site.objects.filter(pk=site_pk).first()
        if site is None:
            raise NotFound()
        _require_assistant(site.pk)
        return _chat(request, site, request.user, admin_links=True)


class SiteAssistantFeedback(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Assistant"], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request, site_pk):
        site = _site_or_404(site_pk)
        if not _throttle(request, "assistant-feedback", 40, site=site, user=request.user):
            raise Throttled(detail="Please wait a moment before rating again.")
        try:
            return Response(save_feedback(site, request.data if isinstance(request.data, dict) else {}))
        except ValueError as exc:
            raise serializers.ValidationError({"rating": [str(exc)]}) from exc


class AssistantProviderSettingsView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "platform.sites.manage_registry"

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(public_provider_settings())

    @extend_schema(tags=["Assistant"], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def patch(self, request):
        try:
            return Response(save_provider_settings(request.data if isinstance(request.data, dict) else {}))
        except ValueError as exc:
            raise serializers.ValidationError({"provider": [str(exc)]}) from exc


class AssistantAgentListView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "platform.sites.manage_registry"

    @extend_schema(tags=["Assistant"], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        try:
            return Response(create_agent(request.data if isinstance(request.data, dict) else {}), status=201)
        except ValueError as exc:
            raise serializers.ValidationError({"agent": [str(exc)]}) from exc


class AssistantAgentDetailView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "platform.sites.manage_registry"

    @extend_schema(tags=["Assistant"], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def patch(self, request, agent_id):
        try:
            return Response(update_agent(agent_id, request.data if isinstance(request.data, dict) else {}))
        except ValueError as exc:
            status = 404 if "not found" in str(exc) else 400
            if status == 404:
                raise NotFound() from exc
            raise serializers.ValidationError({"agent": [str(exc)]}) from exc

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT)
    def delete(self, request, agent_id):
        try:
            return Response(delete_agent(agent_id))
        except ValueError as exc:
            if "not found" in str(exc):
                raise NotFound() from exc
            raise serializers.ValidationError({"agent": [str(exc)]}) from exc


class AssistantAgentActivateView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "platform.sites.manage_registry"

    @extend_schema(tags=["Assistant"], request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, agent_id):
        try:
            return Response(activate_agent(agent_id))
        except ValueError as exc:
            raise NotFound() from exc


def _site_or_404(site_pk):
    site = Site.objects.filter(pk=site_pk).first()
    if site is None:
        raise NotFound()
    _require_assistant(site.pk)
    return site


class KnowledgeCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = KnowledgeCategory
        fields = ("id", "name", "slug", "sort_order")
        read_only_fields = ("id", "slug")


class KnowledgeArticleSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)

    class Meta:
        model = KnowledgeArticle
        fields = ("id", "category", "category_name", "title", "body", "status", "updated_at")
        read_only_fields = ("id", "updated_at", "category_name")


class SiteKnowledgeCategories(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "sites.view"

    def initial(self, request, *args, **kwargs):
        self.required_permission = "sites.update" if request.method == "POST" else "sites.view"
        super().initial(request, *args, **kwargs)

    @extend_schema(tags=["Assistant"], responses=KnowledgeCategorySerializer(many=True))
    def get(self, request, site_pk):
        site = _site_or_404(site_pk)
        rows = KnowledgeCategory.objects.filter(site=site)
        return Response(KnowledgeCategorySerializer(rows, many=True).data)

    @extend_schema(tags=["Assistant"], request=KnowledgeCategorySerializer, responses=KnowledgeCategorySerializer)
    def post(self, request, site_pk):
        site = _site_or_404(site_pk)
        name = str(request.data.get("name") or "").strip()
        if not name:
            raise serializers.ValidationError({"name": ["Enter a category name."]})
        slug = slugify(name)[:140] or "category"
        if KnowledgeCategory.objects.filter(site=site, slug=slug).exists():
            raise serializers.ValidationError({"name": ["That category already exists."]})
        row = KnowledgeCategory.objects.create(site=site, name=name[:120], slug=slug)
        record_event(action="ASSISTANT_CATEGORY_CREATED", entity_type="cms.assistant_category", entity_id=str(row.id), after={"site_id": site.pk, "name": row.name}, changed_fields=["name"])
        return Response(KnowledgeCategorySerializer(row).data, status=201)


class SiteKnowledgeArticles(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "sites.view"

    def initial(self, request, *args, **kwargs):
        self.required_permission = "sites.update" if request.method == "POST" else "sites.view"
        super().initial(request, *args, **kwargs)

    @extend_schema(tags=["Assistant"], responses=KnowledgeArticleSerializer(many=True))
    def get(self, request, site_pk):
        site = _site_or_404(site_pk)
        rows = KnowledgeArticle.objects.filter(site=site).select_related("category")
        return Response(KnowledgeArticleSerializer(rows, many=True).data)

    @extend_schema(tags=["Assistant"], request=KnowledgeArticleSerializer, responses=KnowledgeArticleSerializer)
    def post(self, request, site_pk):
        site = _site_or_404(site_pk)
        serializer = KnowledgeArticleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category = serializer.validated_data["category"]
        if category.site_id != site.pk:
            raise serializers.ValidationError({"category": ["Choose a category on this Site."]})
        article = serializer.save(site=site)
        record_event(action="ASSISTANT_ARTICLE_CREATED", entity_type="cms.assistant_article", entity_id=str(article.id), after={"site_id": site.pk, "title": article.title, "status": article.status}, changed_fields=["title", "status"])
        return Response(KnowledgeArticleSerializer(article).data, status=201)


class SiteKnowledgeArticleDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "sites.update"

    @extend_schema(tags=["Assistant"], request=KnowledgeArticleSerializer, responses=KnowledgeArticleSerializer)
    def patch(self, request, site_pk, article_id):
        site = _site_or_404(site_pk)
        article = KnowledgeArticle.objects.filter(site=site, pk=article_id).select_related("category").first()
        if article is None:
            raise NotFound()
        serializer = KnowledgeArticleSerializer(article, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        category = serializer.validated_data.get("category", article.category)
        if category.site_id != site.pk:
            raise serializers.ValidationError({"category": ["Choose a category on this Site."]})
        serializer.save()
        record_event(action="ASSISTANT_ARTICLE_UPDATED", entity_type="cms.assistant_article", entity_id=str(article.id), after={"site_id": site.pk, "title": article.title, "status": article.status}, changed_fields=["title", "status"])
        return Response(serializer.data)

    @extend_schema(tags=["Assistant"], responses=None)
    def delete(self, request, site_pk, article_id):
        site = _site_or_404(site_pk)
        article = KnowledgeArticle.objects.filter(site=site, pk=article_id).first()
        if article is None:
            raise NotFound()
        record_event(action="ASSISTANT_ARTICLE_DELETED", entity_type="cms.assistant_article", entity_id=str(article.id), before={"site_id": site.pk, "title": article.title, "status": article.status}, changed_fields=["title"])
        article.delete()
        return Response(status=204)


class AssistantConversationList(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT, parameters=[OpenApiParameter("q", str, required=False, description="Filter by title.")])
    def get(self, request, site_pk=None):
        site = _conversation_site(request, site_pk)
        from apps.cms.assistant_conversations import list_conversations

        return Response(list_conversations(site, request.user, request.query_params.get("q", ""), channel="admin" if site_pk else "public"))

    @extend_schema(tags=["Assistant"], responses=None)
    def delete(self, request, site_pk=None):
        site = _conversation_site(request, site_pk)
        from apps.cms.assistant_conversations import delete_conversations

        delete_conversations(site, request.user, channel="admin" if site_pk else "public")
        return Response(status=204)

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
    def post(self, request, site_pk=None):
        site = _conversation_site(request, site_pk)
        from apps.cms.assistant_conversations import create_conversation

        row = create_conversation(
            site,
            request.user,
            title=str(request.data.get("title") or ""),
            channel="admin" if site_pk else "public",
        )
        return Response({"id": str(row.pk), "title": row.title, "updated_at": row.updated_at.isoformat(), "message_count": 0}, status=201)


class AssistantConversationDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT)
    def get(self, request, conversation_id, site_pk=None):
        site = _conversation_site(request, site_pk)
        from apps.cms.assistant_conversations import get_conversation

        permissions, _modules = _chat_context(request, site, request.user)
        payload = get_conversation(site, request.user, conversation_id, permissions=permissions, channel="admin" if site_pk else "public")
        if payload is None:
            raise NotFound()
        return Response(payload)

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT, request=OpenApiTypes.OBJECT)
    def patch(self, request, conversation_id, site_pk=None):
        site = _conversation_site(request, site_pk)
        from apps.cms.assistant_conversations import rename_conversation

        try:
            payload = rename_conversation(site, request.user, conversation_id, str(request.data.get("title") or ""), channel="admin" if site_pk else "public")
        except ValueError as exc:
            raise serializers.ValidationError({"title": [str(exc)]}) from exc
        if payload is None:
            raise NotFound()
        return Response(payload)

    @extend_schema(tags=["Assistant"], responses=None)
    def delete(self, request, conversation_id, site_pk=None):
        site = _conversation_site(request, site_pk)
        from apps.cms.assistant_conversations import delete_conversation

        if not delete_conversation(site, request.user, conversation_id, channel="admin" if site_pk else "public"):
            raise NotFound()
        return Response(status=204)


class SiteAssistantAnalytics(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, HasApplicationPermission]
    required_permission = "sites.view"

    @extend_schema(tags=["Assistant"], responses=OpenApiTypes.OBJECT)
    def get(self, request, site_pk):
        site = _site_or_404(site_pk)
        from apps.cms.assistant_analytics import analytics_payload

        return Response(analytics_payload(site))


def _conversation_site(request, site_pk):
    if site_pk is None:
        site = _resolved_site(request)
        _require_assistant(site.pk)
        return site
    return _site_or_404(site_pk)


def _conversation_ids(prefix):
    return {
        "list": extend_schema_view(
            get=extend_schema(operation_id=f"{prefix}_assistant_conversations_list"),
            post=extend_schema(operation_id=f"{prefix}_assistant_conversations_create"),
            delete=extend_schema(operation_id=f"{prefix}_assistant_conversations_clear"),
        ),
        "detail": extend_schema_view(
            get=extend_schema(operation_id=f"{prefix}_assistant_conversation_retrieve"),
            patch=extend_schema(operation_id=f"{prefix}_assistant_conversation_rename"),
            delete=extend_schema(operation_id=f"{prefix}_assistant_conversation_destroy"),
        ),
    }


_PUBLIC, _SITE = _conversation_ids("public"), _conversation_ids("site")


@_PUBLIC["list"]
class PublicAssistantConversationList(AssistantConversationList):
    """Signed-in visitor conversations on the Site resolved from the Host."""


@_PUBLIC["detail"]
class PublicAssistantConversationDetail(AssistantConversationDetail):
    """One signed-in visitor conversation on the Site resolved from the Host."""


@_SITE["list"]
class SiteAssistantConversationList(AssistantConversationList):
    """Administrator conversations for one Site."""


@_SITE["detail"]
class SiteAssistantConversationDetail(AssistantConversationDetail):
    """One administrator conversation for one Site."""
