"""Create Site-owned Job Vacancy and immutable VacancyRevision tables with guards and audit triggers."""
import uuid

import django.db.models.deletion
import django.db.models.functions.text
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0067_staff_loop_grid_source"),
        ("organizations", "0001_initial"),
        ("sites", "0033_job_notice_board_module"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="Vacancy",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                (
                    "reference_number",
                    models.CharField(
                        help_text="Vacancy reference code. Unique case-insensitively within the owning Site.",
                        max_length=80,
                    ),
                ),
                ("title", models.CharField(max_length=255)),
                ("slug", models.SlugField(max_length=255)),
                ("summary", models.CharField(blank=True, default="", max_length=600)),
                ("description", models.TextField(blank=True, default="")),
                ("duties", models.TextField(blank=True, default="")),
                ("requirements", models.TextField(blank=True, default="")),
                ("positions_count", models.PositiveIntegerField(default=1)),
                ("location", models.CharField(blank=True, default="", max_length=255)),
                (
                    "employment_category",
                    models.CharField(
                        choices=[
                            ("ACADEMIC", "Academic"),
                            ("ADMINISTRATIVE", "Administrative"),
                            ("TECHNICAL", "Technical"),
                            ("RESEARCH", "Research"),
                            ("CLINICAL", "Clinical"),
                            ("SUPPORT", "Support"),
                            ("OTHER", "Other"),
                        ],
                        default="ACADEMIC",
                        max_length=32,
                    ),
                ),
                (
                    "employment_type",
                    models.CharField(
                        choices=[
                            ("FULL_TIME", "Full-time"),
                            ("PART_TIME", "Part-time"),
                            ("CONTRACT", "Contract"),
                            ("TEMPORARY", "Temporary"),
                            ("VISITING", "Visiting"),
                            ("INTERNSHIP", "Internship"),
                            ("OTHER", "Other"),
                        ],
                        default="FULL_TIME",
                        max_length=32,
                    ),
                ),
                ("opens_at", models.DateTimeField(blank=True, null=True)),
                ("closes_at", models.DateTimeField(blank=True, null=True)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("DRAFT", "Draft"),
                            ("PUBLISHED", "Published"),
                            ("CLOSED", "Closed"),
                            ("ARCHIVED", "Archived"),
                        ],
                        default="DRAFT",
                        max_length=16,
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
                    "duplicated_from",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="duplicates",
                        to="cms.vacancy",
                    ),
                ),
                (
                    "organization",
                    models.ForeignKey(
                        help_text="Hiring Organization unit within the owning Site's subtree.",
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="vacancies",
                        to="organizations.organizationunit",
                    ),
                ),
                (
                    "site",
                    models.ForeignKey(
                        help_text="Owning Site. Immutable after creation.",
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="vacancies",
                        to="sites.site",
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
            options={
                "ordering": ("-updated_at", "id"),
            },
        ),
        migrations.CreateModel(
            name="VacancyRevision",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("version", models.PositiveIntegerField()),
                (
                    "event_type",
                    models.CharField(
                        choices=[
                            ("CREATED", "Created"),
                            ("UPDATED", "Updated"),
                            ("DUPLICATED", "Duplicated"),
                            ("PUBLISHED", "Published"),
                            ("UNPUBLISHED", "Unpublished"),
                            ("ARCHIVED", "Archived"),
                            ("RESTORED", "Restored"),
                        ],
                        max_length=32,
                    ),
                ),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("DRAFT", "Draft"),
                            ("PUBLISHED", "Published"),
                            ("CLOSED", "Closed"),
                            ("ARCHIVED", "Archived"),
                        ],
                        max_length=16,
                    ),
                ),
                ("changed_fields", models.JSONField(blank=True, default=list)),
                ("snapshot", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "actor",
                    models.ForeignKey(
                        editable=False,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="+",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "site",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="vacancy_revisions",
                        to="sites.site",
                    ),
                ),
                (
                    "vacancy",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="revisions",
                        to="cms.vacancy",
                    ),
                ),
            ],
            options={
                "ordering": ("-version", "-created_at", "id"),
            },
        ),
        migrations.AddConstraint(
            model_name="vacancy",
            constraint=models.UniqueConstraint(
                django.db.models.functions.text.Lower("reference_number"),
                models.F("site"),
                name="cms_vacancy_site_ref_ci_uniq",
            ),
        ),
        migrations.AddConstraint(
            model_name="vacancy",
            constraint=models.UniqueConstraint(
                fields=("site", "slug"),
                name="cms_vacancy_site_slug_uniq",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(fields=("site", "status", "closes_at"), name="cms_vac_site_status_close"),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(fields=("site", "organization", "status"), name="cms_vac_site_org_status"),
        ),
        migrations.AddIndex(
            model_name="vacancyrevision",
            index=models.Index(fields=("vacancy", "-version"), name="cms_vacrev_vac_ver"),
        ),
        migrations.AddIndex(
            model_name="vacancyrevision",
            index=models.Index(fields=("site", "-created_at"), name="cms_vacrev_site_created"),
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION cms_vacancy_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'Vacancy ID is immutable.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_id_immutable'; END IF;
  IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN RAISE EXCEPTION 'Vacancy Site ownership is immutable.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_site_immutable'; END IF;
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Vacancy version is server managed.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_version_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF btrim(COALESCE(NEW.title,''))='' THEN RAISE EXCEPTION 'Vacancy title is required.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_title_required'; END IF;
 IF btrim(COALESCE(NEW.reference_number,''))='' THEN RAISE EXCEPTION 'Vacancy reference number is required.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_reference_required'; END IF;
 IF NEW.slug='' OR NOT (NEW.slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$') THEN RAISE EXCEPTION 'Invalid vacancy slug.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_slug_valid'; END IF;
 IF NEW.positions_count < 0 THEN RAISE EXCEPTION 'Vacancy positions count must be nonnegative.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_positions_nonnegative'; END IF;
 IF NEW.opens_at IS NOT NULL AND NEW.closes_at IS NOT NULL AND NEW.closes_at < NEW.opens_at THEN RAISE EXCEPTION 'Vacancy closing date must be on or after opening date.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_dates_order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cms_vacancy_guard BEFORE INSERT OR UPDATE ON cms_vacancy FOR EACH ROW EXECUTE FUNCTION cms_vacancy_guard();

CREATE FUNCTION cms_vacancy_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(
  CASE TG_OP WHEN 'INSERT' THEN 'VACANCY_CREATED' WHEN 'DELETE' THEN 'VACANCY_DELETED' ELSE 'VACANCY_UPDATED' END,
  'cms.vacancy',
  identifier,
  previous,
  current_value,
  '["vacancy"]'::jsonb
 );
 RETURN NULL;
END $$;
CREATE TRIGGER cms_vacancy_audit AFTER INSERT OR UPDATE OR DELETE ON cms_vacancy FOR EACH ROW EXECUTE FUNCTION cms_vacancy_audit();

CREATE FUNCTION cms_vacancy_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Vacancy revision history is immutable.' USING ERRCODE='23514',CONSTRAINT='cms_vacancy_revision_immutable';
END $$;
CREATE TRIGGER cms_vacancy_revision_immutable BEFORE UPDATE OR DELETE ON cms_vacancyrevision FOR EACH ROW EXECUTE FUNCTION cms_vacancy_revision_immutable();
""",
            r"""
DROP TRIGGER IF EXISTS cms_vacancy_revision_immutable ON cms_vacancyrevision;
DROP FUNCTION IF EXISTS cms_vacancy_revision_immutable();
DROP TRIGGER IF EXISTS cms_vacancy_audit ON cms_vacancy;
DROP FUNCTION IF EXISTS cms_vacancy_audit();
DROP TRIGGER IF EXISTS cms_vacancy_guard ON cms_vacancy;
DROP FUNCTION IF EXISTS cms_vacancy_guard();
""",
        ),
    ]
