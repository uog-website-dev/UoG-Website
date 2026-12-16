"""Optional mega-menu presentation: link column, featured image card, or CTA card."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0081_menuitem_image"),
    ]

    operations = [
        migrations.AddField(
            model_name="menuitem",
            name="presentation",
            field=models.CharField(
                blank=True,
                choices=[
                    ("", "Auto"),
                    ("links", "Link column"),
                    ("featured", "Featured image card"),
                    ("cta", "Call to action card"),
                ],
                default="",
                max_length=16,
            ),
        ),
        migrations.AddConstraint(
            model_name="menuitem",
            constraint=models.CheckConstraint(
                condition=models.Q(("presentation__in", ["", "links", "featured", "cta"])),
                name="menu_item_presentation",
            ),
        ),
    ]
