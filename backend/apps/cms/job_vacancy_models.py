"""Structured Job Vacancy notices, employment attributes, application config, lifecycle and immutable history.

Vacancies are owned by exactly one Site and assigned to an Organization unit
inside that Site's allowed Organization subtree. Site-scoped categories reuse
``apps.api.models.Category`` with ``kind=Category.Kind.JOBS``.
Editorial status (DRAFT, PUBLISHED, ARCHIVED) is separated from derived
application status (UPCOMING, OPEN, CLOSED, CANCELLED).
This platform publishes vacancy notices and optional external apply links only;
it never collects applications, CVs, or applicant personal data.
"""
from __future__ import annotations

import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.functions import Lower


class VacancyStatus(models.TextChoices):
    """Editorial publication status (DRAFT, PUBLISHED, ARCHIVED).

    CLOSED/CANCELLED remain in choices for backward migration safety, while
    active lifecycle overrides are stored in ``lifecycle_override`` so editorial
    publication state stays cleanly separated from derived application status.
    """

    DRAFT = "DRAFT", "Draft"
    PUBLISHED = "PUBLISHED", "Published"
    CLOSED = "CLOSED", "Closed"
    CANCELLED = "CANCELLED", "Cancelled"
    ARCHIVED = "ARCHIVED", "Archived"


class VacancyLifecycleOverride(models.TextChoices):
    NONE = "", "Date-derived"
    CLOSED = "CLOSED", "Manually closed"
    CANCELLED = "CANCELLED", "Explicitly cancelled"


class VacancyApplicationMode(models.TextChoices):
    INSTRUCTIONS_ONLY = "INSTRUCTIONS_ONLY", "Instructions only"
    EXTERNAL_LINK_ONLY = "EXTERNAL_LINK_ONLY", "External link only"
    BOTH = "BOTH", "Instructions and external link"


class VacancyEmploymentCategory(models.TextChoices):
    ACADEMIC = "ACADEMIC", "Academic"
    ADMINISTRATIVE = "ADMINISTRATIVE", "Administrative"
    TECHNICAL = "TECHNICAL", "Technical"
    RESEARCH = "RESEARCH", "Research"
    CLINICAL = "CLINICAL", "Clinical"
    SUPPORT = "SUPPORT", "Support"
    OTHER = "OTHER", "Other"


class VacancyEmploymentType(models.TextChoices):
    FULL_TIME = "FULL_TIME", "Full-time"
    PART_TIME = "PART_TIME", "Part-time"
    CONTRACT = "CONTRACT", "Contract"
    TEMPORARY = "TEMPORARY", "Temporary"
    VISITING = "VISITING", "Visiting"
    INTERNSHIP = "INTERNSHIP", "Internship"
    OTHER = "OTHER", "Other"


class VacancyWorkplaceMode(models.TextChoices):
    ON_SITE = "ON_SITE", "On-site"
    HYBRID = "HYBRID", "Hybrid"
    REMOTE = "REMOTE", "Remote"


class VacancyExperienceLevel(models.TextChoices):
    UNSPECIFIED = "", "Not specified"
    ENTRY = "ENTRY", "Entry level"
    MID = "MID", "Mid level"
    SENIOR = "SENIOR", "Senior level"
    LEAD = "LEAD", "Lead / Principal"
    EXECUTIVE = "EXECUTIVE", "Executive"
    ACADEMIC_RANK = "ACADEMIC_RANK", "Academic rank"


class VacancySalaryDisclosure(models.TextChoices):
    NOT_DISCLOSED = "NOT_DISCLOSED", "Not disclosed"
    RANGE = "RANGE", "Salary range"
    FIXED = "FIXED", "Fixed amount"
    NEGOTIABLE = "NEGOTIABLE", "Negotiable"
    INSTITUTIONAL_SCALE = "INSTITUTIONAL_SCALE", "Institutional scale"


class VacancySalaryPeriod(models.TextChoices):
    MONTHLY = "MONTHLY", "Monthly"
    ANNUAL = "ANNUAL", "Annual"
    HOURLY = "HOURLY", "Hourly"
    CONTRACT = "CONTRACT", "Per contract"


class VacancyRevisionEvent(models.TextChoices):
    CREATED = "CREATED", "Created"
    UPDATED = "UPDATED", "Updated"
    DEADLINE_AMENDED = "DEADLINE_AMENDED", "Deadline amended"
    DUPLICATED = "DUPLICATED", "Duplicated"
    PUBLISHED = "PUBLISHED", "Published"
    UNPUBLISHED = "UNPUBLISHED", "Unpublished"
    CLOSED = "CLOSED", "Closed"
    CANCELLED = "CANCELLED", "Cancelled"
    REOPENED = "REOPENED", "Reopened"
    ARCHIVED = "ARCHIVED", "Archived"
    RESTORED = "RESTORED", "Restored"


VACANCY_MATERIAL_FIELDS = (
    "organization_id",
    "reference_number",
    "title",
    "slug",
    "summary",
    "description",
    "duties",
    "requirements",
    "positions_count",
    "location",
    "workplace_mode",
    "employment_category",
    "employment_type",
    "experience_level",
    "experience_years_min",
    "experience_years_max",
    "salary_disclosure",
    "salary_min",
    "salary_max",
    "salary_currency",
    "salary_period",
    "salary_note",
    "application_mode",
    "application_instructions",
    "application_contact",
    "external_apply_url",
    "external_apply_label",
    "application_timezone",
    "opens_at",
    "closes_at",
    "scheduled_publish_at",
    "lifecycle_override",
    "lifecycle_reason",
    "status",
)


class Vacancy(models.Model):
    """One Site-owned structured job vacancy notice."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancies",
        help_text="Owning Site. Immutable after creation.",
    )
    organization = models.ForeignKey(
        "organizations.OrganizationUnit",
        on_delete=models.PROTECT,
        related_name="vacancies",
        help_text="Hiring Organization unit within the owning Site's subtree.",
    )
    categories = models.ManyToManyField(
        "api.Category",
        blank=True,
        related_name="vacancies",
        help_text="Site-scoped Job categories (api.Category with kind=JOBS).",
    )
    reference_number = models.CharField(
        max_length=80,
        help_text="Vacancy reference code. Unique case-insensitively within the owning Site.",
    )
    title = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255)
    summary = models.CharField(max_length=600, blank=True, default="")
    description = models.TextField(blank=True, default="")
    duties = models.TextField(blank=True, default="")
    requirements = models.TextField(blank=True, default="")
    is_featured = models.BooleanField(
        default=False,
        help_text="When true, vacancy may appear in Featured Jobs Loop Grid widgets.",
    )
    positions_count = models.PositiveIntegerField(default=1)
    location = models.CharField(max_length=255, blank=True, default="")
    workplace_mode = models.CharField(
        max_length=16,
        choices=VacancyWorkplaceMode.choices,
        default=VacancyWorkplaceMode.ON_SITE,
    )
    employment_category = models.CharField(
        max_length=32,
        choices=VacancyEmploymentCategory.choices,
        default=VacancyEmploymentCategory.ACADEMIC,
    )
    employment_type = models.CharField(
        max_length=32,
        choices=VacancyEmploymentType.choices,
        default=VacancyEmploymentType.FULL_TIME,
    )
    experience_level = models.CharField(
        max_length=32,
        choices=VacancyExperienceLevel.choices,
        blank=True,
        default="",
    )
    experience_years_min = models.PositiveIntegerField(null=True, blank=True)
    experience_years_max = models.PositiveIntegerField(null=True, blank=True)
    salary_disclosure = models.CharField(
        max_length=20,
        choices=VacancySalaryDisclosure.choices,
        default=VacancySalaryDisclosure.NOT_DISCLOSED,
    )
    salary_min = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    salary_max = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    salary_currency = models.CharField(max_length=8, blank=True, default="ETB")
    salary_period = models.CharField(
        max_length=16,
        choices=VacancySalaryPeriod.choices,
        blank=True,
        default=VacancySalaryPeriod.MONTHLY,
    )
    salary_note = models.CharField(max_length=160, blank=True, default="")
    application_mode = models.CharField(
        max_length=24,
        choices=VacancyApplicationMode.choices,
        default=VacancyApplicationMode.INSTRUCTIONS_ONLY,
    )
    application_instructions = models.TextField(blank=True, default="")
    application_contact = models.CharField(max_length=400, blank=True, default="")
    external_apply_url = models.CharField(max_length=2048, blank=True, default="")
    external_apply_label = models.CharField(max_length=120, blank=True, default="")
    application_timezone = models.CharField(
        max_length=64,
        blank=True,
        default="",
        help_text="Optional IANA timezone override; blank inherits the Site Job Notice Board timezone.",
    )
    opens_at = models.DateTimeField(null=True, blank=True)
    closes_at = models.DateTimeField(null=True, blank=True)
    original_closes_at = models.DateTimeField(
        null=True,
        blank=True,
        editable=False,
        help_text="Original closing deadline captured on first publication and preserved across amendments.",
    )
    deadline_amended_count = models.PositiveIntegerField(default=0)
    scheduled_publish_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text="Optional scheduled public visibility instant for published notices.",
    )
    status = models.CharField(
        max_length=16,
        choices=VacancyStatus.choices,
        default=VacancyStatus.DRAFT,
    )
    lifecycle_override = models.CharField(
        max_length=16,
        choices=VacancyLifecycleOverride.choices,
        blank=True,
        default=VacancyLifecycleOverride.NONE,
        help_text="Manual CLOSED or CANCELLED override independent of editorial status.",
    )
    lifecycle_reason = models.CharField(max_length=500, blank=True, default="")
    closed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    duplicated_from = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="duplicates",
    )
    title_sort_key = models.CharField(
        max_length=500,
        blank=True,
        default="",
        editable=False,
        help_text="Normalized public title for locale-aware alphabetical browsing.",
    )
    title_letter = models.CharField(
        max_length=1,
        blank=True,
        default="",
        editable=False,
        db_index=True,
        help_text="Latin A–Z initial after title normalization; blank for Other (non-Latin/numeral).",
    )
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at", "id")
        constraints = [
            models.UniqueConstraint(
                Lower("reference_number"),
                "site",
                name="cms_vacancy_site_ref_ci_uniq",
            ),
            models.UniqueConstraint(
                fields=("site", "slug"),
                name="cms_vacancy_site_slug_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("site", "status", "closes_at"), name="cms_vac_site_status_close"),
            models.Index(fields=("site", "organization", "status"), name="cms_vac_site_org_status"),
            models.Index(fields=("site", "status", "published_at"), name="cms_vac_site_stat_pub"),
            models.Index(fields=("site", "status", "employment_type"), name="cms_vac_site_stat_emp"),
            models.Index(
                fields=("site", "status", "opens_at", "closes_at"),
                name="cms_vac_site_stat_win",
            ),
            models.Index(
                fields=("organization", "status", "closes_at"),
                name="cms_vac_org_stat_close",
            ),
            models.Index(
                fields=("site", "status", "title_letter", "title_sort_key"),
                name="cms_vac_site_letter_sort",
            ),
            models.Index(
                fields=("title_sort_key", "id"),
                name="cms_vac_title_sort_key",
            ),
            models.Index(
                fields=("site", "status", "is_featured", "published_at"),
                name="cms_vac_site_featured",
            ),
        ]

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._original_site_id = instance.site_id
        return instance

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.cms.job_vacancy_alphabet import vacancy_title_keys
        from apps.organizations.hierarchy_lock import hierarchy_write

        self.title_sort_key, self.title_letter = vacancy_title_keys(self.title or "")
        with hierarchy_write(), database_audit_context():
            if (
                not self._state.adding
                and getattr(self, "_original_site_id", self.site_id) != self.site_id
            ):
                raise ValidationError({"site": ["Vacancy Site ownership is immutable."]})
            super().save(*args, **kwargs)
            self.refresh_from_db(fields=["version"])

    def __str__(self) -> str:
        return f"{self.reference_number} — {self.title}"


class VacancyRevision(models.Model):
    """Append-only immutable history of material Vacancy edits, deadline amendments and lifecycle events."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    vacancy = models.ForeignKey(
        Vacancy,
        on_delete=models.CASCADE,
        related_name="revisions",
    )
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancy_revisions",
    )
    version = models.PositiveIntegerField()
    event_type = models.CharField(
        max_length=32,
        choices=VacancyRevisionEvent.choices,
    )
    status = models.CharField(
        max_length=16,
        choices=VacancyStatus.choices,
    )
    reason = models.CharField(max_length=500, blank=True, default="")
    changed_fields = models.JSONField(default=list, blank=True)
    snapshot = models.JSONField(default=dict, blank=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-version", "-created_at", "id")
        indexes = [
            models.Index(fields=("vacancy", "-version"), name="cms_vacrev_vac_ver"),
            models.Index(fields=("site", "-created_at"), name="cms_vacrev_site_created"),
        ]

    def __str__(self) -> str:
        return f"{self.vacancy_id} v{self.version} ({self.event_type})"


class VacancyDocumentType(models.TextChoices):
    OFFICIAL_NOTICE = "OFFICIAL_NOTICE", "Official Vacancy Notice"
    JOB_DESCRIPTION = "JOB_DESCRIPTION", "Job Description / TOR"
    APPLICATION_FORM = "APPLICATION_FORM", "Official Application Form"
    ELIGIBILITY_CRITERIA = "ELIGIBILITY_CRITERIA", "Eligibility & Requirements"
    ADDENDUM = "ADDENDUM", "Addendum / Amendment"
    OTHER = "OTHER", "Supporting Document"


class VacancyDocumentVersionPolicy(models.TextChoices):
    PINNED = "PINNED", "Pin attached version"
    LATEST = "LATEST", "Follow latest published version"


class VacancyDocumentAttachment(models.Model):
    """Reference linking a Vacancy to an approved CMS Document without duplicating blobs.

    Unlinking deletes only this reference row and never deletes the shared Document
    or underlying MediaAsset. If the referenced Document is later removed or becomes
    unavailable, ``document`` falls back to NULL so the Vacancy page fails gracefully.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancy_document_attachments",
    )
    vacancy = models.ForeignKey(
        Vacancy,
        on_delete=models.CASCADE,
        related_name="document_attachments",
    )
    document = models.ForeignKey(
        "cms.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="vacancy_attachments",
    )
    document_id_snapshot = models.UUIDField(null=True, blank=True, editable=False)
    title = models.CharField(max_length=255, blank=True, default="")
    document_type = models.CharField(
        max_length=32,
        choices=VacancyDocumentType.choices,
        default=VacancyDocumentType.OFFICIAL_NOTICE,
    )
    position = models.PositiveIntegerField(default=0)
    version_policy = models.CharField(
        max_length=16,
        choices=VacancyDocumentVersionPolicy.choices,
        default=VacancyDocumentVersionPolicy.PINNED,
    )
    pinned_revision_number = models.PositiveIntegerField(null=True, blank=True)
    pinned_version_label = models.CharField(max_length=40, blank=True, default="")
    pinned_file_reference = models.CharField(max_length=512, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("position", "created_at", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("vacancy", "document"),
                condition=models.Q(document__isnull=False),
                name="cms_vacdoc_vac_doc_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("vacancy", "position"), name="cms_vacdoc_vac_pos"),
            models.Index(fields=("site", "vacancy"), name="cms_vacdoc_site_vac"),
        ]

    def __str__(self) -> str:
        return f"{self.vacancy_id} -> {self.document_id or self.document_id_snapshot}"


class VacancyNoticeCategory(models.TextChoices):
    SHORTLIST = "SHORTLIST", "Shortlist"
    EXAM = "EXAM", "Exam"
    INTERVIEW = "INTERVIEW", "Interview"
    RESULT = "RESULT", "Result"
    OTHER = "OTHER", "Other"


class VacancyNoticeStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PUBLISHED = "PUBLISHED", "Published"
    WITHDRAWN = "WITHDRAWN", "Withdrawn"


class VacancyNoticeRevisionEvent(models.TextChoices):
    CREATED = "CREATED", "Created"
    UPDATED = "UPDATED", "Updated"
    PUBLISHED = "PUBLISHED", "Published"
    WITHDRAWN = "WITHDRAWN", "Withdrawn"
    REORDERED = "REORDERED", "Reordered"
    DOCUMENTS_UPDATED = "DOCUMENTS_UPDATED", "Documents updated"


class VacancyNotice(models.Model):
    """Official HR-approved follow-up notice published independently against a Vacancy."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancy_notices",
    )
    vacancy = models.ForeignKey(
        Vacancy,
        on_delete=models.CASCADE,
        related_name="notices",
    )
    title = models.CharField(max_length=255)
    category = models.CharField(
        max_length=32,
        choices=VacancyNoticeCategory.choices,
        default=VacancyNoticeCategory.OTHER,
    )
    body = models.TextField(blank=True, default="")
    status = models.CharField(
        max_length=16,
        choices=VacancyNoticeStatus.choices,
        default=VacancyNoticeStatus.DRAFT,
    )
    display_order = models.PositiveIntegerField(default=0)
    hr_approval_confirmed = models.BooleanField(default=False)
    hr_approval_confirmed_at = models.DateTimeField(null=True, blank=True)
    hr_approval_confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    published_at = models.DateTimeField(null=True, blank=True)
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    withdrawal_reason = models.CharField(max_length=500, blank=True, default="")
    version = models.PositiveIntegerField(default=1, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "published_at", "created_at", "id")
        indexes = [
            models.Index(
                fields=("vacancy", "status", "display_order", "published_at"),
                name="cms_vacnot_vac_stat_ord_pub",
            ),
            models.Index(
                fields=("site", "status", "published_at"),
                name="cms_vacnot_site_stat_pub",
            ),
        ]

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        if "site_id" in instance.__dict__:
            instance._original_site_id = instance.__dict__["site_id"]
        if "vacancy_id" in instance.__dict__:
            instance._original_vacancy_id = instance.__dict__["vacancy_id"]
        return instance

    def save(self, *args, **kwargs):
        from apps.audit.context import database_audit_context
        from apps.organizations.hierarchy_lock import hierarchy_write

        with hierarchy_write(), database_audit_context():
            if not self._state.adding:
                if getattr(self, "_original_site_id", self.site_id) != self.site_id:
                    raise ValidationError({"site": ["Notice Site ownership is immutable."]})
                if getattr(self, "_original_vacancy_id", self.vacancy_id) != self.vacancy_id:
                    raise ValidationError({"vacancy": ["Notice parent vacancy is immutable."]})
            super().save(*args, **kwargs)
            self._original_site_id = self.site_id
            self._original_vacancy_id = self.vacancy_id
            self.refresh_from_db(fields=["version"])

    def __str__(self) -> str:
        return f"{self.category}: {self.title}"


class VacancyNoticeDocument(models.Model):
    """Document Library reference attached to a Vacancy follow-up Notice."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancy_notice_documents",
    )
    notice = models.ForeignKey(
        VacancyNotice,
        on_delete=models.CASCADE,
        related_name="document_attachments",
    )
    document = models.ForeignKey(
        "cms.Document",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="vacancy_notice_attachments",
    )
    document_id_snapshot = models.UUIDField(null=True, blank=True, editable=False)
    title = models.CharField(max_length=255, blank=True, default="")
    position = models.PositiveIntegerField(default=0)
    version_policy = models.CharField(
        max_length=16,
        choices=VacancyDocumentVersionPolicy.choices,
        default=VacancyDocumentVersionPolicy.PINNED,
    )
    pinned_revision_number = models.PositiveIntegerField(null=True, blank=True)
    pinned_version_label = models.CharField(max_length=40, blank=True, default="")
    pinned_file_reference = models.CharField(max_length=512, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("position", "created_at", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("notice", "document"),
                condition=models.Q(document__isnull=False),
                name="cms_vacnotdoc_not_doc_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=("notice", "position"), name="cms_vacnotdoc_not_pos"),
            models.Index(fields=("site", "notice"), name="cms_vacnotdoc_site_not"),
        ]

    def __str__(self) -> str:
        return f"{self.notice_id} -> {self.document_id or self.document_id_snapshot}"


class VacancyNoticeRevision(models.Model):
    """Append-only immutable audit history for Vacancy follow-up Notices."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey(
        "sites.Site",
        on_delete=models.PROTECT,
        related_name="vacancy_notice_revisions",
    )
    vacancy = models.ForeignKey(
        Vacancy,
        on_delete=models.CASCADE,
        related_name="notice_revisions",
    )
    notice = models.ForeignKey(
        VacancyNotice,
        on_delete=models.CASCADE,
        related_name="revisions",
    )
    version = models.PositiveIntegerField()
    event_type = models.CharField(
        max_length=32,
        choices=VacancyNoticeRevisionEvent.choices,
    )
    status = models.CharField(
        max_length=16,
        choices=VacancyNoticeStatus.choices,
    )
    reason = models.CharField(max_length=500, blank=True, default="")
    changed_fields = models.JSONField(default=list)
    snapshot = models.JSONField(default=dict)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="+",
        editable=False,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-version", "id")
        indexes = [
            models.Index(fields=("notice", "-version"), name="cms_vacnotrev_not_ver"),
            models.Index(fields=("vacancy", "-created_at"), name="cms_vacnotrev_vac_created"),
            models.Index(fields=("site", "-created_at"), name="cms_vacnotrev_site_created"),
        ]

    def __str__(self) -> str:
        return f"{self.notice_id} v{self.version} ({self.event_type})"

