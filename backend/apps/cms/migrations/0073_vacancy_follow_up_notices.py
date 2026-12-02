"""Add Vacancy follow-up Notice records, document attachments, immutable revision history, and DB guards."""
import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("sites", "0033_job_notice_board_module"),
        ("cms", "0072_vacancy_document_attachments"),
    ]

    operations = [
        migrations.CreateModel(
            name="VacancyNotice",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("title", models.CharField(max_length=255)),
                (
                    "category",
                    models.CharField(
                        choices=[
                            ("SHORTLIST", "Shortlist"),
                            ("EXAM", "Exam"),
                            ("INTERVIEW", "Interview"),
                            ("RESULT", "Result"),
                            ("OTHER", "Other"),
                        ],
                        default="OTHER",
                        max_length=32,
                    ),
                ),
                ("body", models.TextField(blank=True, default="")),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("DRAFT", "Draft"),
                            ("PUBLISHED", "Published"),
                            ("WITHDRAWN", "Withdrawn"),
                        ],
                        default="DRAFT",
                        max_length=16,
                    ),
                ),
                ("display_order", models.PositiveIntegerField(default=0)),
                ("hr_approval_confirmed", models.BooleanField(default=False)),
                ("hr_approval_confirmed_at", models.DateTimeField(blank=True, null=True)),
                ("published_at", models.DateTimeField(blank=True, null=True)),
                ("withdrawn_at", models.DateTimeField(blank=True, null=True)),
                ("withdrawal_reason", models.CharField(blank=True, default="", max_length=500)),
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
                    "hr_approval_confirmed_by",
                    models.ForeignKey(
                        blank=True,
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
                        related_name="vacancy_notices",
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
                (
                    "vacancy",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="notices",
                        to="cms.vacancy",
                    ),
                ),
            ],
            options={
                "ordering": ("display_order", "published_at", "created_at", "id"),
            },
        ),
        migrations.CreateModel(
            name="VacancyNoticeDocument",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("document_id_snapshot", models.UUIDField(blank=True, editable=False, null=True)),
                ("title", models.CharField(blank=True, default="", max_length=255)),
                ("position", models.PositiveIntegerField(default=0)),
                (
                    "version_policy",
                    models.CharField(
                        choices=[("PINNED", "Pinned version"), ("LATEST", "Always latest version")],
                        default="PINNED",
                        max_length=16,
                    ),
                ),
                ("pinned_revision_number", models.PositiveIntegerField(blank=True, null=True)),
                ("pinned_version_label", models.CharField(blank=True, default="", max_length=40)),
                ("pinned_file_reference", models.CharField(blank=True, default="", max_length=512)),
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
                    "document",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="vacancy_notice_attachments",
                        to="cms.document",
                    ),
                ),
                (
                    "notice",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="document_attachments",
                        to="cms.vacancynotice",
                    ),
                ),
                (
                    "site",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="vacancy_notice_documents",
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
                "ordering": ("position", "created_at", "id"),
            },
        ),
        migrations.CreateModel(
            name="VacancyNoticeRevision",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("version", models.PositiveIntegerField()),
                (
                    "event_type",
                    models.CharField(
                        choices=[
                            ("CREATED", "Created"),
                            ("UPDATED", "Updated"),
                            ("PUBLISHED", "Published"),
                            ("WITHDRAWN", "Withdrawn"),
                            ("REORDERED", "Reordered"),
                            ("DOCUMENTS_UPDATED", "Documents updated"),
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
                            ("WITHDRAWN", "Withdrawn"),
                        ],
                        max_length=16,
                    ),
                ),
                ("reason", models.CharField(blank=True, default="", max_length=500)),
                ("changed_fields", models.JSONField(default=list)),
                ("snapshot", models.JSONField(default=dict)),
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
                    "notice",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="revisions",
                        to="cms.vacancynotice",
                    ),
                ),
                (
                    "site",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="vacancy_notice_revisions",
                        to="sites.site",
                    ),
                ),
                (
                    "vacancy",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="notice_revisions",
                        to="cms.vacancy",
                    ),
                ),
            ],
            options={
                "ordering": ("-created_at", "-version", "id"),
            },
        ),
        migrations.AddIndex(
            model_name="vacancynotice",
            index=models.Index(
                fields=("vacancy", "status", "display_order", "published_at"),
                name="cms_vacnot_vac_stat_ord_pub",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancynotice",
            index=models.Index(
                fields=("site", "status", "published_at"),
                name="cms_vacnot_site_stat_pub",
            ),
        ),
        migrations.AddConstraint(
            model_name="vacancynoticedocument",
            constraint=models.UniqueConstraint(
                condition=models.Q(("document__isnull", False)),
                fields=("notice", "document"),
                name="cms_vacnotdoc_not_doc_uniq",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancynoticedocument",
            index=models.Index(fields=("notice", "position"), name="cms_vacnotdoc_not_pos"),
        ),
        migrations.AddIndex(
            model_name="vacancynoticedocument",
            index=models.Index(fields=("site", "notice"), name="cms_vacnotdoc_site_not"),
        ),
        migrations.AddIndex(
            model_name="vacancynoticerevision",
            index=models.Index(fields=("notice", "-version"), name="cms_vacnotrev_not_ver"),
        ),
        migrations.AddIndex(
            model_name="vacancynoticerevision",
            index=models.Index(fields=("vacancy", "-created_at"), name="cms_vacnotrev_vac_created"),
        ),
        migrations.AddIndex(
            model_name="vacancynoticerevision",
            index=models.Index(fields=("site", "-created_at"), name="cms_vacnotrev_site_created"),
        ),
        migrations.RunSQL(
            r"""
CREATE FUNCTION cms_vacancy_notice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'Notice ID is immutable.' USING ERRCODE='23514',CONSTRAINT='cms_vacnot_id_immutable'; END IF;
  IF NEW.site_id IS DISTINCT FROM OLD.site_id THEN RAISE EXCEPTION 'Notice Site ownership is immutable.' USING ERRCODE='23514',CONSTRAINT='cms_vacnot_site_immutable'; END IF;
  IF NEW.vacancy_id IS DISTINCT FROM OLD.vacancy_id THEN RAISE EXCEPTION 'Notice parent vacancy is immutable.' USING ERRCODE='23514',CONSTRAINT='cms_vacnot_vac_immutable'; END IF;
  IF NEW.version IS DISTINCT FROM OLD.version THEN RAISE EXCEPTION 'Notice version is server managed.' USING ERRCODE='23514',CONSTRAINT='cms_vacnot_ver_managed'; END IF;
  NEW.version:=OLD.version+1;
 ELSE NEW.version:=1; END IF;
 IF btrim(COALESCE(NEW.title,''))='' THEN RAISE EXCEPTION 'Notice title is required.' USING ERRCODE='23514',CONSTRAINT='cms_vacnot_title_required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cms_vacancy_notice_guard BEFORE INSERT OR UPDATE ON cms_vacancynotice FOR EACH ROW EXECUTE FUNCTION cms_vacancy_notice_guard();

CREATE FUNCTION cms_vacancy_notice_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; identifier text;
BEGIN
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD)-ARRAY['created_at','updated_at'];identifier:=OLD.id::text; END IF;
 IF TG_OP<>'DELETE' THEN current_value:=to_jsonb(NEW)-ARRAY['created_at','updated_at'];identifier:=NEW.id::text; END IF;
 PERFORM audit_record_event(
  CASE TG_OP WHEN 'INSERT' THEN 'VACANCY_NOTICE_CREATED' WHEN 'DELETE' THEN 'VACANCY_NOTICE_DELETED' ELSE 'VACANCY_NOTICE_UPDATED' END,
  'cms.vacancy_notice',
  identifier,
  previous,
  current_value,
  '["vacancy_notice"]'::jsonb
 );
 RETURN NULL;
END $$;
CREATE TRIGGER cms_vacancy_notice_audit AFTER INSERT OR UPDATE OR DELETE ON cms_vacancynotice FOR EACH ROW EXECUTE FUNCTION cms_vacancy_notice_audit();

CREATE FUNCTION cms_vacancy_notice_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Vacancy notice revision history is immutable.' USING ERRCODE='23514',CONSTRAINT='cms_vacnotrev_immutable';
END $$;
CREATE TRIGGER cms_vacancy_notice_revision_immutable BEFORE UPDATE OR DELETE ON cms_vacancynoticerevision FOR EACH ROW EXECUTE FUNCTION cms_vacancy_notice_revision_immutable();
""",
            r"""
DROP TRIGGER IF EXISTS cms_vacancy_notice_revision_immutable ON cms_vacancynoticerevision;
DROP FUNCTION IF EXISTS cms_vacancy_notice_revision_immutable();
DROP TRIGGER IF EXISTS cms_vacancy_notice_audit ON cms_vacancynotice;
DROP FUNCTION IF EXISTS cms_vacancy_notice_audit();
DROP TRIGGER IF EXISTS cms_vacancy_notice_guard ON cms_vacancynotice;
DROP FUNCTION IF EXISTS cms_vacancy_notice_guard();
""",
        ),
    ]
