"""Attach a staff-approved file to future purchases, preserving earlier purchases."""
import mimetypes
import uuid
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.cms.gebeya_models import GebeyaProduct
from apps.media.storage import ObjectStorage
from apps.sites.selectors.modules import module_is_available


class Command(BaseCommand):
    help = "Store an approved shop download privately for a single product."

    def add_arguments(self, parser):
        parser.add_argument("site", type=int)
        parser.add_argument("slug")
        parser.add_argument("file", type=Path)

    def handle(self, site, slug, file, **options):
        extensions = {"VIDEO": {".mp4", ".webm"}, "IMAGE": {".jpg", ".jpeg", ".png", ".webp"},
                      "PUBLICATION": {".pdf"}}
        if not module_is_available(site, "GEBEYA"):
            raise CommandError("Shop disabled.")
        product = GebeyaProduct.objects.filter(site_id=site, slug=slug).first()
        suffix = file.suffix.lower()
        if not product or suffix not in extensions.get(product.kind, set()) or not file.is_file():
            raise CommandError("Choose a matching image, video or PDF for this product.")
        filename = uuid.uuid4().hex + suffix
        key = f"gebeya/{site}/{product.pk}/{filename}"
        storage = ObjectStorage()
        with file.open("rb") as stream:
            storage.put(settings.AWS_STORAGE_BUCKET_NAME, key, stream, content_type=mimetypes.guess_type(file)[0])
        with transaction.atomic():
            current = GebeyaProduct.objects.select_for_update().get(site_id=site, pk=product.pk)
            if current.updated_at != product.updated_at:
                storage.delete(settings.AWS_STORAGE_BUCKET_NAME, key)
                raise CommandError("Product changed during upload. Try again.")
            current.download_url = "private:" + filename
            current.save(update_fields=["download_url", "updated_at"])
        self.stdout.write("Private file attached to future purchases.")
