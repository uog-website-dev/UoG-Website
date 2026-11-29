"""Denormalized alphabetical directory sort key and Latin initial letter."""

from django.db import migrations, models


def backfill_directory_keys(apps, schema_editor):
    StaffProfile = apps.get_model("cms", "StaffProfile")
    from apps.cms.staff_directory_names import directory_keys_for_profile

    batch = []
    for row in StaffProfile.objects.all().iterator(chunk_size=500):
        sort_key, letter = directory_keys_for_profile(
            display_name=row.display_name or "",
            full_name=row.full_name or "",
        )
        if row.directory_sort_key == sort_key and row.directory_letter == letter:
            continue
        row.directory_sort_key = sort_key
        row.directory_letter = letter
        batch.append(row)
        if len(batch) >= 200:
            StaffProfile.objects.bulk_update(batch, ["directory_sort_key", "directory_letter"])
            batch.clear()
    if batch:
        StaffProfile.objects.bulk_update(batch, ["directory_sort_key", "directory_letter"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0063_staff_directory_public_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="staffprofile",
            name="directory_sort_key",
            field=models.CharField(
                blank=True,
                default="",
                editable=False,
                help_text="Normalized public display name for alphabetical directory sorting.",
                max_length=500,
            ),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="directory_letter",
            field=models.CharField(
                blank=True,
                default="",
                editable=False,
                help_text="Latin A–Z initial after honorific stripping; blank for non-Latin initials.",
                max_length=1,
            ),
        ),
        migrations.AddIndex(
            model_name="staffprofile",
            index=models.Index(
                fields=["status", "directory_letter", "directory_sort_key"],
                name="staff_dir_letter_sort",
            ),
        ),
        migrations.AddIndex(
            model_name="staffprofile",
            index=models.Index(fields=["directory_sort_key", "id"], name="staff_dir_sort_key"),
        ),
        migrations.RunPython(backfill_directory_keys, noop_reverse),
    ]
