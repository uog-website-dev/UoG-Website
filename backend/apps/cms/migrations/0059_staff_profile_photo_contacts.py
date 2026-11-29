"""Staff profile photo and approved professional contact fields."""
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0058_staff_profile"),
        ("media", "0015_document_revision_references"),
    ]

    operations = [
        migrations.AddField(
            model_name="staffprofile",
            name="photo_asset",
            field=models.ForeignKey(
                blank=True,
                help_text="Site-owned Media Library image. Clearing the FK does not delete the asset.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="staff_profile_photos",
                to="media.mediaasset",
            ),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="photo_alt_text",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="institutional_email",
            field=models.EmailField(blank=True, default="", max_length=254),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="office_phone",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="office_location",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="professional_website",
            field=models.CharField(blank=True, default="", max_length=2048),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="approved_external_links",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="contact_visibility",
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text="Per-field public visibility flags for photo and contact details.",
            ),
        ),
    ]
