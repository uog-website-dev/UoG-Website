"""Staff leadership assignments for Site Organizations."""
import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0064_staff_directory_alphabet"),
        ("organizations", "0006_audit_events"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="StaffLeadershipAssignment",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("role", models.CharField(
                    choices=[
                        ("DEAN", "Dean"),
                        ("VICE_DEAN", "Vice Dean"),
                        ("DIRECTOR", "Director"),
                        ("DEPARTMENT_HEAD", "Department Head"),
                        ("CHAIR", "Chair"),
                        ("COORDINATOR", "Coordinator"),
                        ("OTHER", "Other"),
                    ],
                    default="OTHER",
                    max_length=32,
                )),
                ("role_title", models.CharField(
                    blank=True,
                    default="",
                    help_text="Public display title. Defaults to the role label when blank.",
                    max_length=255,
                )),
                ("starts_on", models.DateField(blank=True, null=True)),
                ("ends_on", models.DateField(blank=True, null=True)),
                ("is_public", models.BooleanField(
                    default=True,
                    help_text="When false, the assignment is hidden from public leadership listings.",
                )),
                ("is_exclusive", models.BooleanField(
                    default=False,
                    help_text="When true, overlapping assignments for the same Organization and role are rejected.",
                )),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(
                    editable=False,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name="+",
                    to=settings.AUTH_USER_MODEL,
                )),
                ("organization", models.ForeignKey(
                    on_delete=django.db.models.deletion.PROTECT,
                    related_name="staff_leadership_assignments",
                    to="organizations.organizationunit",
                )),
                ("staff_profile", models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name="leadership_assignments",
                    to="cms.staffprofile",
                )),
                ("updated_by", models.ForeignKey(
                    editable=False,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name="+",
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                "ordering": ("sort_order", "role", "id"),
            },
        ),
        migrations.AddIndex(
            model_name="staffleadershipassignment",
            index=models.Index(fields=["organization", "role", "is_public"], name="staff_lead_org_role_pub"),
        ),
        migrations.AddIndex(
            model_name="staffleadershipassignment",
            index=models.Index(fields=["staff_profile", "sort_order"], name="staff_lead_profile_order"),
        ),
        migrations.AddIndex(
            model_name="staffleadershipassignment",
            index=models.Index(fields=["organization", "sort_order"], name="staff_lead_org_order"),
        ),
        migrations.AddIndex(
            model_name="staffleadershipassignment",
            index=models.Index(
                fields=["organization", "role", "starts_on", "ends_on"],
                name="staff_lead_org_role_dates",
            ),
        ),
        migrations.AddConstraint(
            model_name="staffleadershipassignment",
            constraint=models.CheckConstraint(
                condition=models.Q(("ends_on__isnull", True))
                | models.Q(("starts_on__isnull", True))
                | models.Q(("ends_on__gte", models.F("starts_on"))),
                name="staff_leadership_date_order",
            ),
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION cms_staff_leadership_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Staff leadership version is server managed.' USING ERRCODE='23514',CONSTRAINT='staff_leadership_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF NEW.role NOT IN ('DEAN','VICE_DEAN','DIRECTOR','DEPARTMENT_HEAD','CHAIR','COORDINATOR','OTHER') THEN RAISE EXCEPTION 'Unsupported Staff leadership role.' USING ERRCODE='23514',CONSTRAINT='staff_leadership_role'; END IF;
 IF NEW.ends_on IS NOT NULL AND NEW.starts_on IS NOT NULL AND NEW.ends_on < NEW.starts_on THEN RAISE EXCEPTION 'Staff leadership end date precedes start.' USING ERRCODE='23514',CONSTRAINT='staff_leadership_date_order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staff_leadership_guard BEFORE INSERT OR UPDATE ON cms_staffleadershipassignment FOR EACH ROW EXECUTE FUNCTION cms_staff_leadership_guard();
CREATE FUNCTION cms_staff_leadership_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'STAFF_LEADERSHIP_CREATED' WHEN 'DELETE' THEN 'STAFF_LEADERSHIP_DELETED' ELSE 'STAFF_LEADERSHIP_UPDATED' END,'cms.staff_leadership_assignment',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER staff_leadership_audit AFTER INSERT OR UPDATE OR DELETE ON cms_staffleadershipassignment FOR EACH ROW EXECUTE FUNCTION cms_staff_leadership_audit();
""",
            r"""
DROP TRIGGER IF EXISTS staff_leadership_audit ON cms_staffleadershipassignment;
DROP FUNCTION IF EXISTS cms_staff_leadership_audit();
DROP TRIGGER IF EXISTS staff_leadership_guard ON cms_staffleadershipassignment;
DROP FUNCTION IF EXISTS cms_staff_leadership_guard();
""",
        ),
    ]
