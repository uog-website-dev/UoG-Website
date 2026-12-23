from django.db import migrations, models


def copy_legacy_about_sections(apps, schema_editor):
    StaffProfile = apps.get_model("cms", "StaffProfile")
    for profile in StaffProfile.objects.all().iterator():
        if profile.about_sections:
            continue
        sections = []
        if (profile.teaching_interests or "").strip():
            sections.append({"title": "Teaching interests", "body": profile.teaching_interests})
        if (profile.responsibilities or "").strip():
            sections.append({"title": "Responsibilities", "body": profile.responsibilities})
        if sections:
            profile.about_sections = sections
            profile.save(update_fields=["about_sections"])


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0104_event_managers_featured_session_attendance"),
    ]

    operations = [
        migrations.AddField(
            model_name="staffprofile",
            name="about_sections",
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="Optional titled About sections as [{title, body}].",
            ),
        ),
        migrations.RunPython(copy_legacy_about_sections, migrations.RunPython.noop),
    ]
