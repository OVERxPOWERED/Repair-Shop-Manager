from django.contrib import admin

from .models import Sale, SaleCounter, SaleLine, SaleReturn, SaleReturnLine


@admin.register(SaleCounter)
class SaleCounterAdmin(admin.ModelAdmin):
    list_display = ("shop", "last_sale_no")


@admin.register(Sale)
class SaleAdmin(admin.ModelAdmin):
    list_display = ("sale_no", "shop", "kind", "status", "total_paise", "sold_at")
    list_filter = ("kind", "status", "shop")
    search_fields = ("sale_no", "customer__name", "customer__phone")


@admin.register(SaleLine)
class SaleLineAdmin(admin.ModelAdmin):
    list_display = ("sale", "description", "quantity", "unit_price_paise", "line_total_paise", "returned_qty")


@admin.register(SaleReturn)
class SaleReturnAdmin(admin.ModelAdmin):
    list_display = ("sale", "returned_value_paise", "refund_paise", "refund_mode", "created_at")


@admin.register(SaleReturnLine)
class SaleReturnLineAdmin(admin.ModelAdmin):
    list_display = ("sale_return", "sale_line", "quantity", "value_paise")
