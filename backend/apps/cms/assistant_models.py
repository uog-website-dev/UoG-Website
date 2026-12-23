"""Site assistant knowledge and platform model-provider settings."""
import uuid

from django.conf import settings
from django.db import models


class AssistantProviderSettings(models.Model):
    """Singleton provider configuration. The API key is never returned to clients."""

    class Provider(models.TextChoices):
        GROQ = "groq", "Groq"
        OPENAI_COMPATIBLE = "openai_compatible", "OpenAI compatible"

    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    enabled = models.BooleanField(default=True)
    provider = models.CharField(max_length=32, choices=Provider.choices, default=Provider.GROQ)
    model = models.CharField(max_length=120, default="openai/gpt-oss-120b")
    base_url = models.CharField(max_length=300, default="https://api.groq.com/openai/v1")
    api_key = models.TextField(blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Assistant provider settings"

    def save(self, *args, **kwargs):
        self.id = 1
        super().save(*args, **kwargs)


class AssistantAgent(models.Model):
    """One named provider and model. Several agents can be saved; one is active."""

    class Provider(models.TextChoices):
        GROQ = "groq", "Groq"
        OPENAI = "openai", "ChatGPT"
        DEEPSEEK = "deepseek", "DeepSeek"
        GEMINI = "gemini", "Gemini"
        OPENAI_COMPATIBLE = "openai_compatible", "OpenAI compatible"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80)
    provider = models.CharField(max_length=32, choices=Provider.choices, default=Provider.GROQ)
    model = models.CharField(max_length=120)
    base_url = models.CharField(max_length=300)
    api_key = models.TextField(blank=True, default="")
    enabled = models.BooleanField(default=True)
    is_active = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("name",)
        constraints = [
            models.UniqueConstraint(
                fields=["is_active"],
                condition=models.Q(is_active=True),
                name="assistant_agent_one_active",
            ),
        ]

    def __str__(self):
        return self.name


class SiteAssistantAppearance(models.Model):
    """Public chatbot name, color, and panel width for one Site."""

    site = models.OneToOneField("sites.Site", on_delete=models.CASCADE, related_name="assistant_appearance")
    display_name = models.CharField(max_length=80, blank=True, default="")
    color = models.CharField(max_length=7, blank=True, default="")
    panel_width = models.PositiveSmallIntegerField(default=360)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Assistant appearance for site {self.site_id}"


class AssistantFeedback(models.Model):
    """Visitor like or dislike for one assistant reply."""

    class Rating(models.TextChoices):
        LIKE = "like", "Like"
        DISLIKE = "dislike", "Dislike"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="assistant_feedback")
    conversation_id = models.CharField(max_length=64)
    message_id = models.CharField(max_length=64)
    rating = models.CharField(max_length=8, choices=Rating.choices)
    question = models.CharField(max_length=500, blank=True, default="")
    answer = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["site", "conversation_id", "message_id"],
                name="assistant_feedback_site_message_uniq",
            ),
        ]
        indexes = [models.Index(fields=["site", "rating"], name="assistant_feedback_site_rating")]


class KnowledgeCategory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="knowledge_categories")
    name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=140)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "name")
        constraints = [
            models.UniqueConstraint(fields=["site", "slug"], name="knowledge_category_site_slug_uniq"),
        ]

    def __str__(self):
        return self.name


class KnowledgeArticle(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="knowledge_articles")
    category = models.ForeignKey(KnowledgeCategory, on_delete=models.PROTECT, related_name="articles")
    title = models.CharField(max_length=200)
    body = models.TextField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("title",)
        indexes = [models.Index(fields=["site", "status"], name="knowledge_article_site_status")]

    def __str__(self):
        return self.title


class AssistantEmbedding(models.Model):
    """One Site-scoped content vector used by hybrid assistant retrieval."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="assistant_embeddings")
    kind = models.CharField(max_length=20)
    object_key = models.CharField(max_length=64)
    title = models.CharField(max_length=255)
    body = models.TextField()
    public_href = models.CharField(max_length=500, blank=True, default="")
    published = models.BooleanField(default=True)
    permission_code = models.CharField(max_length=64, blank=True, default="")
    requires_cms_grant = models.BooleanField(default=False)
    content_hash = models.CharField(max_length=64)
    embedding = models.JSONField(default=list)
    dimensions = models.PositiveSmallIntegerField(default=384)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["site", "kind", "object_key"],
                name="assistant_embedding_site_object_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=["site", "published", "kind"], name="assistant_embed_site_pub_kind"),
        ]


class AssistantConversation(models.Model):
    """A signed-in user's saved assistant conversation on one Site."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="assistant_conversations")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="assistant_conversations")
    title = models.CharField(max_length=120, default="New conversation")
    summary = models.TextField(blank=True, default="")
    channel = models.CharField(max_length=16, default="public")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at",)
        indexes = [models.Index(fields=["site", "user", "-updated_at"], name="assistant_conv_site_user")]


class AssistantConversationMessage(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    conversation = models.ForeignKey(AssistantConversation, on_delete=models.CASCADE, related_name="messages")
    role = models.CharField(max_length=16)
    content = models.TextField()
    sources = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at",)


class AssistantTurn(models.Model):
    """One assistant request, including throttles, for Site analytics."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="assistant_turns")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="assistant_turns",
    )
    request_id = models.CharField(max_length=36, blank=True, default="")
    channel = models.CharField(max_length=16, default="public")
    provider = models.CharField(max_length=32, blank=True, default="")
    model = models.CharField(max_length=120, blank=True, default="")
    outcome = models.CharField(max_length=24)
    duration_ms = models.PositiveIntegerField(default=0)
    prompt_tokens = models.PositiveIntegerField(default=0)
    completion_tokens = models.PositiveIntegerField(default=0)
    source_count = models.PositiveSmallIntegerField(default=0)
    used_model = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["site", "-created_at"], name="assistant_turn_site_created"),
            models.Index(fields=["site", "outcome"], name="assistant_turn_site_outcome"),
        ]
