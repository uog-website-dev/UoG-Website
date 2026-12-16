"""Optional Media Library image for flexible mega-menu columns and leaves."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0080_menuitem_description"),
        ("media", "0015_document_revision_references"),
    ]

    operations = [
        migrations.AddField(
            model_name="menuitem",
            name="image",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="menu_items",
                to="media.mediaasset",
            ),
        ),
    ]
