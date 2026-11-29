"""Canonical StaffProfile model with stewardship, uniqueness and audit guards."""
import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0057_event_attendance"),
        ("organizations", "0006_audit_events"),
        ("sites", "0024_staff_directory_module"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="StaffProfile",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("institutional_identifier", models.CharField(blank=True, default="", help_text="Authoritative institutional ID when available. Unique when set.", max_length=64)),
                ("full_name", models.CharField(blank=True, default="", max_length=255)),
                ("display_name", models.CharField(blank=True, default="", max_length=255)),
                ("slug", models.SlugField(blank=True, default="", max_length=255)),
                (
                    "category",
                    models.CharField(
                        choices=[
                            ("FACULTY", "Faculty"),
                            ("ACADEMIC_STAFF", "Academic staff"),
                            ("ADMINISTRATIVE", "Administrative"),
                            ("RESEARCH", "Research"),
                            ("OTHER", "Other"),
                        ],
                        default="OTHER",
                        max_length=32,
                    ),
                ),
                ("professional_title", models.CharField(blank=True, default="", max_length=255)),
                (
                    "status",
                    models.CharField(
                        choices=[("DRAFT", "Draft"), ("PUBLISHED", "Published"), ("ARCHIVED", "Archived")],
                        default="DRAFT",
                        max_length=12,
                    ),
                ),
                ("published_at", models.DateTimeField(blank=True, null=True)),
                ("archived_at", models.DateTimeField(blank=True, null=True)),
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
                    "home_site",
                    models.ForeignKey(
                        help_text="Site that stewards this canonical profile. Immutable.",
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="staff_profiles",
                        to="sites.site",
                    ),
                ),
                (
                    "steward_organization",
                    models.ForeignKey(
                        help_text="Organization that owns stewardship of this profile.",
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="staff_profiles",
                        to="organizations.organizationunit",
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
            options={"ordering": ("full_name", "id")},
        ),
        migrations.AddIndex(
            model_name="staffprofile",
            index=models.Index(fields=["home_site", "status"], name="staff_profile_site_status"),
        ),
        migrations.AddIndex(
            model_name="staffprofile",
            index=models.Index(fields=["steward_organization", "status"], name="staff_profile_org_status"),
        ),
        migrations.AddIndex(
            model_name="staffprofile",
            index=models.Index(fields=["full_name"], name="staff_profile_full_name"),
        ),
        migrations.AddConstraint(
            model_name="staffprofile",
            constraint=models.UniqueConstraint(
                condition=~models.Q(slug=""),
                fields=("slug",),
                name="staff_profile_slug_uniq",
            ),
        ),
        migrations.AddConstraint(
            model_name="staffprofile",
            constraint=models.UniqueConstraint(
                condition=~models.Q(institutional_identifier=""),
                fields=("institutional_identifier",),
                name="staff_profile_institutional_id_uniq",
            ),
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION cms_staff_profile_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.home_site_id IS DISTINCT FROM OLD.home_site_id THEN RAISE EXCEPTION 'Staff profile home Site is immutable.' USING ERRCODE='23514',CONSTRAINT='staff_profile_home_site_immutable'; END IF;
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Staff profile version is server managed.' USING ERRCODE='23514',CONSTRAINT='staff_profile_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF NEW.status NOT IN ('DRAFT','PUBLISHED','ARCHIVED') THEN RAISE EXCEPTION 'Unsupported Staff profile status.' USING ERRCODE='23514',CONSTRAINT='staff_profile_status'; END IF;
 IF NEW.category NOT IN ('FACULTY','ACADEMIC_STAFF','ADMINISTRATIVE','RESEARCH','OTHER') THEN RAISE EXCEPTION 'Unsupported Staff profile category.' USING ERRCODE='23514',CONSTRAINT='staff_profile_category'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staff_profile_guard BEFORE INSERT OR UPDATE ON cms_staffprofile FOR EACH ROW EXECUTE FUNCTION cms_staff_profile_guard();
CREATE FUNCTION cms_staff_profile_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'STAFF_PROFILE_CREATED' WHEN 'DELETE' THEN 'STAFF_PROFILE_DELETED' ELSE 'STAFF_PROFILE_UPDATED' END,'cms.staff_profile',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER staff_profile_audit AFTER INSERT OR UPDATE OR DELETE ON cms_staffprofile FOR EACH ROW EXECUTE FUNCTION cms_staff_profile_audit();
""",
            r"""
DROP TRIGGER IF EXISTS staff_profile_audit ON cms_staffprofile;
DROP FUNCTION IF EXISTS cms_staff_profile_audit();
DROP TRIGGER IF EXISTS staff_profile_guard ON cms_staffprofile;
DROP FUNCTION IF EXISTS cms_staff_profile_guard();
""",
        ),
    ]
