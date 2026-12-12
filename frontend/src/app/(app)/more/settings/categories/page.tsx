"use client";

import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Wrench,
  X,
  Lock,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { usePermission } from "@/lib/auth/store";
import { ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import {
  useDeviceCategories,
  useCreateDeviceCategory,
  useUpdateDeviceCategory,
  useDeleteDeviceCategory,
  categoryLabel,
  chipLabel,
  categoryIcon,
  type CategoryTranslator,
  type DeviceCategory,
  type IdentifierType,
} from "@/features/devices/categories";

const IDENTIFIER_OPTIONS: IdentifierType[] = ["imei", "serial", "model_no"];
const MAX_CHIPS = 30;
const MAX_CHIP_LEN = 40;

interface ChipListEditorProps {
  label: string;
  placeholder: string;
  addLabel: string;
  items: string[];
  onChange: (next: string[]) => void;
  ns: string;
  tRoot: CategoryTranslator;
  tCategories: ReturnType<typeof useTranslations>;
  disabled?: boolean;
  serverError?: string;
}

function ChipListEditor({
  label,
  placeholder,
  addLabel,
  items,
  onChange,
  ns,
  tRoot,
  tCategories,
  disabled,
  serverError,
}: ChipListEditorProps) {
  const [draftValue, setDraftValue] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const handleAdd = () => {
    const trimmed = draftValue.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_CHIP_LEN) {
      setLocalError(tCategories("chipMaxLength", { max: MAX_CHIP_LEN }));
      return;
    }
    if (items.length >= MAX_CHIPS) {
      setLocalError(tCategories("chipMaxCount", { max: MAX_CHIPS }));
      return;
    }
    if (items.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setLocalError(tCategories("chipDuplicate"));
      return;
    }
    setLocalError(null);
    onChange([...items, trimmed]);
    setDraftValue("");
  };

  const handleRemove = (index: number) => {
    setLocalError(null);
    onChange(items.filter((_, idx) => idx !== index));
  };

  const displayError = localError || serverError;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-semibold text-neutral-700">{label}</Label>
        <span className="text-[11px] text-neutral-400 tabular-nums">
          {items.length}/{MAX_CHIPS}
        </span>
      </div>

      {!disabled && (
        <div className="flex gap-2">
          <Input
            value={draftValue}
            onChange={(e) => {
              setDraftValue(e.target.value);
              if (localError) setLocalError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAdd();
              }
            }}
            placeholder={placeholder}
            maxLength={MAX_CHIP_LEN + 5}
            className="h-10 rounded-xl text-sm flex-1 min-w-0"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={handleAdd}
            disabled={!draftValue.trim()}
            className="h-10 px-3 rounded-xl text-xs font-semibold shrink-0"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            {addLabel}
          </Button>
        </div>
      )}

      {displayError && <p className="text-xs text-rose-600 font-medium">{displayError}</p>}

      {items.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {items.map((item, idx) => (
            <span
              key={`${item}-${idx}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium bg-neutral-100 text-neutral-800 border border-neutral-200 max-w-full"
            >
              <span className="truncate">{chipLabel(tRoot, ns, item)}</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => handleRemove(idx)}
                  aria-label={tCategories("removeChip")}
                  className="text-neutral-400 hover:text-rose-600 transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-neutral-400 italic">{tCategories("noChipsYet")}</p>
      )}
    </div>
  );
}

export default function CategoriesSettingsPage() {
  const router = useRouter();
  const t = useTranslations("settings");
  const tCategories = useTranslations("settings.categories");
  const tCommon = useTranslations("common");
  const tErrors = useTranslations("errors");
  const tRoot = useTranslations();
  const canEdit = usePermission("shop.settings");

  const { data: categories = [], isLoading, error, refetch } = useDeviceCategories();
  const createMutation = useCreateDeviceCategory();
  const updateMutation = useUpdateDeviceCategory();
  const deleteMutation = useDeleteDeviceCategory();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<DeviceCategory | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<DeviceCategory | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [formName, setFormName] = useState("");
  const [formActive, setFormActive] = useState(true);
  const [formSupportsLock, setFormSupportsLock] = useState(false);
  const [formIdentifierTypes, setFormIdentifierTypes] = useState<IdentifierType[]>(["serial", "model_no"]);
  const [formWarrantyDays, setFormWarrantyDays] = useState("30");
  const [formFaultChips, setFormFaultChips] = useState<string[]>([]);
  const [formConditionTags, setFormConditionTags] = useState<string[]>([]);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [togglingIds, setTogglingIds] = useState<Record<string, boolean>>({});
  const [optimisticActive, setOptimisticActive] = useState<Record<string, boolean>>({});
  const [sortActive, setSortActive] = useState<Record<string, boolean>>({});
  const [recentlyMovedId, setRecentlyMovedId] = useState<string | null>(null);

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number>>(new Map());

  const captureRowPositions = () => {
    const tops = new Map<string, number>();
    rowRefs.current.forEach((el, id) => {
      tops.set(id, el.getBoundingClientRect().top);
    });
    prevTopsRef.current = tops;
  };

  const sortedCategories = useMemo(
    () =>
      [...categories].sort((a, b) => {
        const aSort = sortActive[a.id] ?? a.is_active;
        const bSort = sortActive[b.id] ?? b.is_active;
        return (
          Number(bSort) - Number(aSort) ||
          a.sort_order - b.sort_order ||
          categoryLabel(tRoot, a).localeCompare(categoryLabel(tRoot, b))
        );
      }),
    [categories, sortActive, tRoot],
  );

  const orderKey = useMemo(
    () => sortedCategories.map((c) => c.id).join(","),
    [sortedCategories],
  );

  // Smooth FLIP animation whenever category rows reorder after a toggle.
  useLayoutEffect(() => {
    const prevTops = prevTopsRef.current;
    if (prevTops.size === 0) return;
    prevTopsRef.current = new Map();

    const animatedEls: HTMLDivElement[] = [];
    rowRefs.current.forEach((el, id) => {
      const oldTop = prevTops.get(id);
      if (oldTop === undefined) return;
      const newTop = el.getBoundingClientRect().top;
      const deltaY = oldTop - newTop;
      if (Math.abs(deltaY) < 1) return;

      el.style.transition = "none";
      el.style.transform = `translateY(${deltaY}px)`;
      el.style.willChange = "transform";
      animatedEls.push(el);
    });

    if (animatedEls.length === 0) return;

    // Force layout flush so the inverted position paints before transitioning to 0.
    void document.body.offsetHeight;

    animatedEls.forEach((el) => {
      el.style.transition = "transform 340ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "translateY(0)";
    });

    const cleanupTimer = window.setTimeout(() => {
      animatedEls.forEach((el) => {
        el.style.transition = "";
        el.style.transform = "";
        el.style.willChange = "";
      });
    }, 360);

    return () => window.clearTimeout(cleanupTimer);
  }, [orderKey]);

  const openAddSheet = () => {
    setEditingCategory(null);
    setFormName("");
    setFormActive(true);
    setFormSupportsLock(false);
    setFormIdentifierTypes(["serial", "model_no"]);
    setFormWarrantyDays("30");
    setFormFaultChips([]);
    setFormConditionTags([]);
    setFieldErrors({});
    setGeneralError(null);
    setSheetOpen(true);
  };

  const openEditSheet = (cat: DeviceCategory) => {
    setEditingCategory(cat);
    setFormName(cat.name);
    setFormActive(cat.is_active);
    setFormSupportsLock(cat.supports_lock);
    setFormIdentifierTypes(
      cat.identifier_types.length > 0 ? cat.identifier_types : ["serial", "model_no"],
    );
    setFormWarrantyDays(String(cat.default_warranty_days ?? 30));
    setFormFaultChips([...(cat.fault_chips || [])]);
    setFormConditionTags([...(cat.condition_tags || [])]);
    setFieldErrors({});
    setGeneralError(null);
    setSheetOpen(true);
  };

  const handleToggleActive = async (cat: DeviceCategory) => {
    if (!canEdit || togglingIds[cat.id]) return;

    const currentEffective = optimisticActive[cat.id] ?? cat.is_active;
    const nextActive = !currentEffective;

    // 1. Flip the switch immediately so the thumb glides smoothly with zero lag.
    setOptimisticActive((prev) => ({ ...prev, [cat.id]: nextActive }));
    setTogglingIds((prev) => ({ ...prev, [cat.id]: true }));
    setRecentlyMovedId(cat.id);

    // 2. After the 200ms switch glide, capture row positions and reorder with FLIP animation.
    const reorderTimer = window.setTimeout(() => {
      captureRowPositions();
      setSortActive((prev) => ({ ...prev, [cat.id]: nextActive }));
    }, 220);

    try {
      await updateMutation.mutateAsync({
        id: cat.id,
        version: cat.version,
        data: { is_active: nextActive },
      });
      toast.success(tCategories("saved"));
      setOptimisticActive((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
      setSortActive((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
    } catch (err: unknown) {
      window.clearTimeout(reorderTimer);
      captureRowPositions();
      setOptimisticActive((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
      setSortActive((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
      if (err instanceof ApiError && err.code === "concurrency.version_mismatch") {
        toast.error(t("conflictToast"));
        refetch();
      } else {
        toast.error(errorMessage(tRoot, err));
      }
    } finally {
      setTogglingIds((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
      window.setTimeout(() => {
        setRecentlyMovedId((curr) => (curr === cat.id ? null : curr));
      }, 750);
    }
  };

  const toggleIdentifierType = (idType: IdentifierType) => {
    if (!canEdit) return;
    const isChecked = formIdentifierTypes.includes(idType);
    if (isChecked) {
      if (formIdentifierTypes.length <= 1) {
        setFieldErrors((prev) => ({
          ...prev,
          identifier_types: tCategories("identifierRequired"),
        }));
        return;
      }
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.identifier_types;
        return next;
      });
      setFormIdentifierTypes(formIdentifierTypes.filter((x) => x !== idType));
    } else {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.identifier_types;
        return next;
      });
      setFormIdentifierTypes([...formIdentifierTypes, idType]);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;

    const nextErrors: Record<string, string> = {};
    const isCustomOrNew = !editingCategory || !editingCategory.is_system;
    if (isCustomOrNew && !formName.trim()) {
      nextErrors.name = tCategories("nameRequired");
    }
    if (formIdentifierTypes.length === 0) {
      nextErrors.identifier_types = tCategories("identifierRequired");
    }
    const parsedWarranty = Number.parseInt(formWarrantyDays, 10);
    if (Number.isNaN(parsedWarranty) || parsedWarranty < 0) {
      nextErrors.default_warranty_days = tCategories("warrantyInvalid");
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setGeneralError(null);

    try {
      if (editingCategory) {
        await updateMutation.mutateAsync({
          id: editingCategory.id,
          version: editingCategory.version,
          data: {
            ...(editingCategory.is_system ? {} : { name: formName.trim() }),
            is_active: formActive,
            supports_lock: formSupportsLock,
            identifier_types: formIdentifierTypes,
            default_warranty_days: parsedWarranty,
            fault_chips: formFaultChips,
            condition_tags: formConditionTags,
          },
        });
        toast.success(tCategories("saved"));
      } else {
        await createMutation.mutateAsync({
          name: formName.trim(),
          is_active: formActive,
          icon: "wrench",
          supports_lock: formSupportsLock,
          identifier_types: formIdentifierTypes,
          default_warranty_days: parsedWarranty,
          fault_chips: formFaultChips,
          condition_tags: formConditionTags,
        });
        toast.success(tCategories("added"));
      }
      setSheetOpen(false);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === "concurrency.version_mismatch") {
          setGeneralError(t("conflictToast"));
          refetch();
        } else if (err.fields && Object.keys(err.fields).length > 0) {
          const mapped: Record<string, string> = {};
          for (const [key, messages] of Object.entries(err.fields)) {
            if (Array.isArray(messages) && messages.length > 0) {
              mapped[key] = messages[0];
            }
          }
          setFieldErrors(mapped);
          setGeneralError(errorMessage(tRoot, err));
        } else {
          setGeneralError(errorMessage(tRoot, err));
        }
      } else {
        setGeneralError(tErrors("generic"));
      }
    }
  };

  const handleDelete = async () => {
    if (!deletingCategory) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deletingCategory.id);
      toast.success(tCategories("deleted"));
      setDeletingCategory(null);
      setSheetOpen(false);
    } catch (err: unknown) {
      const msg = errorMessage(tRoot, err);
      setDeleteError(msg);
      toast.error(msg);
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="flex-1 bg-neutral-50 pb-6">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-4 py-3.5">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label={tCommon("back")}
              className="w-9 h-9 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600 hover:bg-neutral-200 transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-neutral-900 truncate">{tCategories("title")}</h1>
              <p className="text-xs text-neutral-500 truncate">{tCategories("subtitle")}</p>
            </div>
          </div>
          {canEdit && (
            <Button
              type="button"
              onClick={openAddSheet}
              size="sm"
              className="rounded-xl text-xs font-semibold bg-neutral-900 text-white hover:bg-neutral-800 shrink-0"
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              {tCategories("addCategory")}
            </Button>
          )}
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        {!canEdit && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{tCategories("noEditPermission")}</span>
          </div>
        )}

        {isLoading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="w-7 h-7 text-neutral-400 animate-spin" />
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl p-6 text-center border border-neutral-200 space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-sm font-semibold text-neutral-800">{tCategories("loadFailed")}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {tErrors("retry")}
            </Button>
          </div>
        ) : sortedCategories.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-neutral-200 space-y-3">
            <Wrench className="w-10 h-10 text-neutral-300 mx-auto" />
            <p className="text-sm font-semibold text-neutral-800">{tCategories("emptyTitle")}</p>
            <p className="text-xs text-neutral-500">{tCategories("emptyDesc")}</p>
            {canEdit && (
              <Button size="sm" onClick={openAddSheet} className="rounded-xl mt-2">
                <Plus className="w-3.5 h-3.5 mr-1" />
                {tCategories("addFirstCategory")}
              </Button>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
            {sortedCategories.map((cat) => {
              const Icon = categoryIcon(cat.icon);
              const label = categoryLabel(tRoot, cat);
              const isActive = optimisticActive[cat.id] ?? cat.is_active;
              const isToggling = Boolean(togglingIds[cat.id]);
              const isHighlighted = recentlyMovedId === cat.id;
              return (
                <div
                  key={cat.id}
                  ref={(el) => {
                    if (el) {
                      rowRefs.current.set(cat.id, el);
                    } else {
                      rowRefs.current.delete(cat.id);
                    }
                  }}
                  className={`flex items-center justify-between gap-3 p-3.5 transition-colors duration-300 ${
                    isHighlighted
                      ? "bg-sky-50/70"
                      : isActive
                        ? "bg-white hover:bg-neutral-50"
                        : "bg-neutral-50/70 opacity-75 hover:bg-neutral-100/70"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => openEditSheet(cat)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors duration-200 ${
                        isActive
                          ? "bg-sky-50 text-sky-600"
                          : "bg-neutral-100 text-neutral-400"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-bold text-neutral-900 truncate">{label}</span>
                        {cat.is_system && (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-semibold bg-neutral-100 text-neutral-600 border-neutral-200 px-1.5 py-0"
                          >
                            {tCategories("systemBadge")}
                          </Badge>
                        )}
                        {!isActive && (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-semibold bg-neutral-100 text-neutral-500 border-neutral-200 px-1.5 py-0"
                          >
                            {tCategories("inactiveBadge")}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-500 truncate">
                        {tCategories("rowSummary", {
                          faults: cat.fault_chips?.length ?? 0,
                          tags: cat.condition_tags?.length ?? 0,
                          days: cat.default_warranty_days ?? 0,
                        })}
                      </p>
                    </div>
                  </button>

                  <div className="shrink-0 flex items-center gap-2">
                    {isToggling && (
                      <Loader2 className="w-3.5 h-3.5 text-neutral-400 animate-spin" />
                    )}
                    <Switch
                      checked={isActive}
                      disabled={!canEdit || isToggling}
                      onCheckedChange={() => handleToggleActive(cat)}
                      aria-label={tCategories("toggleActiveAria", { name: label })}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Edit / Add Category Sheet */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="bottom"
          className="rounded-t-3xl max-h-[92vh] overflow-y-auto px-5 py-6 sm:max-w-lg mx-auto"
        >
          <SheetHeader className="text-left space-y-1 mb-4">
            <SheetTitle className="text-lg font-bold tracking-tight">
              {editingCategory ? tCategories("editTitle") : tCategories("addTitle")}
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              {editingCategory ? tCategories("editSubtitle") : tCategories("addSubtitle")}
            </SheetDescription>
          </SheetHeader>

          {generalError && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{generalError}</span>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            {/* Category Name */}
            <div className="space-y-1.5">
              <Label htmlFor="category-name" className="text-xs font-semibold text-neutral-700">
                {tCategories("nameLabel")}
              </Label>
              {editingCategory?.is_system ? (
                <div className="space-y-1">
                  <div className="h-11 px-3 rounded-xl border bg-neutral-100 text-neutral-700 flex items-center justify-between text-sm font-medium">
                    <span className="truncate">{categoryLabel(tRoot, editingCategory)}</span>
                    <Lock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  </div>
                  <p className="text-[11px] text-neutral-400">{tCategories("systemNameReadOnlyHint")}</p>
                </div>
              ) : (
                <>
                  <Input
                    id="category-name"
                    value={formName}
                    onChange={(e) => {
                      setFormName(e.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next.name;
                          return next;
                        });
                      }
                    }}
                    placeholder={tCategories("namePlaceholder")}
                    maxLength={60}
                    disabled={!canEdit}
                    className="h-11 rounded-xl text-sm"
                  />
                  {fieldErrors.name && (
                    <p className="text-xs text-rose-600 font-medium">{fieldErrors.name}</p>
                  )}
                </>
              )}
            </div>

            {/* Active & Supports Lock Switches */}
            <div className="rounded-2xl border border-neutral-200 bg-neutral-50/50 divide-y divide-neutral-200/70">
              <div className="flex items-center justify-between gap-3 p-3.5">
                <div className="min-w-0">
                  <Label className="text-xs font-semibold text-neutral-800">
                    {tCategories("activeLabel")}
                  </Label>
                  <p className="text-[11px] text-neutral-500">{tCategories("activeDesc")}</p>
                </div>
                <Switch
                  checked={formActive}
                  onCheckedChange={setFormActive}
                  disabled={!canEdit}
                />
              </div>

              <div className="flex items-center justify-between gap-3 p-3.5">
                <div className="min-w-0">
                  <Label className="text-xs font-semibold text-neutral-800">
                    {tCategories("supportsLockLabel")}
                  </Label>
                  <p className="text-[11px] text-neutral-500">{tCategories("supportsLockDesc")}</p>
                </div>
                <Switch
                  checked={formSupportsLock}
                  onCheckedChange={setFormSupportsLock}
                  disabled={!canEdit}
                />
              </div>
            </div>

            {/* Identifier Types Checkboxes */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-neutral-700">
                {tCategories("identifierTypesLabel")}
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {IDENTIFIER_OPTIONS.map((idType) => {
                  const checked = formIdentifierTypes.includes(idType);
                  return (
                    <label
                      key={idType}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                        checked
                          ? "border-neutral-900 bg-neutral-50 text-neutral-900"
                          : "border-neutral-200 text-neutral-600"
                      } ${!canEdit ? "opacity-60 cursor-not-allowed" : ""}`}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={!canEdit}
                        onCheckedChange={() => toggleIdentifierType(idType)}
                      />
                      <span>{tCategories(`identifierTypes.${idType}`)}</span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors.identifier_types && (
                <p className="text-xs text-rose-600 font-medium">{fieldErrors.identifier_types}</p>
              )}
            </div>

            {/* Default Warranty Days */}
            <div className="space-y-1.5">
              <Label htmlFor="cat-warranty" className="text-xs font-semibold text-neutral-700">
                {tCategories("warrantyDaysLabel")}
              </Label>
              <Input
                id="cat-warranty"
                type="number"
                min={0}
                max={3650}
                value={formWarrantyDays}
                onChange={(e) => setFormWarrantyDays(e.target.value)}
                disabled={!canEdit}
                className="h-11 rounded-xl text-sm"
              />
              {fieldErrors.default_warranty_days && (
                <p className="text-xs text-rose-600 font-medium">
                  {fieldErrors.default_warranty_days}
                </p>
              )}
            </div>

            {/* Fault Chips Editor */}
            <ChipListEditor
              label={tCategories("faultChipsLabel")}
              placeholder={tCategories("faultChipPlaceholder")}
              addLabel={tCategories("addChip")}
              items={formFaultChips}
              onChange={(next) => {
                setFormFaultChips(next);
                if (fieldErrors.fault_chips) {
                  setFieldErrors((prev) => {
                    const copy = { ...prev };
                    delete copy.fault_chips;
                    return copy;
                  });
                }
              }}
              ns="intake.faultChips"
              tRoot={tRoot}
              tCategories={tCategories}
              disabled={!canEdit}
              serverError={fieldErrors.fault_chips}
            />

            {/* Condition Tags Editor */}
            <ChipListEditor
              label={tCategories("conditionTagsLabel")}
              placeholder={tCategories("conditionTagPlaceholder")}
              addLabel={tCategories("addChip")}
              items={formConditionTags}
              onChange={(next) => {
                setFormConditionTags(next);
                if (fieldErrors.condition_tags) {
                  setFieldErrors((prev) => {
                    const copy = { ...prev };
                    delete copy.condition_tags;
                    return copy;
                  });
                }
              }}
              ns="intake.conditionTags"
              tRoot={tRoot}
              tCategories={tCategories}
              disabled={!canEdit}
              serverError={fieldErrors.condition_tags}
            />

            {/* Actions */}
            <div className="pt-3 space-y-2">
              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSheetOpen(false)}
                  className="flex-1 h-11 rounded-xl text-sm font-medium"
                >
                  {tCommon("cancel")}
                </Button>
                {canEdit && (
                  <Button
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 h-11 rounded-xl text-sm font-semibold bg-neutral-900 text-white hover:bg-neutral-800"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t("saving")}
                      </>
                    ) : editingCategory ? (
                      t("saveChanges")
                    ) : (
                      tCategories("createBtn")
                    )}
                  </Button>
                )}
              </div>

              {editingCategory && !editingCategory.is_system && canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setDeleteError(null);
                    setDeletingCategory(editingCategory);
                  }}
                  className="w-full h-10 rounded-xl text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                  {tCategories("deleteCategoryBtn")}
                </Button>
              )}
            </div>
          </form>
        </SheetContent>
      </Sheet>

      {/* Delete Category Confirmation Dialog */}
      <Dialog
        open={Boolean(deletingCategory)}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingCategory(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-rose-600">
              {tCategories("deleteDialogTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {tCategories("deleteDialogDesc", {
                name: deletingCategory ? categoryLabel(tRoot, deletingCategory) : "",
              })}
            </DialogDescription>
          </DialogHeader>

          {deleteError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{deleteError}</span>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeletingCategory(null);
                setDeleteError(null);
              }}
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
              {deleteMutation.isPending ? t("deleting") : tCategories("deleteConfirmBtn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
