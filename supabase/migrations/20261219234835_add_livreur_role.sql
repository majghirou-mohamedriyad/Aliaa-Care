-- Add courier role and courier-specific order access.

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('admin', 'livreur', 'user'));

DROP POLICY IF EXISTS "Livreurs can view active orders" ON public.orders;
CREATE POLICY "Livreurs can view active orders" ON public.orders
FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'livreur'
  )
  AND status IN ('confirmed', 'shipped', 'delivered', 'cancelled')
);

DROP POLICY IF EXISTS "Livreurs can view order items" ON public.order_items;
CREATE POLICY "Livreurs can view order items" ON public.order_items
FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'livreur'
  )
);

DROP POLICY IF EXISTS "Livreurs can update delivery status" ON public.orders;
CREATE POLICY "Livreurs can update delivery status" ON public.orders
FOR UPDATE USING (
  EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'livreur'
  )
  AND status IN ('confirmed', 'shipped')
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'livreur'
  )
  AND status IN ('shipped', 'delivered', 'cancelled')
);
