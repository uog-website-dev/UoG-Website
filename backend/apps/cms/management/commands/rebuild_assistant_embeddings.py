from django.core.management.base import BaseCommand

from apps.cms.assistant_embeddings import pgvector_available, refresh_site_embeddings
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available


class Command(BaseCommand):
    help = "Rebuild assistant embeddings for Sites with the assistant module."

    def add_arguments(self, parser):
        parser.add_argument("--site", type=int, default=0)

    def handle(self, *args, **options):
        sites = Site.objects.all()
        if options["site"]:
            sites = sites.filter(pk=options["site"])
        total = 0
        for site in sites:
            if not module_is_available(site.pk, "ASSISTANT"):
                continue
            count = refresh_site_embeddings(site)
            total += count
            self.stdout.write(f"Site {site.pk}: {count} embeddings")
        index = "pgvector" if pgvector_available() else "site-scoped cosine"
        self.stdout.write(self.style.SUCCESS(f"Rebuilt {total} embeddings using {index}."))
