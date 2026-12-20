CREATE OR REPLACE FUNCTION public._refresh_order_inventory(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status text;
  v_prepared_at timestamptz;
  v_tracking_started_at timestamptz;
  v_product_id uuid;
BEGIN
  SELECT status, stock_prepared_at, inventory_tracking_started_at
  INTO v_status, v_prepared_at, v_tracking_started_at
  FROM public.orders
  WHERE id = p_order_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_status IN ('confirmed', 'preparing') AND v_tracking_started_at IS NOT NULL THEN
    FOR v_product_id IN
      SELECT product_ids.product_id
      FROM (
        SELECT product_id
        FROM public.order_stock_reservations
        WHERE order_id = p_order_id
        UNION
        SELECT req.product_id
        FROM public._inventory_order_requirements(p_order_id) req
      ) product_ids
      ORDER BY product_ids.product_id
    LOOP
      PERFORM 1
      FROM public.product_inventory
      WHERE product_id = v_product_id
      FOR UPDATE;
    END LOOP;
  ELSE
    FOR v_product_id IN
      SELECT product_id
      FROM public.order_stock_reservations
      WHERE order_id = p_order_id
      ORDER BY product_id
    LOOP
      PERFORM 1
      FROM public.product_inventory
      WHERE product_id = v_product_id
      FOR UPDATE;
    END LOOP;
  END IF;

  IF v_status NOT IN ('confirmed', 'preparing') OR v_tracking_started_at IS NULL THEN
    UPDATE public.order_stock_reservations
    SET is_active = false,
        reserved_quantity = 0,
        updated_at = now()
    WHERE order_id = p_order_id
      AND prepared_at IS NULL
      AND is_active;
  ELSIF v_prepared_at IS NULL THEN
    UPDATE public.order_stock_reservations r
    SET is_active = false,
        reserved_quantity = 0,
        updated_at = now()
    WHERE r.order_id = p_order_id
      AND r.prepared_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public._inventory_order_requirements(p_order_id) req
        WHERE req.product_id = r.product_id
      );

    INSERT INTO public.order_stock_reservations
      (order_id, product_id, required_quantity, reserved_quantity, is_active, prepared_at, updated_at)
    SELECT p_order_id, req.product_id, req.required_quantity, 0, true, NULL, now()
    FROM public._inventory_order_requirements(p_order_id) req
    ON CONFLICT (order_id, product_id) DO UPDATE
      SET required_quantity = EXCLUDED.required_quantity,
          is_active = true,
          updated_at = now()
      WHERE public.order_stock_reservations.prepared_at IS NULL;
  END IF;

  FOR v_product_id IN
    SELECT DISTINCT r.product_id
    FROM public.order_stock_reservations r
    WHERE r.order_id = p_order_id
    ORDER BY r.product_id
  LOOP
    PERFORM public._reallocate_inventory_reservations(v_product_id);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public._handle_order_inventory_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public._refresh_order_inventory(NEW.order_id);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public._refresh_order_inventory(OLD.order_id);
    RETURN OLD;
  END IF;

  PERFORM public._refresh_order_inventory(OLD.order_id);
  IF NEW.order_id IS DISTINCT FROM OLD.order_id THEN
    PERFORM public._refresh_order_inventory(NEW.order_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._prevent_editing_prepared_order_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_order_id := OLD.order_id;
  ELSE
    v_order_id := NEW.order_id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.orders
    WHERE id = v_order_id AND stock_prepared_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Les articles ne peuvent plus être modifiés après la préparation du stock.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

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
    PERFORM public._refresh_order_inventory(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._stamp_new_order_inventory_tracking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.inventory_tracking_started_at := coalesce(NEW.inventory_tracking_started_at, now());
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._handle_inventory_product_create()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.product_inventory (product_id, unit)
  VALUES (
    NEW.id,
    CASE WHEN NEW.weight IS NULL OR btrim(NEW.weight::text) = '' THEN 'piece' ELSE 'g' END
  )
  ON CONFLICT (product_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._prevent_product_delete_with_active_orders()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.product_id = OLD.id
      AND o.status IN ('pending', 'confirmed', 'preparing')
  ) OR EXISTS (
    SELECT 1
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.pack_items pi ON pi.pack_id = oi.product_id
    WHERE pi.product_id = OLD.id
      AND o.status IN ('pending', 'confirmed', 'preparing')
  ) THEN
    RAISE EXCEPTION 'Ce produit est utilisé par une commande active. Désactivez-le au lieu de le supprimer.';
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public._prevent_pack_delete_with_active_orders()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.product_id = OLD.id
      AND o.status IN ('pending', 'confirmed', 'preparing')
  ) THEN
    RAISE EXCEPTION 'Ce pack est utilisé par une commande active. Désactivez-le au lieu de le supprimer.';
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public._release_order_inventory_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_product_id uuid;
BEGIN
  IF OLD.stock_prepared_at IS NOT NULL THEN
    RAISE EXCEPTION 'Une commande déjà préparée ne peut pas être supprimée. Annulez-la et gérez le retour de stock séparément.';
  END IF;

  FOR v_product_id IN
    SELECT product_id
    FROM public.order_stock_reservations
    WHERE order_id = OLD.id AND is_active
    ORDER BY product_id
  LOOP
    PERFORM 1
    FROM public.product_inventory
    WHERE product_id = v_product_id
    FOR UPDATE;
  END LOOP;

  FOR v_product_id IN
    SELECT product_id
    FROM public.order_stock_reservations
    WHERE order_id = OLD.id AND is_active
    ORDER BY product_id
  LOOP
    UPDATE public.order_stock_reservations
    SET is_active = false, reserved_quantity = 0, updated_at = now()
    WHERE order_id = OLD.id AND product_id = v_product_id;
    PERFORM public._reallocate_inventory_reservations(v_product_id);
  END LOOP;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_order_details(
  p_order_id uuid,
  p_updates jsonb,
  p_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item jsonb;
BEGIN
  IF NOT public._inventory_is_admin() THEN
    RAISE EXCEPTION 'Accès réservé à l’administration.';
  END IF;
  IF jsonb_typeof(p_updates) <> 'object' OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Données de commande invalides.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable.';
  END IF;
  IF v_order.stock_prepared_at IS NOT NULL THEN
    RAISE EXCEPTION 'Une commande déjà préparée ne peut plus être modifiée.';
  END IF;

  UPDATE public.orders
  SET customer_name = coalesce(p_updates->>'customer_name', customer_name),
      customer_phone = coalesce(p_updates->>'customer_phone', customer_phone),
      customer_address = coalesce(p_updates->>'customer_address', customer_address),
      customer_city = coalesce(p_updates->>'customer_city', customer_city),
      customer_region = CASE WHEN p_updates ? 'customer_region'
        THEN nullif(p_updates->>'customer_region', '') ELSE customer_region END,
      notes = CASE WHEN p_updates ? 'notes' THEN p_updates->>'notes' ELSE notes END,
      total = coalesce((p_updates->>'total')::numeric, total),
      delivery_date = coalesce((p_updates->>'delivery_date')::date, delivery_date)
  WHERE id = p_order_id;

  DELETE FROM public.order_items WHERE order_id = p_order_id;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.order_items (
      order_id, product_id, product_name, quantity, unit_price, cost_price,
      selected_weight, selected_flavors
    )
    VALUES (
      p_order_id,
      nullif(v_item->>'product_id', '')::uuid,
      coalesce(v_item->>'product_name', ''),
      greatest(coalesce((v_item->>'quantity')::integer, 1), 1),
      coalesce((v_item->>'unit_price')::numeric, 0),
      coalesce((v_item->>'cost_price')::numeric, 0),
      nullif(v_item->>'selected_weight', ''),
      ARRAY(
        SELECT jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(v_item->'selected_flavors') = 'array'
            THEN v_item->'selected_flavors' ELSE '[]'::jsonb END
        )
      )
    );
  END LOOP;

  UPDATE public.orders
  SET status = coalesce(p_updates->>'status', status),
      status_history = CASE WHEN p_updates ? 'status_history'
        THEN p_updates->'status_history' ELSE status_history END
  WHERE id = p_order_id;
END;
$$;

CREATE TRIGGER order_items_refresh_inventory
AFTER INSERT OR UPDATE OR DELETE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public._handle_order_inventory_change();

CREATE TRIGGER order_items_prevent_prepared_edit
BEFORE INSERT OR UPDATE OR DELETE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public._prevent_editing_prepared_order_items();

CREATE TRIGGER orders_refresh_inventory
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public._handle_order_status_inventory_change();

CREATE TRIGGER orders_stamp_inventory_tracking
BEFORE INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public._stamp_new_order_inventory_tracking();

CREATE TRIGGER products_create_inventory
AFTER INSERT ON public.products
FOR EACH ROW EXECUTE FUNCTION public._handle_inventory_product_create();

CREATE TRIGGER products_prevent_active_order_delete
BEFORE DELETE ON public.products
FOR EACH ROW EXECUTE FUNCTION public._prevent_product_delete_with_active_orders();

CREATE TRIGGER packs_prevent_active_order_delete
BEFORE DELETE ON public.packs
FOR EACH ROW EXECUTE FUNCTION public._prevent_pack_delete_with_active_orders();

CREATE TRIGGER orders_release_inventory_before_delete
BEFORE DELETE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public._release_order_inventory_before_delete();

