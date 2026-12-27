"""Ship the JOB_NOTICE_BOARD module and Site-owned Job Notice Board settings."""
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def ship_job_notice_board(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Module.objects.get_or_create(
        code="JOB_NOTICE_BOARD",
        defaults={
            "name": "Job notice board",
            "description": "Site Job Notice Board: publish vacancies and configure board defaults.",
            "status": "PLANNED",
            "is_enabled": False,
            "configuration_schema": {"schema_version": 1, "properties": []},
        },
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO sites_module_implementation(code) VALUES ('JOB_NOTICE_BOARD') ON CONFLICT DO NOTHING"
        )
    Module.objects.filter(code="JOB_NOTICE_BOARD").update(
        status="IMPLEMENTED",
        is_enabled=True,
        name="Job notice board",
        description=(
            "Site Job Notice Board: configure vacancy board defaults, archive visibility, "
            "timezone, public route, organization scope, and optional University Main aggregation."
        ),
    )


def unship_job_notice_board(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    # The status guard allows IMPLEMENTED -> DEPRECATED (and back on reapply), not -> PLANNED.
    Module.objects.filter(code="JOB_NOTICE_BOARD", status="IMPLEMENTED").update(
        status="DEPRECATED",
        is_enabled=False,
        description=(
            "Registered job-notice capability. It is not implemented and cannot be "
            "enabled for a Site."
        ),
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("DELETE FROM sites_module_implementation WHERE code = 'JOB_NOTICE_BOARD'")


class Migration(migrations.Migration):

    dependencies = [
        ("sites", "0032_curriculum_year_semester_editor"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="SiteJobNoticeSettings",
            fields=[
                (
                    "site",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        primary_key=True,
                        related_name="job_notice_settings",
                        serialize=False,
                        to="sites.site",
                    ),
                ),
                ("page_size", models.PositiveIntegerField(default=20)),
                (
                    "default_sort",
                    models.CharField(
                        choices=[
                            ("CLOSING_SOONEST", "Closing soonest"),
                            ("PUBLISHED_DESC", "Newest published"),
                            ("TITLE_ASC", "Title (A–Z)"),
                            ("DEPARTMENT_ASC", "Department (A–Z)"),
                        ],
                        default="CLOSING_SOONEST",
                        max_length=32,
                    ),
                ),
                (
                    "archive_visibility",
                    models.CharField(
                        choices=[
                            ("SHOW_CLOSED", "Show closed vacancies with badge"),
                            ("ARCHIVE_TAB", "Separate archive tab"),
                            ("HIDE_CLOSED", "Hide closed vacancies publicly"),
                        ],
                        default="SHOW_CLOSED",
                        max_length=24,
                    ),
                ),
                ("timezone", models.CharField(default="Africa/Addis_Ababa", max_length=64)),
                ("public_list_path", models.CharField(default="/jobs", max_length=2048)),
                (
                    "public_aggregation_eligible",
                    models.BooleanField(
                        default=False,
                        help_text=(
                            "When true, University Main may aggregate this Site's published "
                            "vacancies in read-only mode. Never grants cross-Site write access."
                        ),
                    ),
                ),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        editable=False,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="+",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "updated_by",
                    models.ForeignKey(
                        editable=False,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="+",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION sites_job_notice_settings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN RAISE EXCEPTION 'Job Notice Board settings ownership is immutable.' USING ERRCODE='23514',CONSTRAINT='job_notice_settings_site_immutable'; END IF;
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Job Notice Board settings version is server managed.' USING ERRCODE='23514',CONSTRAINT='job_notice_settings_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF NEW.page_size < 5 OR NEW.page_size > 100 THEN RAISE EXCEPTION 'Job Notice Board page size must be between 5 and 100.' USING ERRCODE='23514',CONSTRAINT='job_notice_settings_page_size'; END IF;
 IF NEW.default_sort NOT IN ('CLOSING_SOONEST','PUBLISHED_DESC','TITLE_ASC','DEPARTMENT_ASC') THEN RAISE EXCEPTION 'Unsupported Job Notice Board sort.' USING ERRCODE='23514',CONSTRAINT='job_notice_settings_sort'; END IF;
 IF NEW.archive_visibility NOT IN ('SHOW_CLOSED','ARCHIVE_TAB','HIDE_CLOSED') THEN RAISE EXCEPTION 'Unsupported Job Notice Board archive visibility.' USING ERRCODE='23514',CONSTRAINT='job_notice_settings_archive_visibility'; END IF;
 IF btrim(COALESCE(NEW.timezone,''))='' THEN RAISE EXCEPTION 'Job Notice Board timezone is required.' USING ERRCODE='23514',CONSTRAINT='job_notice_settings_timezone'; END IF;
 IF NEW.public_list_path='' OR NEW.public_list_path='/' OR NOT (NEW.public_list_path ~ '^/(?:[a-z0-9][a-z0-9-]{0,63}(?:/[a-z0-9][a-z0-9-]{0,63})*)?$') THEN RAISE EXCEPTION 'Unsafe Job Notice Board public list path.' USING ERRCODE='23514',CONSTRAINT='job_notice_settings_public_list_path'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER job_notice_settings_guard BEFORE INSERT OR UPDATE ON sites_sitejobnoticesettings FOR EACH ROW EXECUTE FUNCTION sites_job_notice_settings_guard();
CREATE FUNCTION sites_job_notice_settings_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.site_id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.site_id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'SITE_JOB_NOTICE_SETTINGS_CREATED' WHEN 'DELETE' THEN 'SITE_JOB_NOTICE_SETTINGS_DELETED' ELSE 'SITE_JOB_NOTICE_SETTINGS_UPDATED' END,'sites.job_notice_settings',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER job_notice_settings_audit AFTER INSERT OR UPDATE OR DELETE ON sites_sitejobnoticesettings FOR EACH ROW EXECUTE FUNCTION sites_job_notice_settings_audit();
""",
            r"""
DROP TRIGGER IF EXISTS job_notice_settings_audit ON sites_sitejobnoticesettings;
DROP FUNCTION IF EXISTS sites_job_notice_settings_audit();
DROP TRIGGER IF EXISTS job_notice_settings_guard ON sites_sitejobnoticesettings;
DROP FUNCTION IF EXISTS sites_job_notice_settings_guard();
""",
        ),
        migrations.RunPython(ship_job_notice_board, unship_job_notice_board),
    ]
