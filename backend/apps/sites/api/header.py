"""Header settings share Site RBAC and the existing published menu resolver."""
from ..configuration import THEME_CHOICES
from rest_framework import serializers

from ..header import header_has_unpublished_changes, header_values, published_header_values
from ..models import SiteHeader
from .footer import LintWarningSerializer
from .serializers import StrictFields


class HeaderSettingsSerializer(StrictFields, serializers.Serializer):
    variant = serializers.ChoiceField(choices=("standard", "centered", "compact"), required=False)
    brand_href = serializers.CharField(max_length=2048, required=False)
    search_enabled = serializers.BooleanField(required=False)
    sticky = serializers.BooleanField(required=False)
    brand_quote = serializers.CharField(max_length=280, allow_blank=True, required=False)
    cta_label = serializers.CharField(max_length=120, allow_blank=True, required=False)
    cta_url = serializers.CharField(max_length=2048, allow_blank=True, required=False)
    language_switcher = serializers.BooleanField(required=False)
    background_color = serializers.RegexField(
        regex=r"^$|^#[0-9A-Fa-f]{6}$", max_length=7, allow_blank=True, required=False,
    )
    accent_color = serializers.RegexField(
        regex=r"^$|^#[0-9A-Fa-f]{6}$", max_length=7, allow_blank=True, required=False,
    )
    accent_underline = serializers.ChoiceField(
        choices=("none", "thin", "medium", "thick", "bar"), required=False,
    )
    accent_underline_style = serializers.ChoiceField(
        choices=("solid", "double", "gradient"), required=False,
    )


class HeaderBrandingSerializer(serializers.Serializer):
    name = serializers.CharField()
    colors = serializers.DictField(child=serializers.CharField(), required=False)
    theme = serializers.ChoiceField(choices=THEME_CHOICES)
    logo_asset_id = serializers.UUIDField(allow_null=True)


class HeaderMenusSerializer(serializers.Serializer):
    header = serializers.ListField(child=serializers.DictField())
    utility = serializers.ListField(child=serializers.DictField())


class MenuSlotStateSerializer(serializers.Serializer):
    published = serializers.CharField(allow_null=True)
    draft = serializers.CharField(allow_null=True)
    is_published = serializers.BooleanField()
    has_changes = serializers.BooleanField()


class HeaderMenuStateSerializer(serializers.Serializer):
    header = MenuSlotStateSerializer()
    utility = MenuSlotStateSerializer()


class HeaderEnvelopeSerializer(serializers.Serializer):
    site = serializers.IntegerField()
    version = serializers.IntegerField()
    settings = HeaderSettingsSerializer()
    published_settings = HeaderSettingsSerializer()
    has_unpublished_changes = serializers.BooleanField()
    published_at = serializers.DateTimeField(allow_null=True)
    previous_available = serializers.BooleanField()
    menus = HeaderMenusSerializer()
    menu_state = HeaderMenuStateSerializer()
    site_origin = serializers.CharField(allow_null=True)
    modules = serializers.ListField(child=serializers.CharField())
    branding = HeaderBrandingSerializer()
    lint_warnings = LintWarningSerializer(many=True, required=False)

def _menu_state(site_id):
    """Read-only view of the existing menu assignment drafts; never a writer."""
    from apps.cms.menu_assignment_models import MenuLocationAssignment
    rows = {
        row.location: row
        for row in MenuLocationAssignment.objects.filter(
            site_id=site_id, location__in=("header", "secondary"),
        ).select_related("draft_menu", "published_menu")
    }

    def slot(location):
        row = rows.get(location)
        draft = row.draft_menu.name if row and row.draft_menu else None
        published = row.published_menu.name if row and row.published_menu else None
        draft_menus = list(row.draft_menus or []) if row else []
        published_menus = list(row.published_menus or []) if row and row.is_published else []
        if draft_menus or published_menus:
            from apps.cms.menu_models import Menu
            names = {
                str(menu.pk): menu.name
                for menu in Menu.objects.filter(
                    site_id=site_id,
                    pk__in=[*draft_menus, *published_menus],
                    is_global=False,
                )
            }
            if draft_menus:
                draft = ", ".join(names.get(menu_id, "Unavailable menu") for menu_id in draft_menus)
            if published_menus:
                published = ", ".join(names.get(menu_id, "Unavailable menu") for menu_id in published_menus)
        return {
            "published": published,
            "draft": draft,
            "is_published": bool(row and row.is_published),
            "has_changes": bool(row and (not row.is_published or row.draft_menus != row.published_menus or draft != published)),
        }

    return {"header": slot("header"), "utility": slot("secondary")}


def public_header(site):
    # No row is created by a read; only the published snapshot is public.
    row = SiteHeader.objects.filter(site_id=site.pk).first()
    return published_header_values(row)


def header_envelope(site, row, *, lint_warnings=()):
    from apps.cms.menu_destinations import menu_origin
    from apps.cms.selectors.menu_delivery import compose_location
    from apps.cms.api.widget_runtime import logo_asset
    from apps.sites.selectors.modules import module_is_available

    asset = logo_asset(site)
    branding = {
        "name": site.configuration["identity"]["display_name"] or site.name,
        "theme": site.configuration["presentation"]["theme"],
        **({"colors": site.configuration["presentation"]["colors"]} if "colors" in site.configuration["presentation"] else {}),
        "logo_asset_id": str(asset.pk) if asset else None,
    }
    from ..selectors.modules import available_module_codes
    menus_enabled = module_is_available(site.pk, "MENUS")
    return {
        "branding": branding,
        "site": site.pk,
        "version": row.version if row else 0,
        "settings": header_values(row),
        "published_settings": published_header_values(row),
        "has_unpublished_changes": header_has_unpublished_changes(row),
        "published_at": row.published_at if row else None,
        "previous_available": bool(row and isinstance(row.previous_published_settings, dict)),
        # Published menus only: previewing a draft menu is the Menus screen's job.
        "menus": {
            "header": compose_location(site.pk, "header") if menus_enabled else [],
            "utility": compose_location(site.pk, "secondary") if menus_enabled else [],
        },
        "menu_state": _menu_state(site.pk),
        "site_origin": menu_origin(site.pk),
        "modules": sorted(available_module_codes(site.pk)),
        "lint_warnings": list(lint_warnings),
    }
