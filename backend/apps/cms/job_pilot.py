"""Realistic pilot Vacancy blueprints for Job Notice Board release validation (P0-JOB-014).

Seeds cover draft, upcoming, open, closed, cancelled, and archived notices on a Site.
Callers remain responsible for Site Admin authorization, module enablement, categories,
document/notice association, and publication.
"""
from __future__ import annotations

from datetime import timedelta
from typing import Any

from django.utils import timezone

from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyApplicationMode,
    VacancyEmploymentCategory,
    VacancyEmploymentType,
    VacancyLifecycleOverride,
    VacancyStatus,
    VacancyWorkplaceMode,
)

PILOT_SLUGS = (
    "pilot-vacancy-draft",
    "pilot-vacancy-upcoming",
    "pilot-vacancy-open",
    "pilot-vacancy-closed",
    "pilot-vacancy-cancelled",
    "pilot-vacancy-archived",
)

PILOT_REF_PREFIX = "UOG-PILOT"


def _base_fields(site, organization, *, actor=None) -> dict[str, Any]:
    return {
        "site": site,
        "organization": organization,
        "summary": "Pilot Job Notice Board vacancy for release validation.",
        "description": "<p>Representative vacancy description for pilot Colleges and University Main.</p>",
        "duties": "<ul><li>Deliver teaching and research duties</li></ul>",
        "requirements": "<p>Relevant postgraduate qualification and experience.</p>",
        "positions_count": 1,
        "location": "Gondar Campus",
        "workplace_mode": VacancyWorkplaceMode.ON_SITE,
        "employment_category": VacancyEmploymentCategory.ACADEMIC,
        "employment_type": VacancyEmploymentType.FULL_TIME,
        "application_mode": VacancyApplicationMode.BOTH,
        "application_instructions": "<p>Submit the official application form to the College HR office.</p>",
        "application_contact": "College HR Desk, Room 101",
        "external_apply_url": "https://careers.uog.edu.et/apply/pilot",
        "external_apply_label": "Apply on External Website",
        "created_by": actor,
        "updated_by": actor,
    }


def build_pilot_vacancies(
    site,
    organization,
    *,
    actor=None,
    now=None,
    ref_suffix: str = "",
) -> dict[str, Vacancy]:
    """Create the six lifecycle pilot vacancies for one Site.

    ``ref_suffix`` keeps reference numbers unique when seeding multiple Sites.
    """
    current = (now or timezone.now()).replace(microsecond=0)
    suffix = ref_suffix or str(site.pk)
    base = _base_fields(site, organization, actor=actor)
    rows: dict[str, Vacancy] = {}

    rows["draft"] = Vacancy.objects.create(
        **base,
        reference_number=f"{PILOT_REF_PREFIX}-DRAFT-{suffix}",
        title="Pilot Draft Lecturer",
        slug=PILOT_SLUGS[0],
        status=VacancyStatus.DRAFT,
        opens_at=current - timedelta(days=1),
        closes_at=current + timedelta(days=30),
    )

    rows["upcoming"] = Vacancy.objects.create(
        **base,
        reference_number=f"{PILOT_REF_PREFIX}-UP-{suffix}",
        title="Pilot Upcoming Researcher",
        slug=PILOT_SLUGS[1],
        status=VacancyStatus.PUBLISHED,
        published_at=current - timedelta(days=2),
        opens_at=current + timedelta(days=7),
        closes_at=current + timedelta(days=37),
        original_closes_at=current + timedelta(days=37),
        is_featured=True,
    )

    rows["open"] = Vacancy.objects.create(
        **base,
        reference_number=f"{PILOT_REF_PREFIX}-OPEN-{suffix}",
        title="Pilot Open Assistant Professor",
        slug=PILOT_SLUGS[2],
        status=VacancyStatus.PUBLISHED,
        published_at=current - timedelta(days=5),
        opens_at=current - timedelta(days=3),
        closes_at=current + timedelta(days=14),
        original_closes_at=current + timedelta(days=14),
        is_featured=True,
    )

    rows["closed"] = Vacancy.objects.create(
        **base,
        reference_number=f"{PILOT_REF_PREFIX}-CLOSED-{suffix}",
        title="Pilot Closed Lab Technician",
        slug=PILOT_SLUGS[3],
        status=VacancyStatus.PUBLISHED,
        published_at=current - timedelta(days=40),
        opens_at=current - timedelta(days=35),
        closes_at=current - timedelta(days=2),
        original_closes_at=current - timedelta(days=2),
        lifecycle_override=VacancyLifecycleOverride.CLOSED,
        lifecycle_reason="Pilot closed after deadline for release validation.",
        closed_at=current - timedelta(days=1),
    )

    rows["cancelled"] = Vacancy.objects.create(
        **base,
        reference_number=f"{PILOT_REF_PREFIX}-CANCEL-{suffix}",
        title="Pilot Cancelled Administrator",
        slug=PILOT_SLUGS[4],
        status=VacancyStatus.PUBLISHED,
        published_at=current - timedelta(days=10),
        opens_at=current - timedelta(days=8),
        closes_at=current + timedelta(days=20),
        original_closes_at=current + timedelta(days=20),
        lifecycle_override=VacancyLifecycleOverride.CANCELLED,
        lifecycle_reason="Pilot cancellation for release validation.",
        cancelled_at=current - timedelta(hours=12),
    )

    rows["archived"] = Vacancy.objects.create(
        **base,
        reference_number=f"{PILOT_REF_PREFIX}-ARCH-{suffix}",
        title="Pilot Archived Support Role",
        slug=PILOT_SLUGS[5],
        status=VacancyStatus.ARCHIVED,
        published_at=current - timedelta(days=90),
        opens_at=current - timedelta(days=80),
        closes_at=current - timedelta(days=60),
        original_closes_at=current - timedelta(days=60),
        archived_at=current - timedelta(days=30),
    )

    return rows
