from django.core.management.base import BaseCommand, CommandError

from apps.audit.archive import compare_restore


class Command(BaseCommand):
    help = "Read-only comparison of an isolated restored database against a trusted audit snapshot."

    def add_arguments(self, parser):
        parser.add_argument("archive")

    def handle(self, *args, **options):
        try:
            with open(options["archive"], "rb") as source:
                report = compare_restore(source)
        except (ValueError, OSError, EOFError, TypeError, KeyError) as exc:
            raise CommandError("Restored audit history does not match the archive.") from exc
        self.stdout.write(self.style.SUCCESS(
            f"Verified {report['changes']['checked']} changes and {report['access']['checked']} access records."
        ))
