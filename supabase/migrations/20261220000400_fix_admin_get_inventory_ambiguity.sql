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
