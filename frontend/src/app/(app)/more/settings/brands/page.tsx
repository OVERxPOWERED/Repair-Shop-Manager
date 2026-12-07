"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Plus,
  Edit2,
  Trash2,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Tag,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePermission } from "@/lib/auth/store";
import { ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import {
  useBrands,
  useCreateBrand,
  useUpdateBrand,
  useDeleteBrand,
  type ShopBrand,
} from "@/features/settings/api";
import {
  useDeviceCategories,
  categoryLabel,
  formatCategoryCode,
} from "@/features/devices/categories";

export default function BrandsSettingsPage() {
  const router = useRouter();
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const tErrors = useTranslations("errors");
  const tRoot = useTranslations();
  const canEdit = usePermission("shop.settings");

  const { data: categories = [] } = useDeviceCategories();
  const activeCategories = useMemo(
    () => categories.filter((c) => c.is_active),
    [categories],
  );

  const [activeCategory, setActiveCategory] = useState("all");
  const { data: brands = [], isLoading, error, refetch } = useBrands(
    activeCategory === "all" ? undefined : activeCategory
  );

  const createMutation = useCreateBrand();
  const updateMutation = useUpdateBrand();
  const deleteMutation = useDeleteBrand();

  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<ShopBrand | null>(null);
  const [deletingBrand, setDeletingBrand] = useState<ShopBrand | null>(null);

  const [formCategory, setFormCategory] = useState("");
  const [formName, setFormName] = useState("");
  const [formActive, setFormActive] = useState(true);
  const [formSortOrder, setFormSortOrder] = useState(0);

  const filterCategories = useMemo(() => {
    const seen = new Set(activeCategories.map((c) => c.code));
    const extras = categories.filter(
      (c) => !seen.has(c.code) && (c.code === activeCategory || brands.some((b) => b.device_category === c.code)),
    );
    return [...activeCategories, ...extras];
  }, [activeCategories, categories, activeCategory, brands]);

  const editCategories = useMemo(() => {
    if (!editingBrand) return activeCategories;
    if (activeCategories.some((c) => c.code === editingBrand.device_category)) {
      return activeCategories;
    }
    const inactiveCat = categories.find((c) => c.code === editingBrand.device_category);
    return inactiveCat ? [...activeCategories, inactiveCat] : activeCategories;
  }, [activeCategories, categories, editingBrand]);

  const openAddDialog = () => {
    const isFilterActive = activeCategories.some((c) => c.code === activeCategory);
    setFormCategory(isFilterActive ? activeCategory : (activeCategories[0]?.code ?? ""));
    setFormName("");
    setFormActive(true);
    setFormSortOrder(brands.length * 10);
    setAddDialogOpen(true);
  };

  const openEditDialog = (b: ShopBrand) => {
    setEditingBrand(b);
    setFormCategory(b.device_category);
    setFormName(b.name);
    setFormActive(b.is_active);
    setFormSortOrder(b.sort_order);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      toast.error(t("brands.nameRequired"));
      return;
    }
    if (!formCategory) {
      toast.error(t("brands.categoryRequired"));
      return;
    }
    try {
      await createMutation.mutateAsync({
        device_category: formCategory,
        name: formName.trim(),
        is_active: formActive,
        sort_order: formSortOrder,
      });
      toast.success(t("brands.added"));
      setAddDialogOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? errorMessage(tRoot, err) : t("brands.addFailed");
      toast.error(msg);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBrand || !formName.trim()) return;

    try {
      await updateMutation.mutateAsync({
        id: editingBrand.id,
        data: {
          device_category: formCategory,
          name: formName.trim(),
          is_active: formActive,
          sort_order: formSortOrder,
        },
      });
      toast.success(t("brands.saved"));
      setEditingBrand(null);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? errorMessage(tRoot, err) : t("brands.updateFailed");
      toast.error(msg);
    }
  };

  const handleDelete = async () => {
    if (!deletingBrand) return;
    try {
      await deleteMutation.mutateAsync(deletingBrand.id);
      toast.success(t("brands.deleted"));
      setDeletingBrand(null);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? errorMessage(tRoot, err) : t("brands.deleteFailed");
      toast.error(msg);
    }
  };

  const getCategoryLabel = (code: string) => {
    if (code === "all") return t("brands.categories.all");
    const found = categories.find((c) => c.code === code);
    return found ? categoryLabel(tRoot, found) : formatCategoryCode(code);
  };

  const sortedBrands = [...brands].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  return (
    <div className="min-h-screen bg-neutral-50 pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-4 py-3.5">
        <div className="max-w-xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="w-9 h-9 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600 hover:bg-neutral-200 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-neutral-900">{t("brands.title")}</h1>
              <p className="text-xs text-neutral-500">{t("brands.subtitle")}</p>
            </div>
          </div>
          {canEdit && (
            <Button
              onClick={openAddDialog}
              size="sm"
              className="rounded-xl text-xs font-semibold bg-neutral-900 text-white hover:bg-neutral-800"
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              {t("brands.addBrand")}
            </Button>
          )}
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        {/* Permission Notice */}
        {!canEdit && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{t("brands.noEditPermission")}</span>
          </div>
        )}

        {/* Category Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveCategory("all")}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
              activeCategory === "all"
                ? "bg-neutral-900 text-white shadow-sm"
                : "bg-white text-neutral-600 border border-neutral-200 hover:bg-neutral-100"
            }`}
          >
            {t("brands.categories.all")}
          </button>
          {filterCategories.map((cat) => {
            const isSelected = activeCategory === cat.code;
            return (
              <button
                key={cat.code}
                type="button"
                onClick={() => setActiveCategory(cat.code)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                  isSelected
                    ? "bg-neutral-900 text-white shadow-sm"
                    : "bg-white text-neutral-600 border border-neutral-200 hover:bg-neutral-100"
                }`}
              >
                {categoryLabel(tRoot, cat)}
              </button>
            );
          })}
        </div>

        {/* Brand List */}
        {isLoading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="w-7 h-7 text-neutral-400 animate-spin" />
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl p-6 text-center border border-neutral-200 space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-sm font-semibold text-neutral-800">{t("brands.loadFailed")}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {tErrors("retry")}
            </Button>
          </div>
        ) : sortedBrands.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-neutral-200 space-y-3">
            <Tag className="w-10 h-10 text-neutral-300 mx-auto" />
            <p className="text-sm font-semibold text-neutral-800">{t("brands.emptyTitle")}</p>
            <p className="text-xs text-neutral-500">
              {activeCategory === "all"
                ? t("brands.emptyAllDesc")
                : t("brands.emptyCategoryDesc", { category: getCategoryLabel(activeCategory) })}
            </p>
            {canEdit && (
              <Button size="sm" onClick={openAddDialog} className="rounded-xl mt-2">
                <Plus className="w-3.5 h-3.5 mr-1" />
                {t("brands.addFirstBrand")}
              </Button>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
            {sortedBrands.map((brand) => (
              <div
                key={brand.id}
                className="flex items-center justify-between p-3.5 hover:bg-neutral-50 transition-colors"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-neutral-900">{brand.name}</span>
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-semibold uppercase ${
                        brand.is_active
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-neutral-100 text-neutral-500 border-neutral-200"
                      }`}
                    >
                      {brand.is_active ? t("brands.active") : t("brands.inactive")}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-neutral-400 capitalize">
                    {getCategoryLabel(brand.device_category)} • {t("brands.sortLabel", { order: brand.sort_order })}
                  </p>
                </div>

                {canEdit && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="w-8 h-8 rounded-lg text-neutral-500 hover:text-neutral-900"
                      onClick={() => openEditDialog(brand)}
                    >
                      <Edit2 className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="w-8 h-8 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                      onClick={() => setDeletingBrand(brand)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Add Brand Dialog */}
      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <form onSubmit={handleCreate}>
            <DialogHeader>
              <DialogTitle className="text-base font-bold">{t("brands.addDialogTitle")}</DialogTitle>
              <DialogDescription className="text-xs">
                {t("brands.addDialogDesc")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("brands.categoryLabel")}</Label>
                <Select value={formCategory} onValueChange={setFormCategory}>
                  <SelectTrigger className="h-11 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activeCategories.map((cat) => (
                      <SelectItem key={cat.code} value={cat.code}>
                        {categoryLabel(tRoot, cat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("brands.nameLabel")}</Label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder={t("brands.namePlaceholder")}
                  className="h-11 rounded-xl"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <Label className="text-xs font-semibold text-neutral-700">{t("brands.active")}</Label>
                <Switch checked={formActive} onCheckedChange={setFormActive} />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddDialogOpen(false)}
                className="rounded-xl"
              >
                {tCommon("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending}
                className="rounded-xl bg-neutral-900 text-white"
              >
                {createMutation.isPending ? t("brands.adding") : t("brands.addBrand")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Brand Dialog */}
      <Dialog open={Boolean(editingBrand)} onOpenChange={(open) => !open && setEditingBrand(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <form onSubmit={handleUpdate}>
            <DialogHeader>
              <DialogTitle className="text-base font-bold">{t("brands.editBrand")}</DialogTitle>
              <DialogDescription className="text-xs">
                {t("brands.editDialogDesc")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("brands.categoryLabel")}</Label>
                <Select value={formCategory} onValueChange={setFormCategory}>
                  <SelectTrigger className="h-11 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {editCategories.map((cat) => (
                      <SelectItem key={cat.code} value={cat.code}>
                        {categoryLabel(tRoot, cat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("brands.nameLabel")}</Label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <Label className="text-xs font-semibold text-neutral-700">{t("brands.active")}</Label>
                <Switch checked={formActive} onCheckedChange={setFormActive} />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingBrand(null)}
                className="rounded-xl"
              >
                {tCommon("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={updateMutation.isPending}
                className="rounded-xl bg-neutral-900 text-white"
              >
                {updateMutation.isPending ? t("saving") : t("saveChanges")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Brand Dialog */}
      <Dialog open={Boolean(deletingBrand)} onOpenChange={(open) => !open && setDeletingBrand(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-rose-600">{t("brands.deleteDialogTitle")}</DialogTitle>
            <DialogDescription className="text-xs">
              {t("brands.deleteDialogDesc", { name: deletingBrand?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingBrand(null)}
              className="rounded-xl"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleDelete}
              disabled={deleteMutation.isPending}
              className="rounded-xl bg-rose-600 text-white hover:bg-rose-700"
            >
              {deleteMutation.isPending ? t("deleting") : t("brands.deleteConfirmBtn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
