from rest_framework.routers import DefaultRouter

from apps.devices.views import DeviceCategoryViewSet, DeviceViewSet

router = DefaultRouter()
router.register("devices", DeviceViewSet, basename="device")
router.register("device-categories", DeviceCategoryViewSet, basename="device-category")

urlpatterns = router.urls
