"""UoGPay: Site-owned payment catalogue, payment methods and transactions.

Money is stored as Decimal with two places. A transaction copies the service
name, category and amount when it is created, so later catalogue edits never
change what a customer was asked to pay or what their receipt says.
"""
import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class PayProvider(models.TextChoices):
    """Names for the built-in providers. The full list, including every installed
    gateway, is ``provider_choices()`` (settings.UOGPAY_GATEWAYS + offline providers)."""

    TELEBIRR = "TELEBIRR", "Telebirr"
    CHAPA = "CHAPA", "Chapa"
    CBE = "CBE", "CBE (Commercial Bank of Ethiopia)"
    BANK = "BANK", "Bank transfer"


def provider_choices():
    """Callable choices, so installing a gateway needs no migration."""
    from .pay_gateways.registry import provider_choices as choices

    return choices()


class PayFlow(models.TextChoices):
    ONLINE = "ONLINE", "Online checkout (provider API)"
    OFFLINE = "OFFLINE", "Transfer, then verified by the finance office"


class PayStatus(models.TextChoices):
    PENDING = "PENDING", "Awaiting payment"
    AWAITING_VERIFICATION = "AWAITING_VERIFICATION", "Awaiting verification"
    PAID = "PAID", "Paid"
    FAILED = "FAILED", "Failed"
    EXPIRED = "EXPIRED", "Expired"
    CANCELLED = "CANCELLED", "Cancelled"


OPEN_STATUSES = (PayStatus.PENDING, PayStatus.AWAITING_VERIFICATION)
FINAL_STATUSES = (PayStatus.PAID, PayStatus.FAILED, PayStatus.EXPIRED, PayStatus.CANCELLED)


class PayCategory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="pay_categories")
    name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=140)
    description = models.TextField(blank=True, default="")
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "name", "id")
        constraints = [models.UniqueConstraint(fields=["site", "slug"], name="pay_category_site_slug_unique")]

    def __str__(self):
        return self.name


class PayService(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="pay_services")
    category = models.ForeignKey(PayCategory, on_delete=models.PROTECT, related_name="services")
    name = models.CharField(max_length=160)
    slug = models.SlugField(max_length=180)
    code = models.CharField(max_length=40, blank=True, default="")
    summary = models.CharField(max_length=300, blank=True, default="")
    description = models.TextField(blank=True, default="")
    requirements = models.TextField(blank=True, default="")
    instructions = models.TextField(blank=True, default="")
    office = models.CharField(max_length=160, blank=True, default="")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="ETB")
    reference_label = models.CharField(max_length=80, blank=True, default="")
    reference_hint = models.CharField(max_length=200, blank=True, default="")
    reference_required = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_featured = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "name", "id")
        constraints = [
            models.UniqueConstraint(fields=["site", "slug"], name="pay_service_site_slug_unique"),
            models.CheckConstraint(condition=Q(amount__gt=0), name="pay_service_amount_positive"),
        ]

    def __str__(self):
        return self.name


class PayMethod(models.Model):
    """A way to pay. Secrets never live here: online providers read their
    credentials from the server environment (see docs/uogpay.md)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="pay_methods")
    provider = models.CharField(max_length=16, choices=provider_choices)
    flow = models.CharField(max_length=8, choices=PayFlow.choices, default=PayFlow.OFFLINE)
    display_name = models.CharField(max_length=80)
    description = models.CharField(max_length=240, blank=True, default="")
    instructions = models.TextField(blank=True, default="")
    account_name = models.CharField(max_length=160, blank=True, default="")
    account_number = models.CharField(max_length=60, blank=True, default="")
    is_active = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("sort_order", "display_name", "id")

    def __str__(self):
        return self.display_name


class PayTransaction(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="pay_transactions")
    service = models.ForeignKey(PayService, on_delete=models.PROTECT, related_name="transactions")
    method = models.ForeignKey(PayMethod, on_delete=models.PROTECT, related_name="transactions", null=True, blank=True)
    provider = models.CharField(max_length=16, choices=provider_choices, blank=True, default="")
    method_snapshot = models.JSONField(default=dict, editable=False)
    initiation_started_at = models.DateTimeField(null=True, editable=False)
    next_check_at = models.DateTimeField(default=timezone.now, editable=False)

    @property
    def checkout_method(self):
        if not self.method_snapshot:
            return self.method
        return PayMethod(id=self.method_id, site_id=self.site_id, provider=self.provider, **self.method_snapshot)

    # Snapshot at creation: what the customer agreed to pay for.
    service_name = models.CharField(max_length=160)
    category_name = models.CharField(max_length=120)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default="ETB")
    customer_name = models.CharField(max_length=160)
    customer_reference = models.CharField(max_length=80, blank=True, default="")
    customer_phone = models.CharField(max_length=20, blank=True, default="")
    customer_email = models.EmailField(blank=True, default="")
    status = models.CharField(max_length=24, choices=PayStatus.choices, default=PayStatus.PENDING)
    merchant_reference = models.CharField(max_length=32, unique=True)
    idempotency_key = models.CharField(max_length=64)
    access_key_hash = models.CharField(max_length=64)
    # Lets the gateway return page open this payment. The private access key stays in the browser.
    return_token = models.CharField(max_length=64, blank=True, default="", editable=False)
    provider_reference = models.CharField(max_length=80, blank=True, default="")
    provider_status = models.CharField(max_length=40, blank=True, default="")
    provider_payload = models.JSONField(default=dict, blank=True)
    checkout_url = models.TextField(blank=True, default="")
    submitted_reference = models.CharField(max_length=80, blank=True, default="")
    verification_method = models.CharField(max_length=12, blank=True, default="")
    verified_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    verified_at = models.DateTimeField(null=True, blank=True)
    duplicate_of = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    failure_reason = models.CharField(max_length=240, blank=True, default="")
    admin_notes = models.TextField(blank=True, default="")
    receipt_number = models.CharField(max_length=32, blank=True, default="")
    verify_token = models.CharField(max_length=48, blank=True, default="")
    # Short code printed on the receipt for people who type it instead of scanning the QR code.
    verify_code = models.CharField(max_length=12, blank=True, default="")
    # Created while the platform ran UoGPay in test mode: no money moved. Kept out of reports.
    is_test = models.BooleanField(default=False)
    # Set when another system, such as the student information system, started this payment.
    connected_app = models.ForeignKey(
        "PayConnectedApp", null=True, blank=True, on_delete=models.SET_NULL, related_name="transactions",
    )
    # Where the student returns after paying. Copied from the connected app when the payment starts.
    return_url = models.CharField(max_length=500, blank=True, default="")
    # Encrypted access key for a payment started by a connected app, so a repeated request can reopen it.
    integration_access_key = models.TextField(blank=True, default="", editable=False)
    callback_state = models.CharField(max_length=12, blank=True, default="")
    callback_attempts = models.PositiveSmallIntegerField(default=0)
    callback_error = models.CharField(max_length=240, blank=True, default="")
    expires_at = models.DateTimeField()
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "id")
        indexes = [
            models.Index(fields=["site", "status", "created_at"], name="pay_txn_site_status_idx"),
            models.Index(fields=["status", "next_check_at", "id"], name="pay_due_idx"),
            models.Index(fields=["site", "service", "customer_reference"], name="pay_txn_reference_idx"),
        ]
        constraints = [
            models.UniqueConstraint(fields=["site", "idempotency_key"], name="pay_txn_idempotency_unique"),
            models.UniqueConstraint(
                fields=["provider", "provider_reference"], condition=~Q(provider_reference=""),
                name="pay_txn_provider_reference_unique",
            ),
            models.UniqueConstraint(fields=["receipt_number"], condition=~Q(receipt_number=""), name="pay_txn_receipt_unique"),
            models.UniqueConstraint(fields=["verify_token"], condition=~Q(verify_token=""), name="pay_txn_verify_token_unique"),
            models.UniqueConstraint(fields=["verify_code"], condition=~Q(verify_code=""), name="pay_txn_verify_code_unique"),
            models.CheckConstraint(condition=Q(amount__gt=0), name="pay_txn_amount_positive"),
            models.CheckConstraint(
                condition=~Q(status="PAID") | (Q(paid_at__isnull=False) & ~Q(receipt_number="")),
                name="pay_txn_paid_has_receipt",
            ),
        ]


class PayTransactionEvent(models.Model):
    """Append-only payment history: status changes, callbacks and checks."""

    id = models.BigAutoField(primary_key=True)
    transaction = models.ForeignKey(PayTransaction, on_delete=models.CASCADE, related_name="events")
    kind = models.CharField(max_length=32)
    from_status = models.CharField(max_length=24, blank=True, default="")
    to_status = models.CharField(max_length=24, blank=True, default="")
    message = models.CharField(max_length=300, blank=True, default="")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")


class PayReceiptCounter(models.Model):
    site = models.ForeignKey("sites.Site", on_delete=models.CASCADE, related_name="+")
    year = models.PositiveIntegerField()
    last_value = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["site", "year"], name="pay_receipt_counter_unique")]


class PayConnectedApp(models.Model):
    """An outside system allowed to start UoGPay payments and receive the result.

    The API key and callback secret are stored hashed or encrypted. The plain
    values are shown once, when the app is created or its key is rotated.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120)
    code = models.SlugField(max_length=64, unique=True)
    site = models.ForeignKey("sites.Site", on_delete=models.PROTECT, related_name="pay_connected_apps")
    sandbox = models.BooleanField(default=False)
    # null grants the full Site catalogue. An empty list grants no services.
    service_ids = models.JSONField(null=True, blank=True)
    key_expires_at = models.DateTimeField()
    api_key_prefix = models.CharField(max_length=12)
    api_key_hash = models.CharField(max_length=64)
    callback_url = models.CharField(max_length=500, blank=True, default="")
    return_url = models.CharField(max_length=500, blank=True, default="")
    callback_secret = models.TextField(blank=True, default="")
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("name", "code")

    def __str__(self):
        return self.name


class PayPlatformMode(models.TextChoices):
    LIVE = "LIVE", "Live"
    MOCK = "MOCK", "Test mode"
    OFFLINE = "OFFLINE", "Bank transfers only"


class PayPlatformConfig(models.Model):
    """Platform-wide UoGPay provider settings, kept by a platform administrator.

    One row. Gateway secrets (Telebirr app secret and private key, Chapa keys,
    secret fields in ``gateway_settings``) are stored encrypted and never
    returned by any API.
    """

    singleton = models.PositiveSmallIntegerField(default=1, editable=False)
    mode = models.CharField(max_length=8, choices=PayPlatformMode.choices)
    telebirr_base_url = models.CharField(max_length=300, blank=True, default="")
    telebirr_web_checkout_url = models.CharField(max_length=300, blank=True, default="")
    telebirr_fabric_app_id = models.CharField(max_length=200, blank=True, default="")
    telebirr_app_secret = models.TextField(blank=True, default="")
    telebirr_merchant_app_id = models.CharField(max_length=200, blank=True, default="")
    telebirr_short_code = models.CharField(max_length=64, blank=True, default="")
    telebirr_private_key = models.TextField(blank=True, default="")
    telebirr_public_key = models.TextField(blank=True, default="")
    telebirr_sign_padding = models.CharField(max_length=8, default="PSS")
    callback_origin = models.CharField(max_length=300, blank=True, default="")
    chapa_private_key = models.TextField(blank=True, default="")
    chapa_webhook_secret = models.TextField(blank=True, default="")
    chapa_environment = models.CharField(max_length=4, default="TEST")
    # Settings of every other gateway: {CODE: {field: value}}; secret fields are encrypted ("enc:...").
    gateway_settings = models.JSONField(default=dict, blank=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["singleton"], name="pay_platform_config_singleton"),
            models.CheckConstraint(condition=Q(singleton=1), name="pay_platform_config_one_row"),
            models.CheckConstraint(condition=Q(mode__in=["LIVE", "MOCK", "OFFLINE"]), name="pay_platform_config_mode"),
            models.CheckConstraint(condition=Q(telebirr_sign_padding__in=["PSS", "PKCS1"]), name="pay_platform_config_padding"),
            models.CheckConstraint(condition=Q(chapa_environment__in=["TEST", "LIVE"]), name="pay_platform_config_chapa_environment"),
        ]
