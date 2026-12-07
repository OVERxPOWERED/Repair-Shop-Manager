import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AirVent,
  BatteryCharging,
  Camera,
  Cctv,
  Droplets,
  Gamepad2,
  Laptop,
  Microwave,
  Monitor,
  Printer,
  Refrigerator,
  Smartphone,
  Speaker,
  Tablet,
  Tv,
  WashingMachine,
  Watch,
  Wind,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { api, apiList } from "@/lib/api/client";
import { useAuthStore } from "@/lib/auth/store";

export type IdentifierType = "imei" | "serial" | "model_no";
export type DeviceIdentifierType = "imei1" | "imei2" | "serial" | "meid";

export function allowedDeviceIdentifierTypes(
  identifierTypes?: IdentifierType[] | null,
): Set<DeviceIdentifierType> {
  const allowed = new Set<DeviceIdentifierType>();
  if (!identifierTypes) return allowed;
  if (identifierTypes.includes("imei")) {
    allowed.add("imei1");
    allowed.add("imei2");
  }
  if (identifierTypes.includes("serial")) {
    allowed.add("serial");
  }
  return allowed;
}

export function filterIdentifiersByCategory<T extends { type: DeviceIdentifierType }>(
  identifiers: T[],
  identifierTypes?: IdentifierType[] | null,
): T[] {
  const allowed = allowedDeviceIdentifierTypes(identifierTypes);
  return identifiers.filter((ident) => allowed.has(ident.type));
}

export type DeviceCategory = {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
  icon: string;
  identifier_types: IdentifierType[];
  supports_lock: boolean;
  fault_chips: string[];
  condition_tags: string[];
  default_warranty_days: number;
  version: number;
  created_at: string;
  updated_at: string;
};

export type DeviceCategoryCreateInput = {
  code?: string;
  name: string;
  is_active?: boolean;
  sort_order?: number;
  icon?: string;
  identifier_types?: IdentifierType[];
  supports_lock?: boolean;
  fault_chips?: string[];
  condition_tags?: string[];
  default_warranty_days?: number;
};

export type DeviceCategoryUpdateInput = Partial<Omit<DeviceCategoryCreateInput, "code">>;

export type CategoryTranslator = {
  (key: string): string;
  has: (key: string) => boolean;
};

const CATEGORY_STALE_TIME_MS = 5 * 60 * 1000;

export function useDeviceCategories({ activeOnly = false }: { activeOnly?: boolean } = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: ["device-categories", shopId, activeOnly ? "active" : "all"],
    queryFn: async () => {
      const params = new URLSearchParams({ page_size: "100" });
      if (activeOnly) {
        params.set("is_active", "true");
      }
      const res = await apiList<DeviceCategory>(`/device-categories/?${params.toString()}`);
      return res.items;
    },
    enabled: Boolean(shopId),
    staleTime: CATEGORY_STALE_TIME_MS,
  });
}

export function useCreateDeviceCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: DeviceCategoryCreateInput) =>
      api<DeviceCategory>("/device-categories/", {
        method: "POST",
        body: data,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["device-categories"] });
    },
  });
}

export function useUpdateDeviceCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, data }: { id: string; version: number; data: DeviceCategoryUpdateInput }) =>
      api<DeviceCategory>(`/device-categories/${id}/`, {
        method: "PATCH",
        body: data,
        ifMatch: version,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["device-categories"] });
    },
  });
}

export function useDeleteDeviceCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(`/device-categories/${id}/`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["device-categories"] });
    },
  });
}

export function formatCategoryCode(code: string): string {
  return code.replace(/_/g, " ");
}

export function categoryLabel(
  t: CategoryTranslator,
  cat: (Pick<DeviceCategory, "code" | "name"> & { is_system?: boolean }) | string,
): string {
  if (typeof cat === "string") {
    if (!cat) return "";
    const key = `deviceCategories.${cat}`;
    try {
      if (t.has(key)) return t(key);
    } catch {
      // Fallback to raw code formatting when key cannot be resolved.
    }
    return formatCategoryCode(cat);
  }
  if (cat.is_system !== false) {
    const key = `deviceCategories.${cat.code}`;
    try {
      if (t.has(key)) return t(key);
    } catch {
      // Fallback to category name.
    }
  }
  return cat.name || formatCategoryCode(cat.code);
}

export function chipLabel(t: CategoryTranslator, ns: string, value: string): string {
  if (!value) return "";
  const key = ns ? `${ns}.${value}` : value;
  try {
    return t.has(key) ? t(key) : value;
  } catch {
    return value;
  }
}

const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  smartphone: Smartphone,
  tablet: Tablet,
  laptop: Laptop,
  monitor: Monitor,
  tv: Tv,
  "air-vent": AirVent,
  refrigerator: Refrigerator,
  "washing-machine": WashingMachine,
  microwave: Microwave,
  droplets: Droplets,
  cctv: Cctv,
  printer: Printer,
  "battery-charging": BatteryCharging,
  speaker: Speaker,
  camera: Camera,
  watch: Watch,
  "gamepad-2": Gamepad2,
  wrench: Wrench,
  wind: Wind,
};

export function categoryIcon(iconName?: string | null): LucideIcon {
  if (!iconName) return Wrench;
  return CATEGORY_ICON_MAP[iconName] ?? Wrench;
}
