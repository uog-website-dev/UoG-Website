"""Staff Organization affiliations."""
import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0059_staff_profile_photo_contacts"),
        ("organizations", "0006_audit_events"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="StaffAffiliation",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("is_primary", models.BooleanField(
                    default=False,
                    help_text="At most one effective (active) primary affiliation per Staff profile.",
                )),
                ("position", models.CharField(blank=True, default="", max_length=255)),
                ("rank", models.CharField(blank=True, default="", max_length=128)),
                ("affiliation_type", models.CharField(
                    choices=[
                        ("PRIMARY_APPOINTMENT", "Primary appointment"),
                        ("JOINT", "Joint"),
                        ("SECONDARY", "Secondary"),
                        ("VISITING", "Visiting"),
                        ("ADJUNCT", "Adjunct"),
                        ("RESEARCH", "Research center"),
                        ("OTHER", "Other"),
                    ],
                    default="OTHER",
                    max_length=32,
                )),
                ("starts_on", models.DateField(blank=True, null=True)),
                ("ends_on", models.DateField(blank=True, null=True)),
                ("visibility", models.CharField(
                    choices=[("PUBLIC", "Public"), ("HIDDEN", "Hidden")],
                    default="PUBLIC",
                    max_length=12,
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
                    related_name="staff_affiliations",
                    to="organizations.organizationunit",
                )),
                ("staff_profile", models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name="affiliations",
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
                "ordering": ("sort_order", "is_primary", "id"),
            },
        ),
        migrations.AddIndex(
            model_name="staffaffiliation",
            index=models.Index(fields=["organization", "visibility"], name="staff_aff_org_vis"),
        ),
        migrations.AddIndex(
            model_name="staffaffiliation",
            index=models.Index(fields=["staff_profile", "sort_order"], name="staff_aff_profile_order"),
        ),
        migrations.AddIndex(
            model_name="staffaffiliation",
            index=models.Index(fields=["organization", "sort_order"], name="staff_aff_org_order"),
        ),
        migrations.AddIndex(
            model_name="staffaffiliation",
            index=models.Index(fields=["staff_profile", "is_primary"], name="staff_aff_profile_primary"),
        ),
        migrations.AddConstraint(
            model_name="staffaffiliation",
            constraint=models.UniqueConstraint(
                fields=("staff_profile", "organization"),
                name="staff_affiliation_profile_org_uniq",
            ),
        ),
        migrations.AddConstraint(
            model_name="staffaffiliation",
            constraint=models.CheckConstraint(
                condition=models.Q(("ends_on__isnull", True))
                | models.Q(("starts_on__isnull", True))
                | models.Q(("ends_on__gte", models.F("starts_on"))),
                name="staff_affiliation_date_order",
            ),
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION cms_staff_affiliation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Staff affiliation version is server managed.' USING ERRCODE='23514',CONSTRAINT='staff_affiliation_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF NEW.affiliation_type NOT IN ('PRIMARY_APPOINTMENT','JOINT','SECONDARY','VISITING','ADJUNCT','RESEARCH','OTHER') THEN RAISE EXCEPTION 'Unsupported Staff affiliation type.' USING ERRCODE='23514',CONSTRAINT='staff_affiliation_type'; END IF;
 IF NEW.visibility NOT IN ('PUBLIC','HIDDEN') THEN RAISE EXCEPTION 'Unsupported Staff affiliation visibility.' USING ERRCODE='23514',CONSTRAINT='staff_affiliation_visibility'; END IF;
 IF NEW.ends_on IS NOT NULL AND NEW.starts_on IS NOT NULL AND NEW.ends_on < NEW.starts_on THEN RAISE EXCEPTION 'Staff affiliation end date precedes start.' USING ERRCODE='23514',CONSTRAINT='staff_affiliation_date_order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staff_affiliation_guard BEFORE INSERT OR UPDATE ON cms_staffaffiliation FOR EACH ROW EXECUTE FUNCTION cms_staff_affiliation_guard();
CREATE FUNCTION cms_staff_affiliation_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'STAFF_AFFILIATION_CREATED' WHEN 'DELETE' THEN 'STAFF_AFFILIATION_DELETED' ELSE 'STAFF_AFFILIATION_UPDATED' END,'cms.staff_affiliation',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER staff_affiliation_audit AFTER INSERT OR UPDATE OR DELETE ON cms_staffaffiliation FOR EACH ROW EXECUTE FUNCTION cms_staff_affiliation_audit();
""",
            r"""
DROP TRIGGER IF EXISTS staff_affiliation_audit ON cms_staffaffiliation;
DROP FUNCTION IF EXISTS cms_staff_affiliation_audit();
DROP TRIGGER IF EXISTS staff_affiliation_guard ON cms_staffaffiliation;
DROP FUNCTION IF EXISTS cms_staff_affiliation_guard();
""",
        ),
    ]
