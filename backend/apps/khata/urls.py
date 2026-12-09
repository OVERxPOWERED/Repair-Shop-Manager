from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.khata import views

router = DefaultRouter()
router.register("expense-categories", views.ExpenseCategoryViewSet, basename="expense-category")
router.register("expenses", views.ExpenseViewSet, basename="expense")
router.register("recurring-expenses", views.RecurringExpenseViewSet, basename="recurring-expense")
router.register("register/sessions", views.RegisterSessionViewSet, basename="register-session")

urlpatterns = [
    path("register/current/", views.RegisterCurrentView.as_view(), name="register-current"),
    path("register/open/", views.RegisterOpenView.as_view(), name="register-open"),
    path("register/close/", views.RegisterCloseView.as_view(), name="register-close"),
    *router.urls,
]
