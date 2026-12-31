"""
Celery application for the UoG Digital Platform.

The module is importable even when the ``celery`` package is not installed,
because the test runner and some test helpers configure Django from
settings alone and do not start any broker. The real app instance is created
only when ``celery`` is available at runtime.
"""
from __future__ import annotations

import os
from pathlib import Path

from decouple import config

BASE_DIR = Path(__file__).resolve().parent.parent

# Celery's CLI does not run manage.py, which normally selects Django settings.
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")


def _celery_app():
    """Create or retrieve the Celery application instance.

    Imported lazily so ``config`` can be imported without ``celery``
    installed (for example in environments that only run the Django test
    suite and never start a broker).
    """
    try:
        from celery import Celery
    except Exception as exc:  # pragma: no cover - environment dependent
        raise RuntimeError(
            "Celery is not available in this environment. "
            "Install the project dependencies or run only the Django test suite "
            "with CELERY_TASK_ALWAYS_EAGER configured and no broker."
        ) from exc

    app = Celery(
        "uog",
        broker_url=config(
            "CELERY_BROKER_URL", default="redis://redis-broker:6379/0"
        ),
        result_backend=config(
            "CELERY_RESULT_BACKEND", default="redis://redis-broker:6379/1"
        ),
        timezone=config("CELERY_TIMEZONE", default="UTC"),
    )
    app.config_from_object("django.conf:settings", namespace="CELERY")
    app.autodiscover_tasks()
    from celery.schedules import crontab

    app.conf.beat_schedule = {
        "audit-access-monitor": {"task": "audit.monitor_access", "schedule": 300.0, "options": {"expires": 290}},
        "audit-daily-check": {"task": "audit.check_history", "schedule": crontab(hour=2, minute=15)},
        "media-upload-reconciliation": {"task": "media.reconcile_uploads", "schedule": 300.0},
        "core-heartbeat-every-minute": {
            "task": "core.scheduled_heartbeat",
            "schedule": 60.0,
        },
        "assistant-embedding-rebuild": {
            "task": "cms.rebuild_assistant_embeddings",
            "schedule": 3600.0,
        },
        "gebeya-release-unpaid": {
            "task": "cms.gebeya_release_unpaid",
            "schedule": 600.0,
        },
        "uogpay-reconcile": {
            "task": "cms.uogpay_reconcile",
            "schedule": 300.0,
        },
        "uogpay-connected-callbacks": {
            "task": "cms.uogpay_connected_callback_retry",
            "schedule": 300.0,
        },
    }
    return app


try:
    app = _celery_app()
except RuntimeError:
    app = None
