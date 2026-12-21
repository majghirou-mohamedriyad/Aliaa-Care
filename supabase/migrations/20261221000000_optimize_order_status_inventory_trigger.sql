CREATE OR REPLACE FUNCTION public._handle_order_status_inventory_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('shipped', 'delivered')
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NEW.stock_prepared_at IS NULL
     AND EXISTS (
       SELECT 1 FROM public.order_stock_reservations
       WHERE order_id = NEW.id
     ) THEN
    RAISE EXCEPTION 'Le stock de cette commande doit être préparé avant son expédition.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('pending', 'confirmed')
       AND NEW.status IN ('confirmed', 'preparing')
       AND NEW.inventory_tracking_started_at IS NULL THEN
      UPDATE public.orders
      SET inventory_tracking_started_at = now()
      WHERE id = NEW.id;
    END IF;

    IF NEW.stock_prepared_at IS NULL AND (
      (OLD.status IN ('confirmed', 'preparing') AND NEW.status NOT IN ('confirmed', 'preparing'))
      OR (OLD.status NOT IN ('confirmed', 'preparing') AND NEW.status IN ('confirmed', 'preparing'))
      OR (
        OLD.status IN ('confirmed', 'preparing')
        AND NEW.status IN ('confirmed', 'preparing')
        AND OLD.inventory_tracking_started_at IS NULL
      )
    ) THEN
      PERFORM public._refresh_order_inventory(NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
