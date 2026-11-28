from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0027_course_catalog_program_management"),
    ]

    operations = [
        migrations.AddField(model_name="coursecatalogprogram", name="overview", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="coursecatalogprogram", name="objectives", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="coursecatalogprogram", name="learning_outcomes", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="coursecatalogprogram", name="admission_requirements", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="coursecatalogprogram", name="graduation_requirements", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="coursecatalogprogram", name="career_opportunities", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="coursecatalogprogram", name="delivery_language", field=models.CharField(blank=True, default="", max_length=128)),
        migrations.AddField(model_name="coursecatalogprogram", name="academic_contact", field=models.JSONField(blank=True, default=dict)),
        migrations.AddField(model_name="coursecatalogprogram", name="admission_notes", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="coursecatalogprogram", name="external_references", field=models.JSONField(blank=True, default=list)),
    ]
