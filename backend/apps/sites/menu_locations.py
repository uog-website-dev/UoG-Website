"""Template-declared navigation capabilities, separate from copied Site defaults."""
from django.core.exceptions import ValidationError

MENU_SLOTS = {'header':'Primary Header','secondary':'Utility Header','footer':'Footer','sidebar':'Page Sidebar'}

# Module portals render their own header and footer in place of the Site's
# template navigation. Each portal gets one location, offered only while its
# module is enabled on the Site. Templates do not declare these slots.
PORTAL_MENU_SLOTS = {'whoswho':"Who's Who Portal"}
PORTAL_MODULES = {'whoswho':'WHO_IS_WHO'}
ALL_MENU_SLOTS = {**MENU_SLOTS, **PORTAL_MENU_SLOTS}

def default_menu_locations():
    return list(MENU_SLOTS)

def validate_menu_locations(value):
    if not isinstance(value,list) or len(value)>len(MENU_SLOTS) or any(not isinstance(v,str) or v not in MENU_SLOTS for v in value) or len(set(value))!=len(value):
        raise ValidationError('Choose unique supported menu location identifiers.')

def portal_locations_for_site(site):
    from apps.sites.selectors.modules import module_is_available
    return [location for location, module in PORTAL_MODULES.items() if module_is_available(site.pk, module)]

def locations_for_site(site):
    template = list(site.template.menu_locations) if site.template_id else default_menu_locations()
    return template + portal_locations_for_site(site)
