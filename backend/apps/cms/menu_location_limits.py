"""Shared limits for multi-menu location assignments (header columns / footer columns)."""

# Practical upper bound for layout and JSON guards. Sites may create any number of
# Menu records; only this many may be assigned to one location at once.
MAX_LOCATION_MENUS = 12
MULTI_MENU_LOCATIONS = frozenset({"header", "footer"})
