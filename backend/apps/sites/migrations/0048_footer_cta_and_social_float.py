"""Footer CTA buttons and floating social-bar placement.

Existing featured/radio links become the first CTA so published footers keep
the same destination. Newsletter and support fields stay on the model for
rollback, but the Footer builder no longer edits or publishes them as controls.
"""
from django.db import migrations, models


def _cta_from_highlight(label, url):
    label = (label or "").strip()
    url = (url or "").strip()
    if label and url:
        return [{"label": label[:80], "url": url}]
    return []


def _upgrade_snapshot(snapshot):
    if not isinstance(snapshot, dict):
        return snapshot
    updated = dict(snapshot)
    if not updated.get("cta_links"):
        updated["cta_links"] = _cta_from_highlight(updated.get("highlight_label"), updated.get("highlight_url"))
    updated.setdefault("social_float_enabled", True)
    updated.setdefault("social_float_side", "left")
    updated.setdefault("social_float_align", "middle")
    return updated


def forwards(apps, schema_editor):
    SiteFooter = apps.get_model("sites", "SiteFooter")
    for footer in SiteFooter.objects.all().iterator():
        if not footer.cta_links:
            footer.cta_links = _cta_from_highlight(footer.highlight_label, footer.highlight_url)
        footer.published_settings = _upgrade_snapshot(footer.published_settings)
        footer.previous_published_settings = _upgrade_snapshot(footer.previous_published_settings)
        footer.save(update_fields=["cta_links", "published_settings", "previous_published_settings"])


def backwards(apps, schema_editor):
    SiteFooter = apps.get_model("sites", "SiteFooter")
    for footer in SiteFooter.objects.all().iterator():
        for name in ("published_settings", "previous_published_settings"):
            snapshot = getattr(footer, name)
            if isinstance(snapshot, dict):
                cleaned = dict(snapshot)
                cleaned.pop("cta_links", None)
                cleaned.pop("social_float_enabled", None)
                cleaned.pop("social_float_side", None)
                cleaned.pop("social_float_align", None)
                setattr(footer, name, cleaned)
        footer.save(update_fields=["published_settings", "previous_published_settings"])


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0047_audit_module"),
    ]

    operations = [
        migrations.AddField(
            model_name="sitefooter",
            name="cta_links",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="sitefooter",
            name="social_float_enabled",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="sitefooter",
            name="social_float_side",
            field=models.CharField(default="left", max_length=8),
        ),
        migrations.AddField(
            model_name="sitefooter",
            name="social_float_align",
            field=models.CharField(default="middle", max_length=8),
        ),
        migrations.RunPython(forwards, backwards),
    ]
