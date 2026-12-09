"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { usePermission } from "@/lib/auth/store";
import { useShopSettings } from "@/features/settings/api";
import { errorMessage } from "@/lib/api/errors";
import {
  useCreateItem,
  useCreateItemCategory,
  useItemCategories,
  useUpdateItem,
  type Item,
} from "./api";
import { BarcodeScanButton } from "./BarcodeScanButton";
import { GST_RATE_OPTIONS_BP, UNIT_OPTIONS, itemCategoryLabel } from "./utils";

export interface ItemFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item?: Item | null;
  onSaved?: (item: Item) => void;
}

export function ItemFormSheet({ open, onOpenChange, item = null, onSaved }: ItemFormSheetProps) {
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tRoot = useTranslations();

  const canSeeCost = usePermission("money.see_cost_profit");
  const { data: shopSettings } = useShopSettings();
  const gstEnabled = Boolean(shopSettings?.gst_enabled);

  const { data: categories = [] } = useItemCategories({ activeOnly: true, enabled: open });
  const createItemMutation = useCreateItem();
  const updateItemMutation = useUpdateItem();
  const createCategoryMutation = useCreateItemCategory();

  const isEditing = Boolean(item);

  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [brand, setBrand] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [unit, setUnit] = useState("pcs");
  const [pricePaise, setPricePaise] = useState(0);
  const [costPaise, setCostPaise] = useState(0);
  const [taxRateBp, setTaxRateBp] = useState(1800);
  const [hsnSac, setHsnSac] = useState("");
  const [reorderLevel, setReorderLevel] = useState("0");
  const [openingStock, setOpeningStock] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setAddingCategory(false);
    setNewCategoryName("");
    if (item) {
      setName(item.name);
      setCategoryId(item.category_id ?? "");
      setBrand(item.brand || "");
      setSku(item.sku || "");
      setBarcode(item.barcode || "");
      setUnit(item.unit || "pcs");
      setPricePaise(item.price_paise ?? 0);
      setCostPaise(item.cost_paise ?? 0);
      setTaxRateBp(item.tax_rate_bp ?? 1800);
      setHsnSac(item.hsn_sac || "");
      setReorderLevel(item.reorder_level ? String(Number(item.reorder_level)) : "0");
      setOpeningStock("");
    } else {
      setName("");
      setCategoryId("");
      setBrand("");
      setSku("");
      setBarcode("");
      setUnit("pcs");
      setPricePaise(0);
      setCostPaise(0);
      setTaxRateBp(1800);
      setHsnSac("");
      setReorderLevel("0");
      setOpeningStock("");
    }
  }, [open, item]);

  const handleAddCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    try {
      const created = await createCategoryMutation.mutateAsync({ name: trimmed });
      setCategoryId(created.id);
      setNewCategoryName("");
      setAddingCategory(false);
      toast.success(t("categoryCreated"));
    } catch (err) {
      toast.error(errorMessage(tRoot, err));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("itemNameRequired"));
      return;
    }

    const reorderTrimmed = reorderLevel.trim() || "0";
    if (!/^\d+(?:\.\d{1,3})?$/.test(reorderTrimmed)) {
      setError(t("invalidQuantity"));
      return;
    }

    const openingTrimmed = openingStock.trim();
    if (!isEditing && openingTrimmed && !/^\d+(?:\.\d{1,3})?$/.test(openingTrimmed)) {
      setError(t("invalidQuantity"));
      return;
    }

    try {
      let saved: Item;
      if (isEditing && item) {
        saved = await updateItemMutation.mutateAsync({
          id: item.id,
          version: item.version,
          data: {
            name: trimmedName,
            category_id: categoryId || null,
            brand: brand.trim(),
            sku: sku.trim(),
            barcode: barcode.trim(),
            unit: unit.trim() || "pcs",
            price_paise: pricePaise,
            ...(canSeeCost ? { cost_paise: costPaise } : {}),
            ...(gstEnabled ? { tax_rate_bp: taxRateBp, hsn_sac: hsnSac.trim() } : {}),
            reorder_level: reorderTrimmed,
          },
        });
        toast.success(t("itemUpdated"));
      } else {
        saved = await createItemMutation.mutateAsync({
          name: trimmedName,
          category_id: categoryId || null,
          brand: brand.trim(),
          sku: sku.trim(),
          barcode: barcode.trim(),
          unit: unit.trim() || "pcs",
          price_paise: pricePaise,
          ...(canSeeCost ? { cost_paise: costPaise } : {}),
          ...(gstEnabled ? { tax_rate_bp: taxRateBp, hsn_sac: hsnSac.trim() } : {}),
          reorder_level: reorderTrimmed,
          ...(openingTrimmed && Number(openingTrimmed) > 0
            ? { opening_stock: openingTrimmed }
            : {}),
        });
        toast.success(t("itemCreated"));
      }
      onOpenChange(false);
      onSaved?.(saved);
    } catch (err) {
      setError(errorMessage(tRoot, err));
    }
  };

  const isPending = createItemMutation.isPending || updateItemMutation.isPending;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[90vh] overflow-y-auto px-4 pb-6 pt-5">
        <SheetHeader className="text-left pb-3">
          <SheetTitle className="text-base font-bold">
            {isEditing ? t("editPartTitle") : t("addPartTitle")}
          </SheetTitle>
          <SheetDescription className="text-xs text-neutral-500">
            {isEditing ? t("editPartDesc") : t("addPartDesc")}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          {/* Name */}
          <div className="space-y-1.5">
            <Label htmlFor="item-name" className="text-xs font-semibold text-neutral-700">
              {t("partName")} *
            </Label>
            <Input
              id="item-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("partNamePlaceholder")}
              className="h-11 rounded-xl"
              required
            />
          </div>

          {/* Category */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="item-category" className="text-xs font-semibold text-neutral-700">
                {t("category")}
              </Label>
              <button
                type="button"
                onClick={() => setAddingCategory((v) => !v)}
                className="text-xs font-semibold text-sky-700 hover:text-sky-800 flex items-center gap-0.5"
              >
                <Plus className="w-3.5 h-3.5" />
                {t("newCategory")}
              </button>
            </div>
            {addingCategory && (
              <div className="flex items-center gap-2 pb-1">
                <Input
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder={t("newCategoryPlaceholder")}
                  className="h-10 rounded-xl text-sm"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddCategory}
                  disabled={createCategoryMutation.isPending || !newCategoryName.trim()}
                  className="h-10 rounded-xl px-3"
                >
                  {createCategoryMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    tCommon("save")
                  )}
                </Button>
              </div>
            )}
            <select
              id="item-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full h-11 rounded-xl border border-neutral-200 bg-white px-3 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
            >
              <option value="">{t("uncategorized")}</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {itemCategoryLabel(cat, t)}
                </option>
              ))}
            </select>
          </div>

          {/* Brand & Unit */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="item-brand" className="text-xs font-semibold text-neutral-700">
                {t("brand")}
              </Label>
              <Input
                id="item-brand"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder={t("brandPlaceholder")}
                className="h-11 rounded-xl"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-neutral-700">{t("unit")}</Label>
              <div className="grid grid-cols-4 gap-1">
                {UNIT_OPTIONS.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnit(u)}
                    className={`h-11 rounded-xl text-xs font-bold border transition-colors ${
                      unit === u
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* SKU & Barcode */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="item-sku" className="text-xs font-semibold text-neutral-700">
                {t("sku")}
              </Label>
              <Input
                id="item-sku"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder={t("skuPlaceholder")}
                className="h-11 rounded-xl font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="item-barcode" className="text-xs font-semibold text-neutral-700">
                {t("barcode")}
              </Label>
              <div className="flex items-center gap-1.5">
                <Input
                  id="item-barcode"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder={t("barcodePlaceholder")}
                  className="h-11 rounded-xl font-mono text-xs"
                />
                <BarcodeScanButton
                  onScan={(code) => setBarcode(code)}
                  className="h-11 px-2.5 rounded-xl"
                />
              </div>
            </div>
          </div>

          {/* Sale price & Cost price */}
          <div className={`grid gap-3 ${canSeeCost ? "grid-cols-2" : "grid-cols-1"}`}>
            <div className="space-y-1.5">
              <Label htmlFor="item-price" className="text-xs font-semibold text-neutral-700">
                {t("salePrice")}
              </Label>
              <MoneyInput
                id="item-price"
                value={pricePaise}
                onChange={setPricePaise}
                className="h-11 rounded-xl"
              />
            </div>
            {canSeeCost && (
              <div className="space-y-1.5">
                <Label htmlFor="item-cost" className="text-xs font-semibold text-neutral-700">
                  {t("costPrice")}
                </Label>
                <MoneyInput
                  id="item-cost"
                  value={costPaise}
                  onChange={setCostPaise}
                  className="h-11 rounded-xl"
                />
              </div>
            )}
          </div>

          {/* GST fields only when shop has GST enabled */}
          {gstEnabled && (
            <div className="space-y-3 p-3 rounded-2xl bg-neutral-50 border border-neutral-200/80">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("gstRate")}</Label>
                <div className="grid grid-cols-5 gap-1.5">
                  {GST_RATE_OPTIONS_BP.map((bp) => (
                    <button
                      key={bp}
                      type="button"
                      onClick={() => setTaxRateBp(bp)}
                      className={`h-9 rounded-lg text-xs font-bold border transition-colors ${
                        taxRateBp === bp
                          ? "bg-neutral-900 text-white border-neutral-900"
                          : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100"
                      }`}
                    >
                      {bp / 100}%
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-hsn" className="text-xs font-semibold text-neutral-700">
                  {t("hsnSac")}
                </Label>
                <Input
                  id="item-hsn"
                  value={hsnSac}
                  onChange={(e) => setHsnSac(e.target.value)}
                  placeholder="8517"
                  className="h-10 rounded-xl font-mono text-xs bg-white"
                />
              </div>
            </div>
          )}

          {/* Reorder level & Opening stock */}
          <div className={`grid gap-3 ${!isEditing ? "grid-cols-2" : "grid-cols-1"}`}>
            <div className="space-y-1.5">
              <Label htmlFor="item-reorder" className="text-xs font-semibold text-neutral-700">
                {t("reorderLevel")}
              </Label>
              <Input
                id="item-reorder"
                type="text"
                inputMode="decimal"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value.replace(/[^0-9.]/g, ""))}
                placeholder="0"
                className="h-11 rounded-xl"
              />
            </div>

            {!isEditing && (
              <div className="space-y-1.5">
                <Label htmlFor="item-opening-stock" className="text-xs font-semibold text-neutral-700">
                  {t("openingStock")}
                </Label>
                <Input
                  id="item-opening-stock"
                  type="text"
                  inputMode="decimal"
                  value={openingStock}
                  onChange={(e) => setOpeningStock(e.target.value.replace(/[^0-9.]/g, ""))}
                  placeholder="0"
                  className="h-11 rounded-xl"
                />
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1 h-11 rounded-xl"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={isPending}
              className="flex-1 h-11 rounded-xl font-bold"
            >
              {isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {tCommon("submitting")}
                </>
              ) : (
                tCommon("save")
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
