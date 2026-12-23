import json
from apps.cms.models import Page
from apps.cms.api.pages import PageSerializer
from rest_framework.test import APIRequestFactory
from django.contrib.auth import get_user_model

page = Page.objects.get(pk="30552ce7-844d-43d8-80d0-a08458bec2d2")
user = get_user_model().objects.filter(is_superuser=True, is_active=True).first()
factory = APIRequestFactory()
request = factory.get("/")
request.user = user
data = PageSerializer(page, context={"request": request}).data
meta = data.get("metadata") or {}
print("keys", sorted(data.keys()))
print("metadata keys", sorted(meta.keys()) if isinstance(meta, dict) else type(meta))
vl = meta.get("visual_layout") if isinstance(meta, dict) else None
print("has visual_layout", vl is not None)
if vl:
    print("rows", len(vl.get("rows", [])))
    print("schema", vl.get("schema_version"))
# Write API-shaped payload for FE validation
from pathlib import Path
Path("/tmp/aau_api_layout.json").write_text(json.dumps(vl), encoding="utf-8")
print("wrote api layout")

# Also check JSON roundtrip fidelity
raw = page.metadata["visual_layout"]
print("equal after serializer?", json.dumps(raw, sort_keys=True) == json.dumps(vl, sort_keys=True))
if json.dumps(raw, sort_keys=True) != json.dumps(vl, sort_keys=True):
    # find differences in types
    print("raw type sample", type(raw["rows"][0]["id"]))
