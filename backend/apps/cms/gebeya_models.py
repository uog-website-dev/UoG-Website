"""UoGGebeya: Site-owned university shop catalogue, stock and customer orders.

Money is stored as Decimal with two places. An order copies product names and
prices when it is placed, so later catalogue edits never change what a customer
was asked to pay.
"""
import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class GebeyaProductKind(models.TextChoices):
    APPAREL = "APPAREL", "Apparel"
    MERCHANDISE = "MERCHANDISE", "Merchandise"
    IMAGE = "IMAGE", "Image"
    VIDEO = "VIDEO", "Video"
    PUBLICATION = "PUBLICATION", "Publication"
    OTHER = "OTHER", "Other"


class GebeyaProductStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PUBLISHED = "PUBLISHED", "Published"
    ARCHIVED = "ARCHIVED", "Archived"


class GebeyaAudience(models.TextChoices):
    STUDENT = "STUDENT", "Student"
    STAFF = "STAFF", "Staff"
    COMMUNITY = "COMMUNITY", "Community"
    OTHER = "OTHER", "Other"


class GebeyaFulfillment(models.TextChoices):
    PICKUP = "PICKUP", "Campus pickup"
    TRANSFER = "TRANSFER", "Bank transfer"
    DIGITAL = "DIGITAL", "Digital delivery"


class GebeyaOrderStatus(models.TextChoices):
    PENDING = "PENDING", "Awaiting payment"
    AWAITING_VERIFICATION = "AWAITING_VERIFICATION", "Awaiting verification"
    PAID = "PAID", "Paid"
    READY = "READY", "Ready"
    FULFILLED = "FULFILLED", "Fulfilled"
    REVIEW = "REVIEW", "Payment needs reconciliation"
    TEST = "TEST", "Test completed"
    REFUNDED = "REFUNDED", "Refund confirmed"
    CANCELLED = "CANCELLED", "Cancelled"


OPEN_ORDER_STATUSES = (GebeyaOrderStatus.PENDING, GebeyaOrderStatus.AWAITING_VERIFICATION)
PAID_ORDER_STATUSES = (GebeyaOrderStatus.PAID, GebeyaOrderStatus.READY, GebeyaOrderStatus.FULFILLED)


class GebeyaSettings(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.OneToOneField("sites.Site", on_delete=models.CASCADE, related_name="gebeya_settings")
    store_name = models.CharField(max_length=120, default="UoGGebeya")
    tagline = models.CharField(max_length=240, blank=True, default="University products for students, staff and the community.")
    currency = models.CharField(max_length=3, default="ETB")
    pickup_enabled = models.BooleanField(default=True)
    pickup_instructions = models.TextField(blank=True, default="Collect your order from the university shop during office hours.")
    transfer_enabled = models.BooleanField(default=True)
    transfer_account_name = models.CharField(max_length=160, blank=True, default="University of Gondar")
    transfer_account_number = models.CharField(max_length=64, blank=True, default="")
    transfer_instructions = models.TextField(
        blank=True,
        default="Transfer the order total, then submit the bank reference. The shop confirms payment before release.",
    )
    contact_email = models.EmailField(blank=True, default="")
    contact_phone = models.CharField(max_length=40, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.store_name


class GebeyaCategory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="gebeya_categories")
    name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=140)
    description = models.TextField(blank=True, default="")
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "name", "id")
        constraints = [models.UniqueConstraint(fields=["site", "slug"], name="gebeya_category_site_slug_unique")]

    def __str__(self):
        return self.name


class GebeyaProduct(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="gebeya_products")
    category = models.ForeignKey(GebeyaCategory, on_delete=models.PROTECT, related_name="products")
    name = models.CharField(max_length=160)
    slug = models.SlugField(max_length=180)
    kind = models.CharField(max_length=16, choices=GebeyaProductKind.choices, default=GebeyaProductKind.MERCHANDISE)
    summary = models.CharField(max_length=300, blank=True, default="")
    description = models.TextField(blank=True, default="")
    price = models.DecimalField(max_digits=12, decimal_places=2)
    preview_image_url = models.CharField(max_length=500, blank=True, default="")
    preview_video_url = models.CharField(max_length=500, blank=True, default="")
    gallery = models.JSONField(default=list, blank=True)
    download_url = models.CharField(max_length=500, blank=True, default="")
    track_stock = models.BooleanField(default=True)
    stock = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=12, choices=GebeyaProductStatus.choices, default=GebeyaProductStatus.DRAFT)
    is_featured = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "name", "id")
        constraints = [
            models.UniqueConstraint(fields=["site", "slug"], name="gebeya_product_site_slug_unique"),
            models.CheckConstraint(condition=Q(price__gte=0), name="gebeya_product_price_non_negative"),
        ]

    def __str__(self):
        return self.name


class GebeyaVariant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(GebeyaProduct, on_delete=models.CASCADE, related_name="variants")
    name = models.CharField(max_length=80)
    color = models.CharField(max_length=40, blank=True, default="")
    size = models.CharField(max_length=40, blank=True, default="")
    image_url = models.CharField(max_length=500, blank=True, default="")
    sku = models.CharField(max_length=40, blank=True, default="")
    price = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    stock = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ("sort_order", "name", "id")
        constraints = [
            models.UniqueConstraint(fields=["product", "name"], name="gebeya_variant_product_name_unique"),
            models.CheckConstraint(condition=Q(price__isnull=True) | Q(price__gte=0), name="gebeya_variant_price_non_negative"),
        ]

    def __str__(self):
        return f"{self.product_id}:{self.name}"


class GebeyaOrder(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="gebeya_orders")
    reference = models.CharField(max_length=24, unique=True)
    checkout_digest = models.CharField(max_length=64, null=True, unique=True)
    request_digest = models.CharField(max_length=64, blank=True)
    access_key_hash = models.CharField(max_length=64)
    customer_name = models.CharField(max_length=160)
    customer_email = models.EmailField(blank=True, default="")
    customer_phone = models.CharField(max_length=40, blank=True, default="")
    audience = models.CharField(max_length=16, choices=GebeyaAudience.choices, default=GebeyaAudience.OTHER)
    fulfillment = models.CharField(max_length=16, choices=GebeyaFulfillment.choices)
    status = models.CharField(max_length=24, choices=GebeyaOrderStatus.choices, default=GebeyaOrderStatus.PENDING)
    currency = models.CharField(max_length=3, default="ETB")
    total = models.DecimalField(max_digits=12, decimal_places=2)
    note = models.CharField(max_length=400, blank=True, default="")
    submitted_reference = models.CharField(max_length=80, blank=True, default="")
    pickup_code = models.CharField(max_length=12, blank=True, default="")
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="gebeya_orders_verified",
    )
    pay_transaction = models.ForeignKey(
        "cms.PayTransaction", null=True, blank=True, on_delete=models.SET_NULL, related_name="gebeya_orders",
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    fulfilled_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    stock_reserved = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "id")
        indexes = [
            models.Index(fields=["site", "status", "-created_at"], name="gebeya_order_site_status"),
        ]

    def __str__(self):
        return self.reference


class GebeyaOrderItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(GebeyaOrder, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey(GebeyaProduct, null=True, blank=True, on_delete=models.SET_NULL, related_name="order_items")
    variant = models.ForeignKey(GebeyaVariant, null=True, blank=True, on_delete=models.SET_NULL, related_name="order_items")
    product_name = models.CharField(max_length=160)
    variant_name = models.CharField(max_length=80, blank=True, default="")
    kind = models.CharField(max_length=16, choices=GebeyaProductKind.choices)
    quantity = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    reserved = models.BooleanField(default=False)
    line_total = models.DecimalField(max_digits=12, decimal_places=2)
    download_url = models.CharField(max_length=500, blank=True, default="")

    class Meta:
        ordering = ("product_name", "id")

    def __str__(self):
        return f"{self.product_name} x{self.quantity}"


class GebeyaOrderEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(GebeyaOrder, on_delete=models.CASCADE, related_name="events")
    kind = models.CharField(max_length=32)
    message = models.CharField(max_length=400, blank=True, default="")
    from_status = models.CharField(max_length=24, blank=True, default="")
    to_status = models.CharField(max_length=24, blank=True, default="")
    actor = models.CharField(max_length=160, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")
