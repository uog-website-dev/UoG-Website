from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0010_event_category_kind"),
    ]

    operations = [
        migrations.AlterField(
            model_name="category",
            name="kind",
            field=models.CharField(
                choices=[
                    ("POSTS", "Posts"),
                    ("DOCUMENTS", "Documents"),
                    ("EVENTS", "Events"),
                    ("JOBS", "Jobs"),
                ],
                default="POSTS",
                max_length=12,
            ),
        ),
    ]
