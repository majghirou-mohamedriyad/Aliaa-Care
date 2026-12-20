ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_date date,
  ADD COLUMN IF NOT EXISTS stock_prepared_at timestamptz,
  ADD COLUMN IF NOT EXISTS inventory_tracking_started_at timestamptz;

UPDATE public.orders
SET delivery_date = created_at::date
WHERE delivery_date IS NULL;

ALTER TABLE public.orders
  ALTER COLUMN delivery_date SET DEFAULT CURRENT_DATE,
  ALTER COLUMN delivery_date SET NOT NULL;

CREATE TABLE IF NOT EXISTS public.product_inventory (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  on_hand numeric(14, 3) NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  unit text NOT NULL DEFAULT 'piece' CHECK (unit IN ('kg', 'g', 'l', 'ml', 'piece')),
  reorder_threshold numeric(14, 3) NOT NULL DEFAULT 0 CHECK (reorder_threshold >= 0),
  initialized boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_stock_reservations (
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  required_quantity numeric(14, 3) NOT NULL CHECK (required_quantity >= 0),
  reserved_quantity numeric(14, 3) NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  is_active boolean NOT NULL DEFAULT true,
  prepared_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, product_id)
);

CREATE INDEX IF NOT EXISTS order_stock_reservations_active_product_idx
  ON public.order_stock_reservations (product_id, is_active, order_id);

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid,
  product_name text NOT NULL,
  order_id uuid,
  quantity_delta numeric(14, 3) NOT NULL,
  unit text NOT NULL CHECK (unit IN ('kg', 'g', 'l', 'ml', 'piece')),
  movement_type text NOT NULL CHECK (movement_type IN ('opening', 'adjustment', 'production', 'order_consumption')),
  reason text NOT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_movements_product_created_idx
  ON public.inventory_movements (product_id, created_at DESC);

INSERT INTO public.product_inventory (product_id, unit)
SELECT p.id, CASE WHEN p.weight IS NULL OR btrim(p.weight::text) = '' THEN 'piece' ELSE 'g' END
FROM public.products p
ON CONFLICT (product_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public._inventory_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public._inventory_weight_to_unit(p_weight text, p_unit text)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_match text[];
  v_amount numeric;
  v_value text := lower(btrim(coalesce(p_weight, '')));
  v_base numeric;
  v_source_kind text;
BEGIN
  IF p_unit = 'piece' THEN
    RETURN 1;
  END IF;

  v_match := regexp_match(v_value, '([0-9]+([.,][0-9]+)?)');
  IF v_match IS NULL THEN
    RAISE EXCEPTION 'Poids invalide pour le calcul du stock: %', p_weight;
  END IF;
  v_amount := replace(v_match[1], ',', '.')::numeric;

  IF v_value ~ 'kg' THEN
    v_source_kind := 'mass';
    v_base := v_amount * 1000;
  ELSIF v_value ~ '(^|[^m])g([^a-z]|$)' OR v_value ~ '^[0-9]+([.,][0-9]+)?$' THEN
    v_source_kind := CASE WHEN p_unit IN ('l', 'ml') THEN 'volume' ELSE 'mass' END;
    v_base := v_amount;
  ELSIF v_value ~ 'ml' THEN
    v_source_kind := 'volume';
    v_base := v_amount;
  ELSIF v_value ~ '(^|[^m])l([^a-z]|$)' THEN
    v_source_kind := 'volume';
    v_base := v_amount * 1000;
  ELSE
    RAISE EXCEPTION 'Unité de poids non reconnue: %', p_weight;
  END IF;

  IF (p_unit IN ('kg', 'g') AND v_source_kind <> 'mass')
     OR (p_unit IN ('l', 'ml') AND v_source_kind <> 'volume') THEN
    RAISE EXCEPTION 'L’unité de la variante % ne correspond pas à l’unité de stock %.', p_weight, p_unit;
  END IF;

  IF p_unit = 'kg' OR p_unit = 'l' THEN
    RETURN round(v_base / 1000, 3);
  END IF;
  RETURN round(v_base, 3);
END;
$$;

CREATE OR REPLACE FUNCTION public._inventory_order_requirements(p_order_id uuid)
RETURNS TABLE(product_id uuid, required_quantity numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH direct_items AS (
    SELECT
      p.id AS product_id,
      (oi.quantity::numeric *
        CASE WHEN i.unit = 'piece' THEN 1
          ELSE public._inventory_weight_to_unit(
            coalesce(nullif(btrim(oi.selected_weight::text), ''), p.weight::text),
            i.unit
          )
        END
      ) AS required_quantity
    FROM public.order_items oi
    JOIN public.products p ON p.id = oi.product_id
    JOIN public.product_inventory i ON i.product_id = p.id
    WHERE oi.order_id = p_order_id
  ),
  pack_items AS (
    SELECT
      p.id AS product_id,
      (oi.quantity::numeric * pi.quantity::numeric *
        CASE WHEN i.unit = 'piece' THEN 1
          ELSE public._inventory_weight_to_unit(
            coalesce(nullif(btrim(pi.selected_weight), ''), p.weight::text),
            i.unit
          )
        END
      ) AS required_quantity
    FROM public.order_items oi
    JOIN public.packs pk ON pk.id = oi.product_id
    JOIN public.pack_items pi ON pi.pack_id = pk.id
    JOIN public.products p ON p.id = pi.product_id
    JOIN public.product_inventory i ON i.product_id = p.id
    WHERE oi.order_id = p_order_id
  )
  SELECT rows.product_id, round(sum(rows.required_quantity), 3)
  FROM (
    SELECT * FROM direct_items
    UNION ALL
    SELECT * FROM pack_items
  ) rows
  GROUP BY rows.product_id
  HAVING sum(rows.required_quantity) > 0;
$$;

CREATE OR REPLACE FUNCTION public._reallocate_inventory_reservations(p_product_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_on_hand numeric(14, 3);
BEGIN
  SELECT on_hand INTO v_on_hand
  FROM public.product_inventory
  WHERE product_id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  WITH allocation AS (
    SELECT
      r.order_id,
      least(
        r.required_quantity,
        greatest(
          v_on_hand - coalesce(
            sum(r.required_quantity) OVER (
              ORDER BY o.delivery_date, o.created_at, r.order_id
              ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
            ),
            0
          ),
          0
        )
      ) AS reserved_quantity
    FROM public.order_stock_reservations r
    JOIN public.orders o ON o.id = r.order_id
    WHERE r.product_id = p_product_id
      AND r.is_active
      AND r.prepared_at IS NULL
  )
  UPDATE public.order_stock_reservations r
  SET reserved_quantity = allocation.reserved_quantity,
      updated_at = now()
  FROM allocation
  WHERE r.order_id = allocation.order_id
    AND r.product_id = p_product_id;
END;
$$;

