"""Staff biography sections plus ordered qualifications and experience."""
import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0060_staff_affiliation"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="staffprofile",
            name="biography",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="teaching_interests",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="responsibilities",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.CreateModel(
            name="StaffQualification",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("degree", models.CharField(max_length=255)),
                ("field", models.CharField(blank=True, default="", max_length=255)),
                ("institution", models.CharField(blank=True, default="", max_length=255)),
                ("year_completed", models.PositiveSmallIntegerField(blank=True, null=True)),
                ("verification_note", models.CharField(blank=True, default="", max_length=255)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("staff_profile", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="qualifications", to="cms.staffprofile")),
                ("updated_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("sort_order", "id")},
        ),
        migrations.CreateModel(
            name="StaffExperience",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("employer", models.CharField(max_length=255)),
                ("role_title", models.CharField(blank=True, default="", max_length=255)),
                ("starts_on", models.DateField(blank=True, null=True)),
                ("ends_on", models.DateField(blank=True, null=True)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("staff_profile", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="experiences", to="cms.staffprofile")),
                ("updated_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("sort_order", "id")},
        ),
        migrations.AddIndex(
            model_name="staffqualification",
            index=models.Index(fields=["staff_profile", "sort_order"], name="staff_qual_profile_order"),
        ),
        migrations.AddIndex(
            model_name="staffexperience",
            index=models.Index(fields=["staff_profile", "sort_order"], name="staff_exp_profile_order"),
        ),
        migrations.AddConstraint(
            model_name="staffexperience",
            constraint=models.CheckConstraint(
                condition=models.Q(("ends_on__isnull", True))
                | models.Q(("starts_on__isnull", True))
                | models.Q(("ends_on__gte", models.F("starts_on"))),
                name="staff_experience_date_order",
            ),
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION cms_staff_qualification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Staff qualification version is server managed.' USING ERRCODE='23514',CONSTRAINT='staff_qualification_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staff_qualification_guard BEFORE INSERT OR UPDATE ON cms_staffqualification FOR EACH ROW EXECUTE FUNCTION cms_staff_qualification_guard();
CREATE FUNCTION cms_staff_qualification_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'STAFF_QUALIFICATION_CREATED' WHEN 'DELETE' THEN 'STAFF_QUALIFICATION_DELETED' ELSE 'STAFF_QUALIFICATION_UPDATED' END,'cms.staff_qualification',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER staff_qualification_audit AFTER INSERT OR UPDATE OR DELETE ON cms_staffqualification FOR EACH ROW EXECUTE FUNCTION cms_staff_qualification_audit();

CREATE FUNCTION cms_staff_experience_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Staff experience version is server managed.' USING ERRCODE='23514',CONSTRAINT='staff_experience_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF NEW.ends_on IS NOT NULL AND NEW.starts_on IS NOT NULL AND NEW.ends_on < NEW.starts_on THEN RAISE EXCEPTION 'Staff experience end date precedes start.' USING ERRCODE='23514',CONSTRAINT='staff_experience_date_order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staff_experience_guard BEFORE INSERT OR UPDATE ON cms_staffexperience FOR EACH ROW EXECUTE FUNCTION cms_staff_experience_guard();
CREATE FUNCTION cms_staff_experience_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'STAFF_EXPERIENCE_CREATED' WHEN 'DELETE' THEN 'STAFF_EXPERIENCE_DELETED' ELSE 'STAFF_EXPERIENCE_UPDATED' END,'cms.staff_experience',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER staff_experience_audit AFTER INSERT OR UPDATE OR DELETE ON cms_staffexperience FOR EACH ROW EXECUTE FUNCTION cms_staff_experience_audit();
""",
            r"""
DROP TRIGGER IF EXISTS staff_experience_audit ON cms_staffexperience;
DROP FUNCTION IF EXISTS cms_staff_experience_audit();
DROP TRIGGER IF EXISTS staff_experience_guard ON cms_staffexperience;
DROP FUNCTION IF EXISTS cms_staff_experience_guard();
DROP TRIGGER IF EXISTS staff_qualification_audit ON cms_staffqualification;
DROP FUNCTION IF EXISTS cms_staff_qualification_audit();
DROP TRIGGER IF EXISTS staff_qualification_guard ON cms_staffqualification;
DROP FUNCTION IF EXISTS cms_staff_qualification_guard();
""",
        ),
    ]
