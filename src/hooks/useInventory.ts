import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type InventoryUnit = "kg" | "g" | "l" | "ml" | "piece";

export interface InventoryItem {
  product_id: string;
  product_name: string;
  on_hand: number;
  unit: InventoryUnit;
  reorder_threshold: number;
  reserved_quantity: number;
  available_quantity: number;
  initialized: boolean;
  physical_low: boolean;
  available_low: boolean;
}

export interface PreparationLine {
  order_id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  delivery_date: string;
  product_id: string;
  product_name: string;
  required_quantity: number;
  reserved_quantity: number;
  to_prepare: number;
  unit: InventoryUnit;
  stock_prepared_at: string | null;
}

export function useInventory() {
  return useQuery({
    queryKey: ["inventory"],
    queryFn: async (): Promise<InventoryItem[]> => {
      const { data, error } = await supabase.rpc("admin_get_inventory");
      if (error) throw error;
      return data;
    },
  });
}

export function useSetProductInventory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      productId: string;
      onHand: number;
      unit: InventoryUnit;
      reorderThreshold: number;
      reason: string;
      movementType?: "adjustment" | "production";
    }) => {
      const { error } = await supabase.rpc("admin_set_product_inventory", {
        p_product_id: input.productId,
        p_on_hand: input.onHand,
        p_unit: input.unit,
        p_reorder_threshold: input.reorderThreshold,
        p_reason: input.reason,
        p_movement_type: input.movementType ?? "adjustment",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["preparation"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

export function usePreparation(date: string) {
  return useQuery({
    queryKey: ["preparation", date],
    queryFn: async (): Promise<PreparationLine[]> => {
      const { data, error } = await supabase.rpc("admin_get_preparation", {
        p_for_date: date,
      });
      if (error) throw error;
      return data;
    },
    enabled: Boolean(date),
    refetchOnWindowFocus: true,
  });
}

export function useMarkOrderPrepared() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await supabase.rpc("admin_mark_order_prepared", {
        p_order_id: orderId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["preparation"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}
