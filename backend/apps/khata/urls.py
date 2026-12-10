from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.khata import views

router = DefaultRouter()
router.register("expense-categories", views.ExpenseCategoryViewSet, basename="expense-category")
router.register("expenses", views.ExpenseViewSet, basename="expense")
router.register("recurring-expenses", views.RecurringExpenseViewSet, basename="recurring-expense")
router.register("register/sessions", views.RegisterSessionViewSet, basename="register-session")
router.register("dues", views.DuesViewSet, basename="dues")

urlpatterns = [
    path("register/current/", views.RegisterCurrentView.as_view(), name="register-current"),
    path("register/open/", views.RegisterOpenView.as_view(), name="register-open"),
    path("register/close/", views.RegisterCloseView.as_view(), name="register-close"),
    path("customers/<uuid:pk>/ledger/", views.CustomerLedgerView.as_view(), name="customer-ledger"),
    path(
        "customers/<uuid:pk>/ledger/collect/",
        views.CustomerLedgerCollectView.as_view(),
        name="customer-ledger-collect",
    ),
    path(
        "customers/<uuid:pk>/ledger/entries/",
        views.CustomerLedgerEntriesView.as_view(),
        name="customer-ledger-entries",
    ),
    path("khata/summary/", views.KhataSummaryView.as_view(), name="khata-summary"),
    *router.urls,
]
