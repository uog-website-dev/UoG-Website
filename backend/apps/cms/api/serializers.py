"""The shared content serialization contract.

Every future content endpoint (Pages, Posts, …) serializes the fields defined
here so the platform publishes one consistent content shape: identity and
scope are server-managed, `locale` and `metadata` are the caller's editables.

These serializers are reused by the workflow API and history responses. CMS
does not expose unrestricted content CRUD or public serving.
"""
from django.core.exceptions import ValidationError as DjangoValidationError

from drf_spectacular.utils import extend_schema_field, extend_schema_serializer
from ..page_layouts import PAGE_LAYOUTS, LEGACY_LAYOUTS
from rest_framework import serializers

from apps.sites.api.serializers import StrictFields

from ..blocks import validate_blocks
from ..models import Page, SiteContent
from ..workflow_actions import available_workflow_actions


class BlocksValidationMixin:
    """Validate blocks before serializer.save(), using the owning Site scope."""

    def validate_metadata(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Metadata must be a JSON object.")
        if "visual_layout" not in value:
            return value
        from ..layout_contract import validate_layout, validate_layout_media
        site_id = getattr(self.instance, "site_id", None) or getattr(self.context.get("site"), "pk", None) or self.context.get("site_id")
        try:
            layout = validate_layout(value["visual_layout"])
            validate_layout_media(layout, site_id=site_id)
            return {**value, "visual_layout": layout}
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error

    def validate_blocks(self, value):
        site_id = getattr(self.instance, "site_id", None)
        if site_id is None:
            site = self.context.get("site")
            site_id = getattr(site, "pk", None)
            if site_id is None:
                site_id = self.context.get("site_id")
        try:
            return validate_blocks(value, site_id=site_id)
        except DjangoValidationError as error:
            detail = (
                error.message_dict if hasattr(error, "message_dict")
                else error.messages
            )
            raise serializers.ValidationError(detail) from error


class SiteContentSerializer(
    BlocksValidationMixin, StrictFields, serializers.ModelSerializer,
):
    """Read-only identity/scope fields; writable content editables."""

    immutable_on_update = ("id", "site", "created_by", "created_at")

    class Meta:
        model = SiteContent
        fields = (
            "id", "site", "status", "locale", "published_at", "blocks",
            "blocks_version", "revision_number", "created_by", "updated_by", "submitted_by",
            "reviewed_by", "review_comment", "metadata",
            "created_at", "updated_at",
        )
        read_only_fields = (
            "id", "site", "status", "published_at",
            "blocks_version", "created_by", "updated_by", "created_at",
            "revision_number", "submitted_by", "reviewed_by", "review_comment", "updated_at",
        )


@extend_schema_serializer(component_name="SitePage")
class PageSerializer(
    BlocksValidationMixin, StrictFields, serializers.ModelSerializer,
):
    """The Page contract future content endpoints reuse.

    Identity, Site, computed route, homepage flag and lifecycle are
    server-managed; the caller may edit content, routing inputs and
    presentation hints. Moving a subtree goes through the change_route
    service (which records URL history); a page's language is fixed at creation.
    """

    parent = serializers.PrimaryKeyRelatedField(
        queryset=Page.objects.all(), required=False, allow_null=True,
        help_text=(
            "Parent Page on the same Site and locale. Reparenting preserves "
            "route history and cannot create a cycle."
        ),
    )
    available_actions = serializers.SerializerMethodField()
    layout = serializers.ChoiceField(
        choices=[*PAGE_LAYOUTS, *sorted(LEGACY_LAYOUTS)],
        required=False, allow_blank=True,
        help_text=(
            "Page shell: FULL_WIDTH, LEFT_SIDEBAR or RIGHT_SIDEBAR. "
            "Empty, STANDARD and LANDING are legacy full-width aliases. "
            "Builder content is independent."
        ),
    )
    is_homepage = serializers.SerializerMethodField()
    can_set_homepage = serializers.SerializerMethodField()
    draft_of = serializers.PrimaryKeyRelatedField(read_only=True)
    created_by_name = serializers.SerializerMethodField(help_text="Username of the creating account, for display. Null when unknown.")

    immutable_on_update = ("id", "site", "locale", "created_by", "created_at")

    class Meta:
        model = Page
        fields = (
            "id", "site", "parent", "locale", "title", "slug", "path",
            "layout", "sidebar", "sidebar_snapshot", "seo", "visibility", "position", "is_homepage",
            "status", "published_at", "blocks", "blocks_version",
            "revision_number", "draft_of",
            "created_by", "created_by_name", "updated_by", "submitted_by", "reviewed_by",
            "review_comment", "metadata", "created_at", "updated_at",
            "available_actions",
            "can_set_homepage",
        )
        read_only_fields = (
            "id", "site", "path", "sidebar_snapshot", "is_homepage", "status", "published_at",
            "blocks_version", "created_by", "updated_by", "submitted_by",
            "revision_number", "draft_of", "reviewed_by", "review_comment",
            "created_at", "updated_at",
        )

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_created_by_name(self, page):
        return page.created_by.get_username() if page.created_by_id else None

    def get_fields(self):
        fields = super().get_fields()
        from ..sidebar_models import Sidebar
        site_id = getattr(self.instance, "site_id", None) or getattr(self.context.get("site"), "pk", None)
        fields["sidebar"].queryset = Sidebar.objects.filter(site_id=site_id, status="ACTIVE") if site_id else Sidebar.objects.none()
        return fields

    def validate(self, attrs):
        attrs = super().validate(attrs)
        assigned = attrs.get("sidebar", getattr(self.instance, "sidebar", None))
        layout = attrs.get("layout", getattr(self.instance, "layout", ""))
        if assigned is not None and layout not in ("LEFT_SIDEBAR", "RIGHT_SIDEBAR"):
            raise serializers.ValidationError({"sidebar": "Choose Left Sidebar or Right Sidebar before assigning a sidebar."})
        if "sidebar" in attrs:
            from ..services.sidebars import freeze
            sidebar = attrs["sidebar"]
            site_id = getattr(self.instance, "site_id", None) or getattr(self.context.get("site"), "pk", None)
            try:
                attrs["sidebar_snapshot"] = freeze(sidebar, site_id=site_id, strict=True) if sidebar else {}
            except DjangoValidationError as error:
                raise serializers.ValidationError(error.message_dict) from error
        return attrs

    def validate_parent(self, value):
        site_id = getattr(self.instance, "site_id", None)
        if site_id is None:
            site_id = getattr(self.context.get("site"), "pk", None)
        if value is not None and value.site_id != site_id:
            raise serializers.ValidationError("Parent Page must belong to this Site.")
        if self.instance is not None and value is not None and value.pk == self.instance.pk:
            raise serializers.ValidationError("A Page cannot be its own parent.")
        return value

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_available_actions(self, page):
        """Return workflow actions the current authenticated user may attempt."""
        return available_workflow_actions(page, self.context.get("request"), context=self.context)

    @extend_schema_field(serializers.BooleanField())
    def get_is_homepage(self, page):
        return page.site.homepage_id == page.pk if page.site.homepage_id else page.is_homepage

    @extend_schema_field(serializers.BooleanField())
    def get_can_set_homepage(self, page):
        from ..services.homepage import can_assign_homepage
        from ..models import ContentStatus, Visibility
        request = self.context.get("request")
        eligible = bool(request and page.status == ContentStatus.PUBLISHED
                        and page.visibility in (Visibility.PUBLIC, Visibility.UNLISTED) and not page.draft_of_id)
        if not eligible:
            return False
        snapshots = self.context.setdefault("homepage_permission_snapshots", {})
        key = (request.user.pk, page.site_id)
        if key not in snapshots:
            snapshots[key] = can_assign_homepage(request.user, page.site)
        return snapshots[key]
