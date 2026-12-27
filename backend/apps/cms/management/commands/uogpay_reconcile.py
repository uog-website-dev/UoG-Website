"""Expire overdue UoGPay checkouts and re-check pending online payments.

Celery beat runs the same work every five minutes. The command remains
available for a manual run:

    python manage.py uogpay_reconcile
"""
from django.core.management.base import BaseCommand

from apps.cms import pay_domain as domain


class Command(BaseCommand):
    help = "Expire overdue UoGPay checkouts and confirm pending online payments with their provider."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=500)

    def handle(self, *args, limit, **options):
        result = domain.reconcile_pending(limit)
        self.stdout.write(
            "UoGPay reconcile: {checked} checked with provider, {settled} confirmed paid, "
            "{expired} expired, {errors} provider errors.".format(**result)
        )
