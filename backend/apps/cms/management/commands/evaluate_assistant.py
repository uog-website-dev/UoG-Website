from django.core.management.base import BaseCommand, CommandError

from apps.cms.assistant_eval import evaluate_site
from apps.sites.models import Site


class Command(BaseCommand):
    help = "Run the assistant retrieval evaluation dataset against one Site."

    def add_arguments(self, parser):
        parser.add_argument("--site", type=int, required=True)
        parser.add_argument("--answers", action="store_true")

    def handle(self, *args, **options):
        site = Site.objects.filter(pk=options["site"]).first()
        if site is None:
            raise CommandError("Site not found.")
        report = evaluate_site(site, answers=options["answers"])
        self.stdout.write(
            "precision={precision} recall={recall} faithfulness={faithfulness} citation_accuracy={citation_accuracy} "
            "security_violations={security_violations} average_latency_ms={average_latency_ms} skipped={skipped}".format(**report)
        )
        for row in report["cases"]:
            if row.get("skipped"):
                self.stdout.write(f"{row['id']}: skipped")
                continue
            self.stdout.write(
                f"{row['id']}: precision={row['precision']} recall={row['recall']} "
                f"faithfulness={row['faithfulness']} latency_ms={row['latency_ms']} "
                f"violations={row['security_violations']}"
            )
