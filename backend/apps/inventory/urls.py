from rest_framework.routers import DefaultRouter

from apps.inventory.views import (
    ItemCategoryViewSet,
    ItemViewSet,
    StockPurchaseViewSet,
    SupplierViewSet,
)

router = DefaultRouter()
router.register("item-categories", ItemCategoryViewSet, basename="item-category")
router.register("suppliers", SupplierViewSet, basename="supplier")
router.register("items", ItemViewSet, basename="item")
router.register("stock-purchases", StockPurchaseViewSet, basename="stock-purchase")

urlpatterns = router.urls
