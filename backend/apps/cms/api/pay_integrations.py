"""Platform administration and server-to-server API for UoGPay connected systems."""
import hashlib

from django.db import transaction
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.authorization.permissions import ManagementPermission
from apps.cms import pay_integrations as integrations
from apps.cms.pay_models import PayConnectedApp
from apps.sites.models import Site


class ConnectedAppInput(serializers.Serializer):
    sandbox = serializers.BooleanField(required=False)
    service_ids = serializers.ListField(child=serializers.UUIDField(), allow_null=True, required=False, max_length=500)
    name = serializers.CharField(min_length=2, max_length=120)
    site = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    code = serializers.SlugField(max_length=56, required=False, allow_blank=True)
    callback_url = serializers.CharField(max_length=500, required=False, allow_blank=True)
    return_url = serializers.CharField(max_length=500, required=False, allow_blank=True)


class ConnectedAppUpdate(ConnectedAppInput):
    code = None
    is_active = serializers.BooleanField(required=False)


class RotationInput(serializers.Serializer):
    credential = serializers.ChoiceField(choices=("api_key", "callback_secret"), default="api_key")


class PaymentInput(serializers.Serializer):
    service = serializers.CharField(max_length=180)
    customer_name = serializers.CharField(min_length=3, max_length=160)
    customer_reference = serializers.CharField(max_length=80, required=False, allow_blank=True)
    customer_email = serializers.EmailField(max_length=254, required=False, allow_blank=True)
    customer_phone = serializers.RegexField(r"^\+?[0-9 ]{9,16}$", required=False, allow_blank=True)
    idempotency_key = serializers.CharField(min_length=8, max_length=64)
    amount = serializers.DecimalField(max_digits=16, decimal_places=2, required=False)


@method_decorator(never_cache, name="dispatch")
class _PlatformApps(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, ManagementPermission]
    permission_by_action: dict = {}
    permission_by_method = {
        "GET": "platform.sites.manage_registry",
        "POST": "platform.sites.manage_registry",
        "PATCH": "platform.sites.manage_registry",
        "DELETE": "platform.sites.manage_registry",
    }


class ConnectedAppList(_PlatformApps):
    @extend_schema(operation_id="v1_uogpay_connected_apps", tags=["UoGPay platform"], responses={200: dict},
                   description="Connected systems that may start UoGPay payments. API keys are never listed.")
    def get(self, request):
        sites = [{"id": site.id, "code": site.code, "name": site.name} for site in Site.objects.order_by("name")]
        from apps.cms import pay_platform
        return Response({"results": integrations.list_apps(), "sites": sites,
                         "services": integrations.service_options(), "sandbox": pay_platform.mode() == "MOCK"})

    @extend_schema(operation_id="v1_uogpay_connected_apps_create", tags=["UoGPay platform"], request=ConnectedAppInput, responses={201: dict},
                   description="Register a connected system. The API key and callback secret are returned only in this response.")
    def post(self, request):
        form = ConnectedAppInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        app, secrets_once = integrations.create_app(
            sandbox=data.get("sandbox"), service_ids=data.get("service_ids"),
            name=data.get("name") or "", site_id=data.get("site"), callback_url=data.get("callback_url") or "",
            return_url=data.get("return_url") or "", code=data.get("code") or "", actor=request.user,
        )
        return Response(integrations.serialize_app(app, secrets_once=secrets_once), status=201)


class ConnectedAppDetail(_PlatformApps):
    def _app(self, app_id):
        app = PayConnectedApp.objects.select_for_update(of=("self",)).select_related("site").filter(pk=app_id).first()
        if app is None:
            raise NotFound()
        return app

    @extend_schema(operation_id="v1_uogpay_connected_app_update", tags=["UoGPay platform"], request=ConnectedAppUpdate, responses={200: dict})
    @transaction.atomic
    def patch(self, request, app_id):
        form = ConnectedAppUpdate(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        app = integrations.update_app(self._app(app_id), form.validated_data)
        return Response(integrations.serialize_app(app))

    @extend_schema(operation_id="v1_uogpay_connected_app_delete", tags=["UoGPay platform"], responses={204: None},
                   description="Delete a connected system that has no payments. Systems with payments must be disabled instead.")
    @transaction.atomic
    def delete(self, request, app_id):
        integrations.delete_app(self._app(app_id))
        return Response(status=204)


class ConnectedAppRotate(_PlatformApps):
    @extend_schema(operation_id="v1_uogpay_connected_app_rotate", tags=["UoGPay platform"], request=RotationInput, responses={200: dict},
                   description="Replace the API key or callback secret immediately. The new credential is returned once.")
    @transaction.atomic
    def post(self, request, app_id):
        app = PayConnectedApp.objects.select_for_update(of=("self",)).select_related("site").filter(pk=app_id).first()
        if app is None:
            raise NotFound()
        form = RotationInput(data=request.data)
        form.is_valid(raise_exception=True)
        secrets_once = (integrations.rotate_callback_secret(app)
                        if form.validated_data["credential"] == "callback_secret" else integrations.rotate_key(app))
        return Response(integrations.serialize_app(app, secrets_once=secrets_once))


class RetryInput(serializers.Serializer):
    merchant_reference = serializers.CharField(max_length=64)


class CallbackHistory(_PlatformApps):
    @extend_schema(operation_id="v1_uogpay_callbacks", tags=["UoGPay platform"], responses={200: dict})
    def get(self, request, app_id):
        app = PayConnectedApp.objects.filter(pk=app_id).first()
        if not app:
            raise NotFound()
        page = serializers.IntegerField(min_value=1, max_value=1000000).run_validation(request.query_params.get("page", 1))
        return Response(integrations.callback_history(app, page))

    @extend_schema(operation_id="v1_uogpay_retry_callback", tags=["UoGPay platform"], request=RetryInput, responses={202: dict})
    @transaction.atomic
    def post(self, request, app_id):
        app = PayConnectedApp.objects.select_for_update().filter(pk=app_id).first()
        if not app:
            raise NotFound()
        form = RetryInput(data=request.data)
        form.is_valid(raise_exception=True)
        integrations.retry_callback(app, form.validated_data["merchant_reference"], request.user)
        return Response({"queued": True}, status=202)


class IntegrationThrottle(SimpleRateThrottle):
    scope = "uogpay_integration"
    rate = "60/min"

    def get_cache_key(self, request, view):
        from apps.cms.api.pay import _visitor

        key = integrations.request_key(request)
        ident = hashlib.sha256((key or _visitor(request)).encode()).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": ident}


@method_decorator(never_cache, name="dispatch")
class _Integration(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [IntegrationThrottle]

    def get_authenticate_header(self, request):
        # A bad connected-system key is an authentication failure, so answer 401.
        return "Bearer"


class IntegrationServices(_Integration):
    @extend_schema(operation_id="v1_uogpay_integration_services", tags=["UoGPay integrations"], responses={200: dict},
                   description="Services the connected system may charge. Authenticate with the API key.")
    def get(self, request):
        app = integrations.authenticate(request)
        return Response({"results": integrations.list_services(app)})


class IntegrationPayments(_Integration):
    @extend_schema(operation_id="v1_uogpay_integration_payment_create", tags=["UoGPay integrations"], request=PaymentInput, responses={201: dict, 200: dict},
                   description="Start a payment for a student who applied in another system. The amount comes from the UoGPay service.")
    def post(self, request):
        app = integrations.authenticate(request)
        if not isinstance(request.data, dict):
            raise ValidationError({"non_field_errors": ["Send a JSON object."]})
        form = PaymentInput(data=request.data)
        form.is_valid(raise_exception=True)
        payload, created = integrations.create_payment(app, form.validated_data)
        return Response(payload, status=201 if created else 200)


class IntegrationPaymentDetail(_Integration):
    @extend_schema(operation_id="v1_uogpay_integration_payment_status", tags=["UoGPay integrations"], responses={200: dict},
                   description="Status of a payment started by this connected system.")
    def get(self, request, reference):
        app = integrations.authenticate(request)
        return Response(integrations.payment_status(app, reference))
