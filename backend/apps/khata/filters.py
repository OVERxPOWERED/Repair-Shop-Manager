import uuid

import django_filters

from apps.billing.models import PaymentMode
from apps.khata.models import Expense


class ExpenseFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="expense_date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="expense_date", lookup_expr="lte")
    category = django_filters.CharFilter(method="filter_category")
    paid_via = django_filters.ChoiceFilter(choices=PaymentMode.choices)

    class Meta:
        model = Expense
        fields = ["date_from", "date_to", "category", "paid_via"]

    def filter_category(self, queryset, name, value):
        if not value:
            return queryset
        val = value.strip()
        try:
            uid = uuid.UUID(val)
            return queryset.filter(category_id=uid)
        except ValueError:
            return queryset.filter(category__code=val)
