"""Add VacancyDocumentAttachment referencing existing CMS Documents with version policy and ordering."""
import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("sites", "0033_job_notice_board_module"),
        ("cms", "0071_vacancy_lifecycle_and_deadlines_audit"),
    ]

    operations = [
        migrations.CreateModel(
            name="VacancyDocumentAttachment",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("document_id_snapshot", models.UUIDField(blank=True, editable=False, null=True)),
                ("title", models.CharField(blank=True, default="", max_length=255)),
                (
                    "document_type",
                    models.CharField(
                        choices=[
                            ("OFFICIAL_NOTICE", "Official Vacancy Notice"),
                            ("JOB_DESCRIPTION", "Job Description / TOR"),
                            ("APPLICATION_FORM", "Official Application Form"),
                            ("ELIGIBILITY_CRITERIA", "Eligibility & Requirements"),
                            ("ADDENDUM", "Addendum / Amendment"),
                            ("OTHER", "Supporting Document"),
                        ],
                        default="OFFICIAL_NOTICE",
                        max_length=32,
                    ),
                ),
                ("position", models.PositiveIntegerField(default=0)),
                (
                    "version_policy",
                    models.CharField(
                        choices=[
                            ("PINNED", "Pin attached version"),
                            ("LATEST", "Follow latest published version"),
                        ],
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
                        related_name="vacancy_attachments",
                        to="cms.document",
                    ),
                ),
                (
                    "site",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="vacancy_document_attachments",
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
                        related_name="document_attachments",
                        to="cms.vacancy",
                    ),
                ),
            ],
            options={
                "ordering": ("position", "created_at", "id"),
                "indexes": [
                    models.Index(fields=["vacancy", "position"], name="cms_vacdoc_vac_pos"),
                    models.Index(fields=["site", "vacancy"], name="cms_vacdoc_site_vac"),
                ],
                "constraints": [
                    models.UniqueConstraint(
                        condition=models.Q(("document__isnull", False)),
                        fields=("vacancy", "document"),
                        name="cms_vacdoc_vac_doc_uniq",
                    ),
                ],
            },
        ),
    ]
