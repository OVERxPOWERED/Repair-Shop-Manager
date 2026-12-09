import uuid
from decimal import ROUND_HALF_UP, Decimal

from django.db import IntegrityError, transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from apps.audit.services import record_audit
from apps.billing.models import Invoice, InvoiceLine, Payment, PaymentMode
from apps.billing.payments import _resolve_register_session
from apps.billing.services import issue_invoice, issue_partial_credit_note
from apps.billing.tax import LineInput, compute_line, invoice_kind_for, is_intra_state, round_off
from apps.core.api.errors import DomainError
from apps.core.money import mul_qty
from apps.core.validators import validate_gstin, validate_state_code
from apps.customers.models import Customer
from apps.inventory.models import Item, StockMovement
from apps.inventory.stock import move_stock
from apps.pos.models import Sale, SaleCounter, SaleLine, SaleReturn, SaleReturnLine


def allocate_sale_no(shop) -> int:
    """Allocate the next sequential sale number for a shop inside the checkout transaction."""
    try:
        with transaction.atomic():
            counter, _ = SaleCounter.objects.get_or_create(shop=shop)
    except IntegrityError:
        counter = SaleCounter.objects.get(shop=shop)
    counter = SaleCounter.objects.select_for_update().get(pk=counter.pk)
    counter.last_sale_no += 1
    counter.save(update_fields=["last_sale_no"])
    return counter.last_sale_no


def sale_paid_paise(sale: Sale) -> int:
    """Net paid paise for a sale: IN minus OUT (refunds)."""
    agg = Payment.objects.filter(sale=sale, deleted_at__isnull=True).aggregate(
        inn=Sum("amount_paise", filter=Q(direction=Payment.Direction.IN)),
        out=Sum("amount_paise", filter=Q(direction=Payment.Direction.OUT)),
    )
    return (agg["inn"] or 0) - (agg["out"] or 0)


def sale_returned_value_paise(sale: Sale) -> int:
    """Total value returned across all returns on this sale."""
    return (
        SaleReturn.objects.filter(sale=sale, deleted_at__isnull=True).aggregate(s=Sum("returned_value_paise"))["s"] or 0
    )


def sale_balance_paise(sale: Sale) -> int:
    """Outstanding udhaar balance on a sale: (total - Σ returned_value) - (Σ in - Σ out)."""
    return (sale.total_paise - sale_returned_value_paise(sale)) - sale_paid_paise(sale)


def sale_negative_stock_items(sale: Sale) -> list[dict]:
    """Return unique item warnings for stock lines on ``sale`` whose item qty_on_hand < 0."""
    items_by_id: dict[str, dict] = {}
    prefetched = getattr(sale, "_prefetched_objects_cache", None) or {}
    if "lines" in prefetched:
        lines = [ln for ln in sale.lines.all() if ln.deleted_at is None and ln.item_id is not None]
    else:
        lines = sale.lines.filter(deleted_at__isnull=True, item__isnull=False).select_related("item")

    for line in lines:
        if line.item and not line.item.is_service and line.item.qty_on_hand < 0:
            items_by_id[str(line.item_id)] = {
                "item_id": str(line.item_id),
                "item_name": line.item.name,
                "qty_on_hand": f"{line.item.qty_on_hand:.3f}",
            }
    return list(items_by_id.values())


def _round_value_ratio(total_paise: int, numerator: Decimal, denominator: Decimal) -> int:
    return int((Decimal(total_paise) * numerator / denominator).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


@transaction.atomic
def checkout(
    *,
    shop,
    actor,
    kind: str = Sale.Kind.COUNTER,
    lines: list[dict],
    customer: Customer | None = None,
    payments: list[dict] | None = None,
    issue_invoice_flag: bool = False,
    customer_gstin: str = "",
    place_of_supply_state: str = "",
    idempotency_key,
    note: str = "",
    request=None,
    **kwargs,
) -> tuple[Sale, bool, list[dict]]:
    """
    Create a completed counter sale or Quick Bill in one atomic transaction:
    - Idempotent on (shop, idempotency_key)
    - Deducts stock via move_stock(kind="sale") for item lines (negative stock allowed with warning)
    - Computes GST / non-GST totals via billing.tax
    - Records split payments (linked to open register session; checks overpaid / payment_short)
    - Optionally creates & issues an immutable Invoice with sale set
    """
    # Accept alias keyword `issue_invoice` from callers matching the spec signature
    if "issue_invoice" in kwargs:
        issue_invoice_flag = bool(kwargs.pop("issue_invoice"))
    if kwargs:
        raise TypeError(f"Unexpected keyword arguments: {', '.join(kwargs.keys())}")

    if isinstance(idempotency_key, str):
        idempotency_key = uuid.UUID(idempotency_key)

    existing = Sale.objects.filter(shop=shop, idempotency_key=idempotency_key).first()
    if existing:
        return existing, True, sale_negative_stock_items(existing)

    if kind not in Sale.Kind.values:
        raise DomainError(
            "Invalid sale kind.",
            code="validation.failed",
            status=400,
            fields={"kind": ["Invalid sale kind."]},
        )

    if not lines:
        raise DomainError(
            "At least one line item is required.",
            code="sale.empty",
            status=400,
            fields={"lines": ["At least one line item is required."]},
        )

    if customer is not None and customer.shop_id != shop.id:
        raise DomainError(
            "Customer not found in this shop.",
            code="validation.failed",
            status=400,
            fields={"customer_id": ["Customer not found in this shop."]},
        )

    clean_gstin = (customer_gstin or "").strip().upper()
    if clean_gstin:
        validate_gstin(clean_gstin)

    clean_pos = (place_of_supply_state or "").strip()
    if clean_pos:
        validate_state_code(clean_pos)

    inv_kind = invoice_kind_for(shop)
    charge_tax = inv_kind == Invoice.Kind.TAX_INVOICE
    intra_state = is_intra_state(
        shop_state_code=shop.state_code,
        customer_gstin=clean_gstin,
        place_of_supply_state=clean_pos or shop.state_code,
    )

    prepared_lines: list[dict] = []
    subtotal_paise = 0
    total_discount_paise = 0
    taxable_paise = 0
    cgst_paise = 0
    sgst_paise = 0
    igst_paise = 0

    for idx, raw_line in enumerate(lines):
        inv_item = raw_line.get("item")
        item_id = raw_line.get("item_id")
        if inv_item is None and item_id is not None:
            inv_item = Item.objects.filter(shop=shop, id=item_id).first()
            if inv_item is None:
                raise DomainError(
                    "Item not found in this shop.",
                    code="validation.failed",
                    status=400,
                    fields={"lines": [f"Line {idx + 1}: item not found."]},
                )
        elif inv_item is not None and inv_item.shop_id != shop.id:
            raise DomainError(
                "Item not found in this shop.",
                code="validation.failed",
                status=400,
                fields={"lines": [f"Line {idx + 1}: item not found."]},
            )

        if kind == Sale.Kind.QUICK and inv_item is not None:
            raise DomainError(
                "Quick Bill lines cannot link to inventory items.",
                code="validation.failed",
                status=400,
                fields={"lines": [f"Line {idx + 1}: Quick Bill must be free text."]},
            )

        qty = Decimal(str(raw_line.get("quantity", "1")))
        if qty <= 0:
            raise DomainError(
                "Quantity must be greater than zero.",
                code="validation.failed",
                status=400,
                fields={"lines": [f"Line {idx + 1}: quantity must be greater than zero."]},
            )

        if inv_item is not None:
            desc = (raw_line.get("description") or "").strip() or inv_item.name
            unit_price = (
                int(raw_line["unit_price_paise"])
                if raw_line.get("unit_price_paise") is not None
                else inv_item.price_paise
            )
            unit_cost = inv_item.cost_paise
            tax_rate_bp = (
                int(raw_line["tax_rate_bp"]) if raw_line.get("tax_rate_bp") is not None else inv_item.tax_rate_bp
            )
            hsn_sac = (
                (raw_line.get("hsn_sac") if raw_line.get("hsn_sac") is not None else inv_item.hsn_sac) or ""
            ).strip()
        else:
            desc = (raw_line.get("description") or "").strip()
            if not desc:
                raise DomainError(
                    "Line description is required.",
                    code="validation.failed",
                    status=400,
                    fields={"lines": [f"Line {idx + 1}: description is required."]},
                )
            if raw_line.get("unit_price_paise") is None:
                raise DomainError(
                    "Unit price is required.",
                    code="validation.failed",
                    status=400,
                    fields={"lines": [f"Line {idx + 1}: unit_price_paise is required."]},
                )
            unit_price = int(raw_line["unit_price_paise"])
            unit_cost = 0
            tax_rate_bp = int(raw_line.get("tax_rate_bp") or 0)
            hsn_sac = (raw_line.get("hsn_sac") or "").strip()

        if unit_price < 0:
            raise DomainError(
                "Unit price cannot be negative.",
                code="validation.failed",
                status=400,
                fields={"lines": [f"Line {idx + 1}: unit price cannot be negative."]},
            )

        discount = int(raw_line.get("discount_paise") or 0)
        gross = mul_qty(unit_price, qty)
        if discount < 0 or discount > gross:
            raise DomainError(
                "Discount cannot exceed line gross amount.",
                code="validation.failed",
                status=400,
                fields={"lines": [f"Line {idx + 1}: invalid discount."]},
            )

        tax_res = compute_line(
            LineInput(
                quantity=qty,
                unit_price_paise=unit_price,
                discount_paise=discount,
                tax_rate_bp=tax_rate_bp,
                tax_inclusive=False,
            ),
            intra_state=intra_state,
            charge_tax=charge_tax,
        )

        subtotal_paise += gross
        total_discount_paise += discount
        taxable_paise += tax_res.taxable_paise
        cgst_paise += tax_res.cgst_paise
        sgst_paise += tax_res.sgst_paise
        igst_paise += tax_res.igst_paise

        prepared_lines.append(
            {
                "position": idx,
                "item": inv_item,
                "description": desc[:255],
                "quantity": qty,
                "unit_price_paise": unit_price,
                "discount_paise": discount,
                "unit_cost_paise": unit_cost,
                "tax_rate_bp": tax_rate_bp,
                "hsn_sac": hsn_sac[:16],
                "taxable_paise": tax_res.taxable_paise,
                "cgst_paise": tax_res.cgst_paise,
                "sgst_paise": tax_res.sgst_paise,
                "igst_paise": tax_res.igst_paise,
                "line_total_paise": tax_res.line_total_paise,
            }
        )

    pre_round = taxable_paise + cgst_paise + sgst_paise + igst_paise
    round_off_paise = round_off(pre_round, shop.round_off_enabled)
    total_paise = pre_round + round_off_paise

    payments_list = list(payments or [])
    paid_total = 0
    for idx, pay in enumerate(payments_list):
        mode = pay.get("mode")
        amount = pay.get("amount_paise")
        if mode not in PaymentMode.values:
            raise DomainError(
                "Invalid payment mode.",
                code="validation.failed",
                status=400,
                fields={"payments": [f"Payment {idx + 1}: invalid mode."]},
            )
        if isinstance(amount, bool) or not isinstance(amount, int) or amount <= 0:
            raise DomainError(
                "Payment amount must be greater than zero.",
                code="validation.failed",
                status=400,
                fields={"payments": [f"Payment {idx + 1}: amount must be positive."]},
            )
        paid_total += amount

    if paid_total > total_paise:
        raise DomainError(
            "Total payments cannot exceed sale total.",
            code="sale.overpaid",
            status=400,
            fields={"payments": ["Total payments cannot exceed sale total."]},
        )

    if paid_total < total_paise and customer is None:
        raise DomainError(
            "Customer is required when payment is less than sale total.",
            code="sale.payment_short",
            status=400,
            fields={"payments": ["Customer is required to leave a balance as udhaar."]},
        )

    sale_no = allocate_sale_no(shop)
    now = timezone.now()

    sale = Sale.objects.create(
        shop=shop,
        sale_no=sale_no,
        kind=kind,
        customer=customer,
        status=Sale.Status.COMPLETED,
        subtotal_paise=subtotal_paise,
        discount_paise=total_discount_paise,
        taxable_paise=taxable_paise,
        cgst_paise=cgst_paise,
        sgst_paise=sgst_paise,
        igst_paise=igst_paise,
        round_off_paise=round_off_paise,
        total_paise=total_paise,
        sold_by=actor,
        sold_at=now,
        note=(note or "").strip(),
        idempotency_key=idempotency_key,
        created_by=actor,
    )

    neg_by_item: dict[str, dict] = {}
    for line_data in prepared_lines:
        inv_item = line_data["item"]
        SaleLine.objects.create(
            shop=shop,
            sale=sale,
            created_by=actor,
            **line_data,
        )
        if inv_item is not None and not inv_item.is_service:
            movement = move_stock(
                shop=shop,
                item=inv_item,
                kind=StockMovement.Kind.SALE,
                quantity=-line_data["quantity"],
                actor=actor,
                unit_cost_paise=line_data["unit_cost_paise"],
                ref_type="sale",
                ref_id=sale.id,
                note=f"Sale #{sale.sale_no}",
            )
            if movement.item.qty_on_hand < 0:
                neg_by_item[str(movement.item_id)] = {
                    "item_id": str(movement.item_id),
                    "item_name": movement.item.name,
                    "qty_on_hand": f"{movement.item.qty_on_hand:.3f}",
                }

    for idx, pay in enumerate(payments_list):
        mode = pay["mode"]
        open_session = _resolve_register_session(shop=shop, mode=mode)
        sub_key = uuid.uuid5(idempotency_key, f"pay:{idx}")
        Payment.objects.create(
            shop=shop,
            sale=sale,
            customer=customer,
            direction=Payment.Direction.IN,
            mode=mode,
            amount_paise=pay["amount_paise"],
            reference=(pay.get("reference") or "").strip(),
            received_by=actor,
            received_at=now,
            register_session=open_session,
            idempotency_key=sub_key,
            notes=f"Sale #{sale.sale_no}",
            created_by=actor,
        )

    if issue_invoice_flag:
        invoice = Invoice.objects.create(
            shop=shop,
            sale=sale,
            customer=customer,
            kind=inv_kind,
            status=Invoice.Status.DRAFT,
            place_of_supply_state=clean_pos or shop.state_code or "",
            customer_gstin=clean_gstin,
            notes=sale.note,
            terms=getattr(shop, "default_terms", "") or "",
            created_by=actor,
        )
        for line_data in prepared_lines:
            InvoiceLine.objects.create(
                shop=shop,
                invoice=invoice,
                position=line_data["position"],
                description=line_data["description"],
                hsn_sac=line_data["hsn_sac"][:8],
                quantity=line_data["quantity"],
                unit_price_paise=line_data["unit_price_paise"],
                discount_paise=line_data["discount_paise"],
                tax_inclusive=False,
                tax_rate_bp=line_data["tax_rate_bp"],
                taxable_paise=line_data["taxable_paise"],
                cgst_paise=line_data["cgst_paise"],
                sgst_paise=line_data["sgst_paise"],
                igst_paise=line_data["igst_paise"],
                line_total_paise=line_data["line_total_paise"],
                created_by=actor,
            )
        issued_inv = issue_invoice(invoice=invoice, actor=actor, request=request)
        sale.invoice = issued_inv
        sale.save(update_fields=["invoice", "updated_at"])

    record_audit(
        action="sale.completed",
        entity=sale,
        actor=actor,
        shop=shop,
        request=request,
        after={
            "sale_no": sale.sale_no,
            "kind": sale.kind,
            "customer_id": str(customer.id) if customer else None,
            "total_paise": sale.total_paise,
            "paid_paise": paid_total,
            "invoice_id": str(sale.invoice_id) if sale.invoice_id else None,
        },
    )

    return sale, False, list(neg_by_item.values())


@transaction.atomic
def return_sale_items(
    *,
    shop,
    actor,
    sale: Sale,
    lines: list[dict],
    refund_mode: str,
    reason: str,
    idempotency_key,
    request=None,
) -> tuple[SaleReturn, Sale, bool]:
    """
    Process a partial or full return on a sale:
    - Idempotent on (shop, idempotency_key)
    - Locks the sale and sale lines
    - Validates return quantities <= sold - already returned (sale.return_exceeds)
    - Returns physical item stock via move_stock(kind="return_in")
    - Computes refund = max(0, net_paid - (total - Σ returned_value incl. this return))
    - Issues refund Payment(direction=out, key=uuid5(idempotency_key, 'refund')) if refund > 0
    - Issues a credit note for the returned lines only if the sale has an issued invoice
    - Marks sale status=returned if all lines are fully returned
    """
    if idempotency_key is None:
        raise DomainError(
            "Idempotency key is required.",
            code="idempotency.key_required",
            status=400,
            fields={"idempotency_key": ["Idempotency key is required."]},
        )
    if isinstance(idempotency_key, str):
        idempotency_key = uuid.UUID(idempotency_key)

    locked_sale = Sale.objects.select_for_update().get(id=sale.id, shop=shop)
    existing = SaleReturn.objects.filter(shop=shop, idempotency_key=idempotency_key).select_related("sale").first()
    if existing:
        target_sale = locked_sale if existing.sale_id == locked_sale.id else existing.sale
        return existing, target_sale, True

    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise DomainError(
            "Reason is required for a return.",
            code="validation.failed",
            status=400,
            fields={"reason": ["Reason is required."]},
        )

    if refund_mode not in PaymentMode.values:
        raise DomainError(
            "Invalid refund mode.",
            code="validation.failed",
            status=400,
            fields={"refund_mode": ["Invalid refund mode."]},
        )

    if not lines:
        raise DomainError(
            "At least one line to return is required.",
            code="validation.failed",
            status=400,
            fields={"lines": ["At least one line is required."]},
        )

    sale_lines_by_id = {
        str(ln.id): ln
        for ln in SaleLine.objects.select_for_update(of=("self",))
        .filter(shop=shop, sale=locked_sale, deleted_at__isnull=True)
        .select_related("item")
    }

    seen_line_ids: set[str] = set()
    return_specs: list[tuple[SaleLine, Decimal, int, int]] = []
    returned_value_paise = 0

    for idx, entry in enumerate(lines):
        line_id = str(entry.get("sale_line_id") or "")
        if not line_id or line_id not in sale_lines_by_id:
            raise DomainError(
                "Sale line not found.",
                code="validation.failed",
                status=400,
                fields={"lines": [f"Line {idx + 1}: sale_line_id not found on this sale."]},
            )
        if line_id in seen_line_ids:
            raise DomainError(
                "Duplicate sale line in return request.",
                code="validation.failed",
                status=400,
                fields={"lines": ["Duplicate sale_line_id in return request."]},
            )
        seen_line_ids.add(line_id)

        qty = Decimal(str(entry.get("quantity") or "0"))
        if qty <= 0:
            raise DomainError(
                "Return quantity must be greater than zero.",
                code="validation.failed",
                status=400,
                fields={"lines": [f"Line {idx + 1}: quantity must be greater than zero."]},
            )

        sale_line = sale_lines_by_id[line_id]
        remaining = sale_line.quantity - sale_line.returned_qty
        if qty > remaining:
            raise DomainError(
                "Return quantity exceeds remaining sold quantity.",
                code="sale.return_exceeds",
                status=400,
                fields={"lines": [f"Cannot return {qty}; only {remaining} remaining."]},
            )

        if qty == remaining and sale_line.returned_qty > 0:
            prior_line_val = (
                SaleReturnLine.objects.filter(sale_line=sale_line, deleted_at__isnull=True).aggregate(
                    s=Sum("value_paise")
                )["s"]
                or 0
            )
            line_val = max(0, sale_line.line_total_paise - prior_line_val)
        elif qty == sale_line.quantity:
            line_val = sale_line.line_total_paise
        else:
            line_val = _round_value_ratio(sale_line.line_total_paise, qty, sale_line.quantity)

        line_discount = (
            sale_line.discount_paise
            if qty == sale_line.quantity
            else _round_value_ratio(sale_line.discount_paise, qty, sale_line.quantity)
        )

        returned_value_paise += line_val
        return_specs.append((sale_line, qty, line_val, line_discount))

    prior_returned_total = sale_returned_value_paise(locked_sale)
    net_paid = sale_paid_paise(locked_sale)

    # Check if every line of the sale is now fully returned
    all_returned = all(
        (ln.returned_qty + next((q for sl, q, _, _ in return_specs if sl.id == ln.id), Decimal("0"))) >= ln.quantity
        for ln in sale_lines_by_id.values()
    )
    if all_returned and locked_sale.round_off_paise != 0:
        residual = locked_sale.total_paise - (prior_returned_total + returned_value_paise)
        if abs(residual) <= abs(locked_sale.round_off_paise) + 1:
            returned_value_paise = max(0, returned_value_paise + residual)

    total_returned_after = prior_returned_total + returned_value_paise
    remaining_billable = max(0, locked_sale.total_paise - total_returned_after)
    refund_paise = max(0, net_paid - remaining_billable)

    sale_return = SaleReturn.objects.create(
        shop=shop,
        sale=locked_sale,
        reason=clean_reason,
        returned_value_paise=returned_value_paise,
        refund_paise=refund_paise,
        refund_mode=refund_mode,
        idempotency_key=idempotency_key,
        created_by=actor,
    )

    credit_note_lines_data: list[dict] = []
    for sale_line, qty, line_val, line_discount in return_specs:
        SaleReturnLine.objects.create(
            shop=shop,
            sale_return=sale_return,
            sale_line=sale_line,
            quantity=qty,
            value_paise=line_val,
            created_by=actor,
        )
        sale_line.returned_qty = sale_line.returned_qty + qty
        sale_line.save(update_fields=["returned_qty", "updated_at"])

        if sale_line.item_id is not None and sale_line.item and not sale_line.item.is_service:
            move_stock(
                shop=shop,
                item=sale_line.item,
                kind=StockMovement.Kind.RETURN_IN,
                quantity=qty,
                actor=actor,
                unit_cost_paise=sale_line.unit_cost_paise,
                ref_type="sale_return",
                ref_id=sale_return.id,
                note=f"Return from Sale #{locked_sale.sale_no}: {clean_reason}",
            )

        credit_note_lines_data.append(
            {
                "description": sale_line.description,
                "hsn_sac": sale_line.hsn_sac[:8],
                "quantity": qty,
                "unit_price_paise": sale_line.unit_price_paise,
                "discount_paise": line_discount,
                "tax_inclusive": False,
                "tax_rate_bp": sale_line.tax_rate_bp,
            }
        )

    if refund_paise > 0:
        open_session = _resolve_register_session(shop=shop, mode=refund_mode)
        Payment.objects.create(
            shop=shop,
            sale=locked_sale,
            invoice=locked_sale.invoice,
            customer=locked_sale.customer,
            direction=Payment.Direction.OUT,
            mode=refund_mode,
            amount_paise=refund_paise,
            reference="",
            received_by=actor,
            received_at=timezone.now(),
            register_session=open_session,
            idempotency_key=uuid.uuid5(idempotency_key, "refund"),
            notes=f"Return refund for Sale #{locked_sale.sale_no}: {clean_reason}",
            created_by=actor,
        )
        if locked_sale.invoice_id:
            inv = locked_sale.invoice
            inn = (
                inv.payments.filter(direction=Payment.Direction.IN, deleted_at__isnull=True).aggregate(
                    Sum("amount_paise")
                )["amount_paise__sum"]
                or 0
            )
            out = (
                inv.payments.filter(direction=Payment.Direction.OUT, deleted_at__isnull=True).aggregate(
                    Sum("amount_paise")
                )["amount_paise__sum"]
                or 0
            )
            inv.amount_paid_paise = max(0, inn - out)
            inv.save(update_fields=["amount_paid_paise", "updated_at", "version"])

    if locked_sale.invoice_id and locked_sale.invoice.status == Invoice.Status.ISSUED:
        cn = issue_partial_credit_note(
            original_invoice=locked_sale.invoice,
            lines_data=credit_note_lines_data,
            actor=actor,
            reason=clean_reason,
            sale=locked_sale,
            request=request,
        )
        sale_return.credit_note = cn
        sale_return.save(update_fields=["credit_note", "updated_at"])

    if not locked_sale.lines.filter(deleted_at__isnull=True, returned_qty__lt=F("quantity")).exists():
        locked_sale.status = Sale.Status.RETURNED
        locked_sale.version += 1
        locked_sale.save(update_fields=["status", "version", "updated_at"])

    record_audit(
        action="sale.returned",
        entity=locked_sale,
        actor=actor,
        shop=shop,
        request=request,
        after={
            "sale_return_id": str(sale_return.id),
            "returned_value_paise": returned_value_paise,
            "refund_paise": refund_paise,
            "refund_mode": refund_mode,
            "credit_note_id": str(sale_return.credit_note_id) if sale_return.credit_note_id else None,
            "status": locked_sale.status,
            "reason": clean_reason,
        },
    )

    return sale_return, locked_sale, False
