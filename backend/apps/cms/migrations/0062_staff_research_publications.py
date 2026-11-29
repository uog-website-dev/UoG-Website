"""Staff research keywords, publications, associations and research links."""
import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0061_staff_credentials_biography"),
        ("sites", "0024_staff_directory_module"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="staffprofile",
            name="orcid",
            field=models.CharField(blank=True, default="", max_length=19),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="google_scholar_url",
            field=models.CharField(blank=True, default="", max_length=2048),
        ),
        migrations.AddField(
            model_name="staffprofile",
            name="research_url",
            field=models.CharField(blank=True, default="", max_length=2048),
        ),
        migrations.CreateModel(
            name="StaffResearchKeyword",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("label", models.CharField(max_length=120)),
                ("normalized", models.CharField(max_length=120, unique=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={"ordering": ("label", "id")},
        ),
        migrations.CreateModel(
            name="StaffPublication",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("title", models.CharField(max_length=500)),
                ("authors", models.CharField(blank=True, default="", max_length=1000)),
                ("year", models.PositiveSmallIntegerField(blank=True, null=True)),
                ("venue", models.CharField(blank=True, default="", max_length=500)),
                ("doi", models.CharField(blank=True, default="", max_length=255)),
                ("doi_normalized", models.CharField(blank=True, default="", max_length=255)),
                ("url", models.CharField(blank=True, default="", max_length=2048)),
                ("publication_type", models.CharField(
                    choices=[
                        ("JOURNAL", "Journal article"),
                        ("CONFERENCE", "Conference paper"),
                        ("BOOK", "Book"),
                        ("CHAPTER", "Book chapter"),
                        ("REPORT", "Report"),
                        ("THESIS", "Thesis"),
                        ("PREPRINT", "Preprint"),
                        ("OTHER", "Other"),
                    ],
                    default="OTHER",
                    max_length=32,
                )),
                ("description", models.TextField(blank=True, default="")),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("home_site", models.ForeignKey(help_text="Site that created/stewards this publication record.", on_delete=django.db.models.deletion.PROTECT, related_name="staff_publications", to="sites.site")),
                ("updated_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("-year", "title", "id")},
        ),
        migrations.CreateModel(
            name="StaffProfileKeyword",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("keyword", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="profile_links", to="cms.staffresearchkeyword")),
                ("staff_profile", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="keyword_links", to="cms.staffprofile")),
            ],
            options={"ordering": ("sort_order", "id")},
        ),
        migrations.CreateModel(
            name="StaffPublicationAssociation",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("publication", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="staff_links", to="cms.staffpublication")),
                ("staff_profile", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="publication_links", to="cms.staffprofile")),
                ("updated_by", models.ForeignKey(editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("sort_order", "id")},
        ),
        migrations.AddIndex(model_name="staffpublication", index=models.Index(fields=["home_site", "year"], name="staff_pub_site_year")),
        migrations.AddIndex(model_name="staffpublication", index=models.Index(fields=["doi_normalized"], name="staff_pub_doi_norm")),
        migrations.AddIndex(model_name="staffprofilekeyword", index=models.Index(fields=["staff_profile", "sort_order"], name="staff_kw_profile_order")),
        migrations.AddIndex(model_name="staffpublicationassociation", index=models.Index(fields=["staff_profile", "sort_order"], name="staff_pub_assoc_order")),
        migrations.AddConstraint(
            model_name="staffprofilekeyword",
            constraint=models.UniqueConstraint(fields=("staff_profile", "keyword"), name="staff_profile_keyword_uniq"),
        ),
        migrations.AddConstraint(
            model_name="staffpublicationassociation",
            constraint=models.UniqueConstraint(fields=("staff_profile", "publication"), name="staff_publication_assoc_uniq"),
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION cms_staff_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Staff publication version is server managed.' USING ERRCODE='23514',CONSTRAINT='staff_publication_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staff_publication_guard BEFORE INSERT OR UPDATE ON cms_staffpublication FOR EACH ROW EXECUTE FUNCTION cms_staff_publication_guard();
CREATE FUNCTION cms_staff_publication_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'STAFF_PUBLICATION_CREATED' WHEN 'DELETE' THEN 'STAFF_PUBLICATION_DELETED' ELSE 'STAFF_PUBLICATION_UPDATED' END,'cms.staff_publication',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER staff_publication_audit AFTER INSERT OR UPDATE OR DELETE ON cms_staffpublication FOR EACH ROW EXECUTE FUNCTION cms_staff_publication_audit();

CREATE FUNCTION cms_staff_publication_assoc_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Staff publication association version is server managed.' USING ERRCODE='23514',CONSTRAINT='staff_pub_assoc_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER staff_publication_assoc_guard BEFORE INSERT OR UPDATE ON cms_staffpublicationassociation FOR EACH ROW EXECUTE FUNCTION cms_staff_publication_assoc_guard();
CREATE FUNCTION cms_staff_publication_assoc_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(CASE TG_OP WHEN 'INSERT' THEN 'STAFF_PUBLICATION_ASSOCIATED' WHEN 'DELETE' THEN 'STAFF_PUBLICATION_DISASSOCIATED' ELSE 'STAFF_PUBLICATION_ASSOCIATION_UPDATED' END,'cms.staff_publication_association',identifier,previous,current_value,'["settings"]'::jsonb);
 RETURN NULL;
END $$;
CREATE TRIGGER staff_publication_assoc_audit AFTER INSERT OR UPDATE OR DELETE ON cms_staffpublicationassociation FOR EACH ROW EXECUTE FUNCTION cms_staff_publication_assoc_audit();
""",
            r"""
DROP TRIGGER IF EXISTS staff_publication_assoc_audit ON cms_staffpublicationassociation;
DROP FUNCTION IF EXISTS cms_staff_publication_assoc_audit();
DROP TRIGGER IF EXISTS staff_publication_assoc_guard ON cms_staffpublicationassociation;
DROP FUNCTION IF EXISTS cms_staff_publication_assoc_guard();
DROP TRIGGER IF EXISTS staff_publication_audit ON cms_staffpublication;
DROP FUNCTION IF EXISTS cms_staff_publication_audit();
DROP TRIGGER IF EXISTS staff_publication_guard ON cms_staffpublication;
DROP FUNCTION IF EXISTS cms_staff_publication_guard();
""",
        ),
    ]
