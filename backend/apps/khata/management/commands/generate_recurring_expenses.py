from datetime import date

from django.core.management.base import BaseCommand

from apps.khata.services import generate_due_recurring_expenses


class Command(BaseCommand):
    help = "Generate monthly expenses from active recurring expense templates (idempotent)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--date",
            type=str,
            default=None,
            help="Optional IST date YYYY-MM-DD (defaults to today IST).",
        )

    def handle(self, *args, **options):
        date_str = options.get("date")
        target_date = date.fromisoformat(date_str) if date_str else None
        count = generate_due_recurring_expenses(target_date=target_date)
        self.stdout.write(f"Generated {count} recurring expense(s).")
