import uuid

import django_filters
from django.db.models import F, Q

from apps.inventory.models import Item, StockPurchase, Supplier


class ItemFilter(django_filters.FilterSet):
    q = django_filters.CharFilter(method="filter_q")
    category = django_filters.CharFilter(method="filter_category")
    low_stock = django_filters.BooleanFilter(method="filter_low_stock")
    is_active = django_filters.BooleanFilter(field_name="is_active")
    barcode = django_filters.CharFilter(method="filter_barcode")

    class Meta:
        model = Item
        fields = ["q", "category", "low_stock", "is_active", "barcode"]

    def filter_q(self, queryset, name, value):
        v = (value or "").strip()
        if not v:
            return queryset
        return queryset.filter(
            Q(name__icontains=v) | Q(brand__icontains=v) | Q(sku__icontains=v) | Q(barcode__icontains=v)
        )

    def filter_category(self, queryset, name, value):
        v = (value or "").strip()
        if not v:
            return queryset
        try:
            uid = uuid.UUID(v)
            return queryset.filter(category_id=uid)
        except ValueError:
            return queryset.filter(category__code=v)

    def filter_low_stock(self, queryset, name, value):
        if value is True:
            return queryset.filter(reorder_level__gt=0, qty_on_hand__lte=F("reorder_level"))
        return queryset

    def filter_barcode(self, queryset, name, value):
        v = (value or "").strip()
        if not v:
            return queryset
        return queryset.filter(barcode=v)


class SupplierFilter(django_filters.FilterSet):
    q = django_filters.CharFilter(method="filter_q")

    class Meta:
        model = Supplier
        fields = ["q"]

    def filter_q(self, queryset, name, value):
        v = (value or "").strip()
        if not v:
            return queryset
        return queryset.filter(Q(name__icontains=v) | Q(phone__icontains=v))


class StockPurchaseFilter(django_filters.FilterSet):
    supplier = django_filters.UUIDFilter(field_name="supplier_id")
    date_from = django_filters.DateFilter(field_name="purchase_date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="purchase_date", lookup_expr="lte")
    q = django_filters.CharFilter(method="filter_q")

    class Meta:
        model = StockPurchase
        fields = ["supplier", "date_from", "date_to", "q"]

    def filter_q(self, queryset, name, value):
        v = (value or "").strip()
        if not v:
            return queryset
        return queryset.filter(Q(bill_no__icontains=v) | Q(supplier__name__icontains=v))
