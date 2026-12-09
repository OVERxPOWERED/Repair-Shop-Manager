import datetime

import django_filters
from django.db.models import Q

from apps.core.time import IST
from apps.pos.models import Sale


class SaleFilter(django_filters.FilterSet):
    date = django_filters.DateFilter(method="filter_date")
    date_from = django_filters.DateFilter(method="filter_date_from")
    date_to = django_filters.DateFilter(method="filter_date_to")
    from_date = django_filters.DateFilter(field_name="from", method="filter_date_from")
    to_date = django_filters.DateFilter(field_name="to", method="filter_date_to")
    kind = django_filters.ChoiceFilter(choices=Sale.Kind.choices)
    status = django_filters.ChoiceFilter(choices=Sale.Status.choices)
    customer = django_filters.UUIDFilter(field_name="customer_id")
    customer_id = django_filters.UUIDFilter(field_name="customer_id")
    q = django_filters.CharFilter(method="filter_q")

    class Meta:
        model = Sale
        fields = ["kind", "status", "customer"]

    def filter_date(self, queryset, name, value):
        start_utc = datetime.datetime.combine(value, datetime.time.min, tzinfo=IST).astimezone(datetime.UTC)
        end_utc = datetime.datetime.combine(value, datetime.time.max, tzinfo=IST).astimezone(datetime.UTC)
        return queryset.filter(sold_at__range=(start_utc, end_utc))

    def filter_date_from(self, queryset, name, value):
        start_utc = datetime.datetime.combine(value, datetime.time.min, tzinfo=IST).astimezone(datetime.UTC)
        return queryset.filter(sold_at__gte=start_utc)

    def filter_date_to(self, queryset, name, value):
        end_utc = datetime.datetime.combine(value, datetime.time.max, tzinfo=IST).astimezone(datetime.UTC)
        return queryset.filter(sold_at__lte=end_utc)

    def filter_q(self, queryset, name, value):
        q = (value or "").strip()
        if not q:
            return queryset
        if q.startswith("#") and q[1:].isdigit() and len(q[1:]) <= 9:
            return queryset.filter(sale_no=int(q[1:]))
        cond = Q(customer__name__icontains=q) | Q(note__icontains=q)
        if len(q) >= 3:
            cond |= Q(customer__phone__icontains=q)
        if q.isdigit() and len(q) <= 9:
            cond |= Q(sale_no=int(q))
        return queryset.filter(cond)
