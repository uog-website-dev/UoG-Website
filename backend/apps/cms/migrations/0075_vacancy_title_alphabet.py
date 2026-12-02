"""Denormalized alphabetical Vacancy title sort key and Latin initial letter."""

from django.db import migrations, models


def backfill_vacancy_title_keys(apps, schema_editor):
    Vacancy = apps.get_model("cms", "Vacancy")
    from apps.cms.job_vacancy_alphabet import vacancy_title_keys

    batch = []
    for row in Vacancy.objects.all().iterator(chunk_size=500):
        sort_key, letter = vacancy_title_keys(row.title or "")
        if row.title_sort_key == sort_key and row.title_letter == letter:
            continue
        row.title_sort_key = sort_key
        row.title_letter = letter
        batch.append(row)
        if len(batch) >= 200:
            Vacancy.objects.bulk_update(batch, ["title_sort_key", "title_letter"])
            batch.clear()
    if batch:
        Vacancy.objects.bulk_update(batch, ["title_sort_key", "title_letter"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0074_vacancy_public_search_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="vacancy",
            name="title_sort_key",
            field=models.CharField(
                blank=True,
                default="",
                editable=False,
                help_text="Normalized public title for locale-aware alphabetical browsing.",
                max_length=500,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="title_letter",
            field=models.CharField(
                blank=True,
                db_index=True,
                default="",
                editable=False,
                help_text="Latin A–Z initial after title normalization; blank for Other (non-Latin/numeral).",
                max_length=1,
            ),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(
                fields=("site", "status", "title_letter", "title_sort_key"),
                name="cms_vac_site_letter_sort",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(
                fields=("title_sort_key", "id"),
                name="cms_vac_title_sort_key",
            ),
        ),
        migrations.RunPython(backfill_vacancy_title_keys, noop_reverse),
    ]
