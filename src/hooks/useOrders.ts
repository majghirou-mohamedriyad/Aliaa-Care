import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface DbOrder {
  id: string;
  order_number: string;
  total: number;
  total_cost: number;
  created_at: string;
  status: 'pending' | 'confirmed' | 'preparing' | 'shipped' | 'delivered' | 'cancelled';
  delivery_date: string;
  stock_prepared_at: string | null;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  customer_city: string;
  customer_region?: string;
  notes?: string;
  status_history?: { status: string; date: string; label: string }[];
  items: { id?: string; product_id: string | null; product_name: string; quantity: number; unit_price: number; cost_price: number; selected_flavors?: string[]; selected_weight?: string | number | null }[];
}

const createStatusHistoryStep = (status: DbOrder["status"]) => ({
  status,
  date: new Date().toISOString(),
  label: status === "pending" ? "En attente"
    : status === "confirmed" ? "Confirmée"
      : status === "preparing" ? "En préparation"
        : status === "shipped" ? "Expédiée"
          : status === "delivered" ? "Livrée" : "Annulée",
});

export function useOrders() {
  return useQuery({
    queryKey: ["orders"],
    queryFn: async (): Promise<DbOrder[]> => {
      const { data, error } = await supabase
        .from("orders")
        .select("*, items:order_items(*)")
        .order("created_at", { ascending: false });
      if (error) throw error;

      return (data || []) as unknown as DbOrder[];
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
    refetchOnWindowFocus: false, // Prevents loading spinner when switching tabs
  });
}

export function useUpdateOrderStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status, currentHistory = [] }: { id: string; status: DbOrder['status']; currentHistory?: DbOrder['status_history'] }) => {
      const newStep = createStatusHistoryStep(status);

      const { data, error } = await supabase
        .from("orders")
        .update({
          status,
          status_history: [...currentHistory, newStep]
        })
        .eq("id", id)
        .select("id")
        .single();
      if (error) throw error;
      return data;
    },
    onMutate: async ({ id, status, currentHistory = [] }) => {
      await qc.cancelQueries({ queryKey: ["orders"] });
      const previousOrder = qc.getQueryData<DbOrder[]>(["orders"])?.find((order) => order.id === id);
      if (previousOrder) {
        const newStep = createStatusHistoryStep(status);
        qc.setQueryData<DbOrder[]>(["orders"], (orders) =>
          orders?.map((order) => order.id === id
            ? {
                ...order,
                status,
                status_history: [...(order.status_history ?? currentHistory), newStep],
              }
            : order),
        );
      }
      return { previousOrder, orderId: id };
    },
    onError: (_error, _variables, context) => {
      const previousOrder = context?.previousOrder;
      if (previousOrder && context) {
        qc.setQueryData<DbOrder[]>(["orders"], (orders) =>
          orders?.map((order) => order.id === context.orderId ? previousOrder : order),
        );
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

export function useUpdateOrderShippingFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, newTotal }: { id: string; newTotal: number }) => {
      const { data, error } = await supabase
        .from("orders")
        .update({ total: newTotal })
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["orders"] }); },
  });
}

export function useDeleteOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("orders").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["orders"] }); },
  });
}

export function useBulkDeleteOrders() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("orders").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["orders"] }); },
  });
}

export function useUpdateOrderDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      updates: {
        customer_name: string;
        customer_phone: string;
        customer_address: string;
        customer_city: string;
        customer_region?: string;
        notes?: string;
        total: number;
        status: DbOrder['status'];
        delivery_date: string;
      };
      items: { id?: string; product_id: string | null; product_name: string; quantity: number; unit_price: number; cost_price: number; selected_flavors?: string[]; selected_weight?: string | number | null }[];
    }) => {
      const { id, updates, items } = input;
      const sanitizedItems = items.map((item) => ({
          product_id: item.product_id && String(item.product_id).trim() !== "" ? String(item.product_id).trim() : null,
          product_name: item.product_name,
          quantity: Math.max(1, Number(item.quantity) || 1),
          unit_price: Number(item.unit_price) || 0,
          cost_price: Number(item.cost_price) || 0,
          selected_weight: item.selected_weight !== undefined && item.selected_weight !== null ? String(item.selected_weight) : null,
          selected_flavors: Array.isArray(item.selected_flavors) ? item.selected_flavors : []
      }));

      const { error } = await supabase.rpc("admin_update_order_details", {
        p_order_id: id,
        p_updates: updates,
        p_items: sanitizedItems,
      });
      if (error) throw error;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["orders"] }); },
  });
}

export function useAddOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      order_number: string;
      total: number;
      total_cost: number;
      customer_name: string;
      customer_phone: string;
      customer_address: string;
      customer_city: string;
      customer_region?: string;
      notes?: string;
      items: { id?: string; product_id?: string | null; product_name: string; quantity: number; unit_price: number; cost_price: number; selected_flavors?: string[]; selected_weight?: string | number | null }[];
    }) => {
      const { items, ...order } = input;
      
      // Generate a client-side UUID for the order id to avoid select().single() RLS issues
      const orderId = crypto.randomUUID();
      
      const { error: orderError } = await supabase
        .from("orders")
        .insert({ id: orderId, ...order, status: 'pending' });
        
      if (orderError) {
        console.error("Error inserting order:", orderError);
        throw orderError;
      }
      
      if (items.length > 0) {
        const sanitizedItems = items.map((i) => ({
          order_id: orderId,
          product_id: i.product_id && String(i.product_id).trim() !== "" ? String(i.product_id).trim() : null,
          product_name: i.product_name,
          quantity: Math.max(1, Number(i.quantity) || 1),
          unit_price: Number(i.unit_price) || 0,
          cost_price: Number(i.cost_price) || 0,
          selected_weight: i.selected_weight !== undefined && i.selected_weight !== null ? String(i.selected_weight) : null,
          selected_flavors: Array.isArray(i.selected_flavors) ? i.selected_flavors : []
        }));

        const { error: itemsError } = await supabase
          .from("order_items")
          .insert(sanitizedItems);
        if (itemsError) {
          console.error("Error inserting order items:", itemsError);
          throw itemsError;
        }
      }
      
      return { id: orderId, ...order, status: 'pending' };
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["orders"] }); },
  });
}

export function useTrackOrder(orderNumber: string | null) {
  return useQuery({
    queryKey: ["track-order", orderNumber],
    enabled: !!orderNumber,
    queryFn: async (): Promise<DbOrder | null> => {
      if (!orderNumber) return null;
      
      const cleanNumber = orderNumber.trim().toUpperCase().replace(/^#/, "");
      
      const { data: order, error } = await supabase
        .from("orders")
        .select("*")
        .eq("order_number", cleanNumber)
        .maybeSingle();
        
      if (error) throw error;
      if (!order) return null;

      const { data: items } = await supabase
        .from("order_items")
        .select("*")
        .eq("order_id", order.id);

      return {
        ...order,
        items: items || [],
      } as unknown as DbOrder;
    },
  });
}
