import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def default_academic_levels():
    return ["UNDERGRADUATE", "POSTGRADUATE"]


def ship_course_catalog(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO sites_module_implementation(code) VALUES ('COURSE_CATALOG') ON CONFLICT DO NOTHING"
        )
    Module.objects.get_or_create(
        code="COURSE_CATALOG",
        defaults={
            "name": "Course Catalog",
            "description": "Site-scoped academic programs and course catalog.",
            "status": "IMPLEMENTED",
            "is_enabled": True,
            "configuration_schema": {"schema_version": 1, "properties": []},
        },
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO sites_module_implementation(code) VALUES ('COURSE_CATALOG') ON CONFLICT DO NOTHING"
        )
    Module.objects.filter(code="COURSE_CATALOG").update(
        status="IMPLEMENTED",
        is_enabled=True,
        name="Course Catalog",
        description="Site-scoped academic programs and course catalog with University Main aggregation.",
        configuration_schema={"schema_version": 1, "properties": []},
    )


def unship_course_catalog(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    # The status guard allows IMPLEMENTED -> DEPRECATED (and back on reapply), not -> PLANNED.
    Module.objects.filter(code="COURSE_CATALOG", status="IMPLEMENTED").update(status="DEPRECATED", is_enabled=False)
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("DELETE FROM sites_module_implementation WHERE code = 'COURSE_CATALOG'")


class Migration(migrations.Migration):
    dependencies = [
        ("organizations", "0006_audit_events"),
        ("sites", "0024_staff_directory_module"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="SiteCourseCatalogSettings",
            fields=[
                ("site", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, related_name="course_catalog_settings", serialize=False, to="sites.site")),
                ("page_size", models.PositiveIntegerField(default=20)),
                ("directory_default", models.CharField(choices=[("PROGRAMS", "Programs"), ("COURSES", "Courses")], default="PROGRAMS", max_length=16)),
                ("public_visibility", models.CharField(choices=[("PUBLIC", "Public"), ("PRIVATE", "Private")], default="PUBLIC", max_length=16)),
                ("public_list_path", models.CharField(default="/academics", max_length=2048)),
                ("public_detail_path", models.CharField(default="/academics", max_length=2048)),
                ("permitted_academic_levels", models.JSONField(blank=True, default=default_academic_levels)),
                ("main_aggregate_enabled", models.BooleanField(default=False)),
                ("public_aggregation_eligible", models.BooleanField(default=False)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("updated_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
        ),
        migrations.CreateModel(
            name="CourseCatalogProgram",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("code", models.CharField(max_length=64)),
                ("title", models.CharField(max_length=255)),
                ("description", models.TextField(blank=True)),
                ("academic_level", models.CharField(max_length=32)),
                ("locale", models.CharField(default="en", max_length=16)),
                ("status", models.CharField(choices=[("DRAFT", "Draft"), ("PUBLISHED", "Published"), ("ARCHIVED", "Archived")], default="DRAFT", max_length=16)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("updated_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("organization_unit", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="+", to="organizations.organizationunit")),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="course_catalog_programs", to="sites.site")),
            ],
            options={"ordering": ("code",)},
        ),
        migrations.CreateModel(
            name="CourseCatalogCourse",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("code", models.CharField(max_length=64)),
                ("title", models.CharField(max_length=255)),
                ("description", models.TextField(blank=True)),
                ("academic_level", models.CharField(max_length=32)),
                ("credits", models.PositiveSmallIntegerField(default=3)),
                ("locale", models.CharField(default="en", max_length=16)),
                ("status", models.CharField(choices=[("DRAFT", "Draft"), ("PUBLISHED", "Published"), ("ARCHIVED", "Archived")], default="DRAFT", max_length=16)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("updated_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("organization_unit", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="+", to="organizations.organizationunit")),
                ("program", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="courses", to="sites.coursecatalogprogram")),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="course_catalog_courses", to="sites.site")),
            ],
            options={"ordering": ("code",)},
        ),
        migrations.AddConstraint(model_name="coursecatalogprogram", constraint=models.UniqueConstraint(fields=("site", "code", "locale"), name="course_catalog_program_site_code_locale_uniq")),
        migrations.AddConstraint(model_name="coursecatalogcourse", constraint=models.UniqueConstraint(fields=("site", "code", "locale"), name="course_catalog_course_site_code_locale_uniq")),
        migrations.RunSQL(
            r"""
CREATE FUNCTION sites_course_catalog_settings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN RAISE EXCEPTION 'Course Catalog settings ownership is immutable.' USING ERRCODE='23514',CONSTRAINT='course_catalog_settings_site_immutable'; END IF;
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Course Catalog settings version is server managed.' USING ERRCODE='23514',CONSTRAINT='course_catalog_settings_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF NEW.page_size < 5 OR NEW.page_size > 100 THEN RAISE EXCEPTION 'Course Catalog page size must be between 5 and 100.' USING ERRCODE='23514',CONSTRAINT='course_catalog_settings_page_size'; END IF;
 IF NEW.public_list_path='' OR NEW.public_list_path='/' THEN RAISE EXCEPTION 'Invalid Course Catalog public list path.' USING ERRCODE='23514',CONSTRAINT='course_catalog_settings_list_path'; END IF;
 IF NEW.public_detail_path='' OR NEW.public_detail_path='/' THEN RAISE EXCEPTION 'Invalid Course Catalog public detail path.' USING ERRCODE='23514',CONSTRAINT='course_catalog_settings_detail_path'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER course_catalog_settings_guard BEFORE INSERT OR UPDATE ON sites_sitecoursecatalogsettings FOR EACH ROW EXECUTE FUNCTION sites_course_catalog_settings_guard();
CREATE FUNCTION sites_course_catalog_settings_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.site_id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.site_id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'SITE_COURSE_CATALOG_SETTINGS_CREATED' WHEN 'DELETE' THEN 'SITE_COURSE_CATALOG_SETTINGS_DELETED' ELSE 'SITE_COURSE_CATALOG_SETTINGS_UPDATED' END,'sites.course_catalog_settings',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER course_catalog_settings_audit AFTER INSERT OR UPDATE OR DELETE ON sites_sitecoursecatalogsettings FOR EACH ROW EXECUTE FUNCTION sites_course_catalog_settings_audit();
""",
            r"""
DROP TRIGGER IF EXISTS course_catalog_settings_audit ON sites_sitecoursecatalogsettings;
DROP FUNCTION IF EXISTS sites_course_catalog_settings_audit();
DROP TRIGGER IF EXISTS course_catalog_settings_guard ON sites_sitecoursecatalogsettings;
DROP FUNCTION IF EXISTS sites_course_catalog_settings_guard();
""",
        ),
        migrations.RunPython(ship_course_catalog, unship_course_catalog),
    ]
