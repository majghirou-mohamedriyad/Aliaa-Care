CREATE OR REPLACE FUNCTION public.admin_get_inventory()
RETURNS TABLE (
  product_id uuid,
  product_name text,
  on_hand numeric,
  unit text,
  reorder_threshold numeric,
  reserved_quantity numeric,
  available_quantity numeric,
  initialized boolean,
  physical_low boolean,
  available_low boolean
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
  SELECT p.id, p.name::text, i.on_hand, i.unit, i.reorder_threshold,
    coalesce(r.reserved_quantity, 0),
    greatest(i.on_hand - coalesce(r.reserved_quantity, 0), 0),
    i.initialized,
    i.on_hand <= i.reorder_threshold,
    greatest(i.on_hand - coalesce(r.reserved_quantity, 0), 0) <= i.reorder_threshold
  FROM public.products p
  JOIN public.product_inventory i ON i.product_id = p.id
  LEFT JOIN (
    SELECT reservation.product_id, sum(reservation.reserved_quantity) AS reserved_quantity
    FROM public.order_stock_reservations reservation
    WHERE reservation.is_active AND reservation.prepared_at IS NULL
    GROUP BY reservation.product_id
  ) r ON r.product_id = p.id
  ORDER BY p.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_product_inventory(
  p_product_id uuid,
  p_on_hand numeric,
  p_unit text,
  p_reorder_threshold numeric,
  p_reason text,
  p_movement_type text DEFAULT 'adjustment'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_product_name text;
  v_old_on_hand numeric(14, 3);
  v_old_unit text;
  v_was_initialized boolean;
  v_old_equivalent numeric(14, 3);
  v_new_on_hand numeric(14, 3);
  v_delta numeric(14, 3);
  v_type text;
BEGIN
  IF NOT public._inventory_is_admin() THEN
    RAISE EXCEPTION 'Accès réservé à l’administration.';
  END IF;
  IF p_on_hand IS NULL OR p_on_hand < 0 OR p_reorder_threshold IS NULL OR p_reorder_threshold < 0 THEN
    RAISE EXCEPTION 'Les quantités et seuils doivent être positifs ou nuls.';
  END IF;
  IF p_unit NOT IN ('kg', 'g', 'l', 'ml', 'piece') THEN
    RAISE EXCEPTION 'Unité de stock invalide.';
  END IF;
  IF p_movement_type NOT IN ('adjustment', 'production') THEN
    RAISE EXCEPTION 'Type de mouvement invalide.';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'Le motif de l’ajustement est obligatoire.';
  END IF;

  SELECT p.name, i.on_hand, i.unit, i.initialized
  INTO v_product_name, v_old_on_hand, v_old_unit, v_was_initialized
  FROM public.products p
  JOIN public.product_inventory i ON i.product_id = p.id
  WHERE p.id = p_product_id
  FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produit introuvable.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.order_stock_reservations
    WHERE product_id = p_product_id AND is_active AND prepared_at IS NULL
  ) AND v_old_unit <> p_unit THEN
    RAISE EXCEPTION 'Impossible de changer l’unité lorsqu’une commande réserve ce produit.';
  END IF;

  IF v_old_unit = p_unit THEN
    v_old_equivalent := v_old_on_hand;
  ELSIF v_old_unit IN ('kg', 'g') AND p_unit IN ('kg', 'g') THEN
    v_old_equivalent := round(
      CASE WHEN v_old_unit = 'kg' THEN v_old_on_hand * 1000 ELSE v_old_on_hand END /
      CASE WHEN p_unit = 'kg' THEN 1000 ELSE 1 END,
      3
    );
  ELSIF v_old_unit IN ('l', 'ml') AND p_unit IN ('l', 'ml') THEN
    v_old_equivalent := round(
      CASE WHEN v_old_unit = 'l' THEN v_old_on_hand * 1000 ELSE v_old_on_hand END /
      CASE WHEN p_unit = 'l' THEN 1000 ELSE 1 END,
      3
    );
  ELSIF v_old_on_hand = 0 THEN
    v_old_equivalent := 0;
  ELSE
    RAISE EXCEPTION 'Impossible de convertir l’unité de stock existante.';
  END IF;

  v_new_on_hand := round(p_on_hand, 3);
  v_delta := v_new_on_hand - v_old_equivalent;

  UPDATE public.product_inventory
  SET on_hand = v_new_on_hand,
      unit = p_unit,
      reorder_threshold = round(p_reorder_threshold, 3),
      initialized = true,
      updated_at = now()
  WHERE product_id = p_product_id;

  v_type := CASE
    WHEN p_movement_type = 'production' THEN 'production'
    WHEN NOT v_was_initialized THEN 'opening'
    ELSE 'adjustment'
  END;

  IF p_movement_type = 'production' AND v_delta < 0 THEN
    RAISE EXCEPTION 'Un ajout de production ne peut pas diminuer le stock.';
  END IF;

  IF v_delta <> 0 OR v_type = 'opening' THEN
    INSERT INTO public.inventory_movements
      (product_id, product_name, quantity_delta, unit, movement_type, reason, created_by)
    VALUES (p_product_id, v_product_name, v_delta, p_unit, v_type, btrim(p_reason), auth.uid());
  END IF;

  PERFORM public._reallocate_inventory_reservations(p_product_id);
END;
$$;

