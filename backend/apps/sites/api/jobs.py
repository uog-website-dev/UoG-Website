"""Job Notice Board settings serializers and envelopes."""
from rest_framework import serializers

from .serializers import StrictFields
from ..jobs import (
    get_job_notice_settings_payload,
    job_notice_settings_values,
    resolve_job_notice_organization_scope,
)
from ..models.job_notice_settings import (
    JobNoticeArchiveVisibility,
    JobNoticeSort,
    SiteJobNoticeSettings,
)
from ..selectors.modules import available_module_codes


class JobNoticeSettingsSerializer(StrictFields, serializers.Serializer):
    page_size = serializers.IntegerField(required=False, min_value=5, max_value=100)
    default_sort = serializers.ChoiceField(choices=JobNoticeSort.choices, required=False)
    archive_visibility = serializers.ChoiceField(
        choices=JobNoticeArchiveVisibility.choices, required=False
    )
    timezone = serializers.CharField(max_length=64, required=False)
    public_list_path = serializers.CharField(max_length=2048, required=False)
    public_aggregation_eligible = serializers.BooleanField(required=False)


class JobNoticeScopeSerializer(serializers.Serializer):
    organization_unit_id = serializers.IntegerField(allow_null=True)
    organization_ids = serializers.ListField(child=serializers.IntegerField())
    mode = serializers.CharField()
    aggregation_site_ids = serializers.ListField(child=serializers.IntegerField())
    aggregation_write_access = serializers.BooleanField()


class JobNoticeSettingsEnvelopeSerializer(serializers.Serializer):
    site = serializers.IntegerField()
    version = serializers.IntegerField()
    settings = JobNoticeSettingsSerializer()
    scope = JobNoticeScopeSerializer()
    updated_at = serializers.CharField(allow_null=True)
    modules = serializers.ListField(child=serializers.CharField())
    # Aggregation eligibility never authorizes cross-Site writes.
    aggregation_write_access = serializers.BooleanField()


def job_notice_settings_envelope(site, row: SiteJobNoticeSettings | None) -> dict:
    payload = get_job_notice_settings_payload(row)
    return {
        "site": site.pk,
        "version": payload["version"],
        "settings": job_notice_settings_values(row),
        "scope": resolve_job_notice_organization_scope(site),
        "updated_at": payload["updated_at"],
        "modules": sorted(available_module_codes(site.pk)),
        "aggregation_write_access": False,
    }
