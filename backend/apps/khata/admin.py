from django.contrib import admin

from apps.khata.models import CashRegisterSession, CustomerLedgerEntry, Expense, ExpenseCategory, RecurringExpense


@admin.register(ExpenseCategory)
class ExpenseCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "code", "shop", "is_system", "is_active", "sort_order")
    list_filter = ("is_system", "is_active")


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = ("category", "amount_paise", "expense_date", "paid_via", "shop")
    list_filter = ("paid_via", "expense_date")


@admin.register(RecurringExpense)
class RecurringExpenseAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "amount_paise", "day_of_month", "is_active", "last_generated_for")


@admin.register(CashRegisterSession)
class CashRegisterSessionAdmin(admin.ModelAdmin):
    list_display = ("shop", "opened_at", "closed_at", "opening_cash_paise", "expected_cash_paise", "counted_cash_paise")


@admin.register(CustomerLedgerEntry)
class CustomerLedgerEntryAdmin(admin.ModelAdmin):
    list_display = ("customer", "kind", "amount_paise", "entry_date", "shop", "created_by")
    list_filter = ("kind", "entry_date")
