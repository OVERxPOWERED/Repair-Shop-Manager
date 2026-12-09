from django.contrib import admin

from apps.inventory.models import (
    Demand,
    Item,
    ItemCategory,
    ItemCompatibility,
    PriceHistory,
    StockMovement,
    StockPurchase,
    StockPurchaseLine,
    Supplier,
)


@admin.register(ItemCategory)
class ItemCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "code", "shop", "is_system", "is_active", "sort_order")
    list_filter = ("shop", "is_system", "is_active")


@admin.register(Supplier)
class SupplierAdmin(admin.ModelAdmin):
    list_display = ("name", "phone", "gstin", "shop")
    list_filter = ("shop",)


@admin.register(Item)
class ItemAdmin(admin.ModelAdmin):
    list_display = ("name", "brand", "sku", "qty_on_hand", "unit", "price_paise", "is_active", "shop")
    list_filter = ("shop", "is_active", "category")


@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):
    list_display = ("item", "kind", "quantity", "unit_cost_paise", "moved_at", "shop")
    list_filter = ("shop", "kind")


@admin.register(PriceHistory)
class PriceHistoryAdmin(admin.ModelAdmin):
    list_display = ("item", "supplier", "cost_paise", "recorded_at", "shop")
    list_filter = ("shop",)


@admin.register(StockPurchase)
class StockPurchaseAdmin(admin.ModelAdmin):
    list_display = ("bill_no", "supplier", "purchase_date", "total_paise", "amount_paid_paise", "paid_via", "shop")
    list_filter = ("shop", "paid_via", "purchase_date")


@admin.register(StockPurchaseLine)
class StockPurchaseLineAdmin(admin.ModelAdmin):
    list_display = ("purchase", "item", "quantity", "unit_cost_paise", "line_total_paise", "shop")
    list_filter = ("shop",)


@admin.register(ItemCompatibility)
class ItemCompatibilityAdmin(admin.ModelAdmin):
    list_display = ("item", "device_brand", "device_model", "shop")
    list_filter = ("shop",)


@admin.register(Demand)
class DemandAdmin(admin.ModelAdmin):
    list_display = ("item_text", "customer", "quantity", "status", "shop")
    list_filter = ("shop", "status")
