"""Site-owned Who's Who profiles and applications."""
import uuid

from django.conf import settings
from django.db import models


class WhoProfileCategory(models.TextChoices):
    ACADEMIC = "academic", "Distinguished academic"
    ALUMNI = "alumni", "Distinguished alumni"
    LEADERSHIP = "leadership", "University leadership"
    STAFF = "staff", "Current or former staff"
    RESEARCHER = "researcher", "Distinguished researcher"
    PARTNER = "partner", "Institutional partner"
    COMMUNITY = "community", "Community contributor"
    OTHER = "other", "Other distinguished individual"


class WhoProfileStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    IN_REVIEW = "IN_REVIEW", "In review"
    APPROVED = "APPROVED", "Approved"
    PUBLISHED = "PUBLISHED", "Published"
    RETURNED = "RETURNED", "Returned for revision"
    REJECTED = "REJECTED", "Rejected"


class WhoProfile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="whoswho_profiles")
    full_name = models.CharField(max_length=180)
    first_name = models.CharField(max_length=80, blank=True, default="")
    middle_name = models.CharField(max_length=80, blank=True, default="")
    last_name = models.CharField(max_length=80, blank=True, default="")
    slug = models.SlugField(max_length=180)
    professional_title = models.CharField(max_length=180, blank=True, default="")
    gender = models.CharField(max_length=40, blank=True, default="")
    nationality = models.CharField(max_length=80, blank=True, default="")
    date_of_birth = models.DateField(null=True, blank=True)
    category = models.CharField(max_length=20, choices=WhoProfileCategory.choices, default=WhoProfileCategory.OTHER)
    affiliation = models.CharField(max_length=180, blank=True, default="")
    organization = models.CharField(max_length=180, blank=True, default="")
    college = models.CharField(max_length=180, blank=True, default="")
    faculty = models.CharField(max_length=180, blank=True, default="")
    department = models.CharField(max_length=180, blank=True, default="")
    former_position = models.CharField(max_length=180, blank=True, default="")
    current_position = models.CharField(max_length=180, blank=True, default="")
    country = models.CharField(max_length=80, blank=True, default="")
    city = models.CharField(max_length=80, blank=True, default="")
    headline = models.CharField(max_length=240, blank=True, default="")
    short_biography = models.TextField(blank=True, default="")
    biography = models.TextField(blank=True, default="")
    achievements = models.TextField(blank=True, default="")
    contributions = models.TextField(blank=True, default="")
    memberships = models.TextField(blank=True, default="")
    personal_statement = models.TextField(blank=True, default="")
    research_interests = models.TextField(blank=True, default="")
    education = models.JSONField(default=list, blank=True)
    career = models.JSONField(default=list, blank=True)
    publications = models.JSONField(default=list, blank=True)
    awards = models.JSONField(default=list, blank=True)
    applicant_email = models.EmailField(blank=True, default="")
    applicant_phone = models.CharField(max_length=40, blank=True, default="")
    alternate_phone = models.CharField(max_length=40, blank=True, default="")
    reference_number = models.CharField(max_length=32, blank=True, default="")
    access_token_hash = models.CharField(max_length=64, blank=True, default="")
    consent_to_publish = models.BooleanField(default=False)
    review_notes = models.TextField(blank=True, default="")
    portrait = models.ForeignKey("media.MediaAsset", null=True, blank=True, on_delete=models.PROTECT, related_name="who_portraits")
    featured = models.BooleanField(default=False)
    featured_order = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=16, choices=WhoProfileStatus.choices, default=WhoProfileStatus.DRAFT)
    submitted_at = models.DateTimeField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("full_name", "id")
        constraints = [
            models.UniqueConstraint(fields=("site", "slug"), name="cms_whoprofile_site_slug"),
            models.UniqueConstraint(
                fields=("site", "reference_number"),
                condition=~models.Q(reference_number=""),
                name="cms_whoprofile_site_reference",
            ),
        ]
        indexes = [
            models.Index(fields=("site", "status", "featured"), name="cms_whoprofile_public_idx"),
        ]

    def __str__(self):
        return self.full_name


class WhoDocumentType(models.TextChoices):
    CV = "cv", "Curriculum vitae"
    CERTIFICATE = "certificate", "Certificate"
    AWARD = "award", "Award evidence"
    PUBLICATION = "publication", "Publication"
    OTHER = "other", "Other supporting document"


def who_document_upload(instance, filename):
    return f"whoswho/{instance.site_id}/{instance.profile_id}/{instance.id}/{filename}"


class WhoDocument(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="whoswho_documents")
    profile = models.ForeignKey(WhoProfile, on_delete=models.CASCADE, related_name="documents")
    document_type = models.CharField(max_length=20, choices=WhoDocumentType.choices, default=WhoDocumentType.OTHER)
    file = models.FileField(upload_to=who_document_upload)
    original_filename = models.CharField(max_length=180)
    content_type = models.CharField(max_length=120, blank=True, default="")
    file_size = models.PositiveIntegerField(default=0)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("uploaded_at", "id")

    def __str__(self):
        return self.original_filename
