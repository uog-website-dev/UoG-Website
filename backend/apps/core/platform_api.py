"""Platform settings API for the administration console."""
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.authorization.permissions import ManagementPermission
from apps.core.platform_settings import public_settings, save_settings, send_test_message


class PlatformSettingsSerializer(serializers.Serializer):
    mail_transport = serializers.ChoiceField(choices=["SMTP", "MICROSOFT365"])
    mail_from_name = serializers.CharField()
    mail_from_address = serializers.CharField()
    mail_reply_to = serializers.CharField()
    smtp_host = serializers.CharField()
    smtp_port = serializers.IntegerField()
    smtp_username = serializers.CharField()
    smtp_password_set = serializers.BooleanField()
    smtp_use_tls = serializers.BooleanField()
    smtp_use_ssl = serializers.BooleanField()
    microsoft_tenant_id = serializers.CharField()
    microsoft_client_id = serializers.CharField()
    microsoft_client_secret_set = serializers.BooleanField()
    microsoft_sender = serializers.CharField()
    microsoft_login_enabled = serializers.BooleanField()
    microsoft_allowed_domain = serializers.CharField()
    microsoft_redirect_uri = serializers.CharField()
    require_tfa = serializers.BooleanField()
    password_reset_enabled = serializers.BooleanField()
    login_max_attempts = serializers.IntegerField()
    login_lockout_minutes = serializers.IntegerField()
    session_idle_minutes = serializers.IntegerField()
    mail_ready = serializers.BooleanField()
    updated_at = serializers.CharField(allow_null=True)
    updated_by = serializers.CharField()


class PlatformSettingsInput(serializers.Serializer):
    mail_transport = serializers.ChoiceField(choices=["SMTP", "MICROSOFT365"], required=False)
    mail_from_name = serializers.CharField(max_length=120, required=False, allow_blank=True)
    mail_from_address = serializers.CharField(max_length=254, required=False, allow_blank=True)
    mail_reply_to = serializers.CharField(max_length=254, required=False, allow_blank=True)
    smtp_host = serializers.CharField(max_length=255, required=False, allow_blank=True)
    smtp_port = serializers.IntegerField(required=False)
    smtp_username = serializers.CharField(max_length=255, required=False, allow_blank=True)
    smtp_password = serializers.CharField(max_length=512, required=False, allow_blank=True, write_only=True)
    clear_smtp_password = serializers.BooleanField(required=False)
    smtp_use_tls = serializers.BooleanField(required=False)
    smtp_use_ssl = serializers.BooleanField(required=False)
    microsoft_tenant_id = serializers.CharField(max_length=80, required=False, allow_blank=True)
    microsoft_client_id = serializers.CharField(max_length=80, required=False, allow_blank=True)
    microsoft_client_secret = serializers.CharField(max_length=512, required=False, allow_blank=True, write_only=True)
    clear_microsoft_client_secret = serializers.BooleanField(required=False)
    microsoft_sender = serializers.CharField(max_length=254, required=False, allow_blank=True)
    microsoft_login_enabled = serializers.BooleanField(required=False)
    microsoft_allowed_domain = serializers.CharField(max_length=120, required=False, allow_blank=True)
    require_tfa = serializers.BooleanField(required=False)
    password_reset_enabled = serializers.BooleanField(required=False)
    login_max_attempts = serializers.IntegerField(required=False)
    login_lockout_minutes = serializers.IntegerField(required=False)
    session_idle_minutes = serializers.IntegerField(required=False)


class PlatformSettingsTestResult(serializers.Serializer):
    ok = serializers.BooleanField()
    message = serializers.CharField()


class _PlatformSettingsView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, ManagementPermission]
    permission_by_action: dict = {}
    permission_by_method = {
        "GET": "platform.sites.manage_registry",
        "PUT": "platform.sites.manage_registry",
        "POST": "platform.sites.manage_registry",
    }


class PlatformSettingsView(_PlatformSettingsView):
    @extend_schema(
        operation_id="v1_platform_settings",
        tags=["Platform settings"],
        responses={200: PlatformSettingsSerializer},
        description="Platform email, Microsoft 365, and sign-in settings. Secrets are never returned.",
    )
    def get(self, request):
        return Response(public_settings())

    @extend_schema(
        operation_id="v1_platform_settings_update",
        tags=["Platform settings"],
        request=PlatformSettingsInput,
        responses={200: PlatformSettingsSerializer},
        description="Save platform settings and apply sign-in rules. Leave a secret blank to keep the saved value.",
    )
    def put(self, request):
        return Response(save_settings(request.data if isinstance(request.data, dict) else {}, actor=request.user))


class PlatformSettingsTestView(_PlatformSettingsView):
    @extend_schema(
        operation_id="v1_platform_settings_test",
        tags=["Platform settings"],
        request=None,
        responses={200: PlatformSettingsTestResult},
        description="Send a test message to the signed-in administrator.",
    )
    def post(self, request):
        try:
            return Response(send_test_message(request.user))
        except ValueError as exc:
            return Response({"ok": False, "message": str(exc)}, status=400)
        except Exception:
            return Response({"ok": False, "message": "The test message could not be sent. Check the saved mail settings."}, status=400)
