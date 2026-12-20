CREATE OR REPLACE FUNCTION public.admin_get_preparation(p_for_date date)
RETURNS TABLE (
  order_id uuid,
  order_number text,
  customer_name text,
  customer_phone text,
  delivery_date date,
  product_id uuid,
  product_name text,
  required_quantity numeric,
  reserved_quantity numeric,
  to_prepare numeric,
  unit text,
  stock_prepared_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public._inventory_is_admin() THEN
    RAISE EXCEPTION 'Accès réservé à l’administration.';
  END IF;

  RETURN QUERY
  SELECT o.id, o.order_number::text, o.customer_name::text, o.customer_phone::text,
    o.delivery_date, r.product_id, p.name::text, r.required_quantity,
    CASE WHEN r.prepared_at IS NOT NULL THEN r.required_quantity ELSE r.reserved_quantity END,
    CASE WHEN r.prepared_at IS NOT NULL THEN 0
      ELSE greatest(r.required_quantity - r.reserved_quantity, 0)
    END,
    i.unit, o.stock_prepared_at
  FROM public.orders o
  JOIN public.order_stock_reservations r ON r.order_id = o.id
  JOIN public.products p ON p.id = r.product_id
  JOIN public.product_inventory i ON i.product_id = r.product_id
  WHERE o.status = 'preparing'
    AND o.delivery_date = p_for_date
    AND (r.is_active OR r.prepared_at IS NOT NULL)
  ORDER BY o.created_at, o.order_number, p.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_mark_order_prepared(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_reservation record;
BEGIN
  IF NOT public._inventory_is_admin() THEN
    RAISE EXCEPTION 'Accès réservé à l’administration.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable.';
  END IF;
  IF v_order.status <> 'preparing' THEN
    RAISE EXCEPTION 'La commande doit être en préparation.';
  END IF;
  IF v_order.stock_prepared_at IS NOT NULL THEN
    RETURN;
  END IF;

  PERFORM 1
  FROM public.product_inventory i
  JOIN public.order_stock_reservations r ON r.product_id = i.product_id
  WHERE r.order_id = p_order_id AND r.is_active AND r.prepared_at IS NULL
  ORDER BY i.product_id
  FOR UPDATE OF i;

  IF NOT EXISTS (
    SELECT 1 FROM public.order_stock_reservations
    WHERE order_id = p_order_id AND is_active AND prepared_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Aucun article de stock n’est associé à cette commande.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.order_stock_reservations
    WHERE order_id = p_order_id
      AND is_active
      AND prepared_at IS NULL
      AND reserved_quantity < required_quantity
  ) THEN
    RAISE EXCEPTION 'Le stock est insuffisant. Ajoutez la quantité manquante avant de valider la préparation.';
  END IF;

  FOR v_reservation IN
    SELECT r.product_id, r.reserved_quantity, i.unit, p.name
    FROM public.order_stock_reservations r
    JOIN public.product_inventory i ON i.product_id = r.product_id
    JOIN public.products p ON p.id = r.product_id
    WHERE r.order_id = p_order_id AND r.is_active AND r.prepared_at IS NULL
    ORDER BY r.product_id
  LOOP
    UPDATE public.product_inventory
    SET on_hand = on_hand - v_reservation.reserved_quantity,
        updated_at = now()
    WHERE product_id = v_reservation.product_id;

    INSERT INTO public.inventory_movements
      (product_id, product_name, order_id, quantity_delta, unit, movement_type, reason, created_by)
    VALUES (
      v_reservation.product_id,
      v_reservation.name,
      p_order_id,
      -v_reservation.reserved_quantity,
      v_reservation.unit,
      'order_consumption',
      'Préparation commande #' || v_order.order_number,
      auth.uid()
    );

    UPDATE public.order_stock_reservations
    SET is_active = false, reserved_quantity = 0, prepared_at = now(), updated_at = now()
    WHERE order_id = p_order_id AND product_id = v_reservation.product_id;
  END LOOP;

  UPDATE public.orders SET stock_prepared_at = now() WHERE id = p_order_id;

  FOR v_reservation IN
    SELECT DISTINCT product_id
    FROM public.order_stock_reservations
    WHERE order_id = p_order_id
    ORDER BY product_id
  LOOP
    PERFORM public._reallocate_inventory_reservations(v_reservation.product_id);
  END LOOP;
END;
$$;

ALTER TABLE public.product_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_stock_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view product inventory"
  ON public.product_inventory FOR SELECT TO authenticated
  USING (public._inventory_is_admin());
CREATE POLICY "Admins can view stock reservations"
  ON public.order_stock_reservations FOR SELECT TO authenticated
  USING (public._inventory_is_admin());
CREATE POLICY "Admins can view inventory movements"
  ON public.inventory_movements FOR SELECT TO authenticated
  USING (public._inventory_is_admin());

DROP POLICY IF EXISTS "Livreurs can view active orders" ON public.orders;
CREATE POLICY "Livreurs can view active orders"
  ON public.orders FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'livreur')
    AND (
      status IN ('confirmed', 'shipped', 'delivered', 'cancelled')
      OR (status = 'preparing' AND stock_prepared_at IS NOT NULL)
    )
  );

DROP POLICY IF EXISTS "Livreurs can update delivery status" ON public.orders;
CREATE POLICY "Livreurs can update delivery status"
  ON public.orders FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'livreur')
    AND status IN ('confirmed', 'preparing', 'shipped')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'livreur')
    AND status IN ('shipped', 'delivered', 'cancelled')
  );

REVOKE ALL ON FUNCTION public._inventory_is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._inventory_weight_to_unit(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._inventory_order_requirements(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._reallocate_inventory_reservations(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._refresh_order_inventory(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._handle_order_inventory_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._prevent_editing_prepared_order_items() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._handle_order_status_inventory_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._stamp_new_order_inventory_tracking() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._handle_inventory_product_create() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._prevent_product_delete_with_active_orders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._prevent_pack_delete_with_active_orders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._release_order_inventory_before_delete() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._inventory_is_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_inventory() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_product_inventory(uuid, numeric, text, numeric, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_preparation(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_mark_order_prepared(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_order_details(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_inventory() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_product_inventory(uuid, numeric, text, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_preparation(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_mark_order_prepared(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_order_details(uuid, jsonb, jsonb) TO authenticated;
