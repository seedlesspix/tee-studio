-- Paid-size reconciliation (Denise, 2026-12-08, order #17534): the paid webhook now rewrites
-- quantities / total_qty / roster from the Shopify order's ACTUAL paid lines (a customer can remove a
-- size or a roster line in the cart after Next Step). These two columns keep what the customer set in
-- the designer so the admin can flag "sizes changed in cart". Additive, nullable; no data touched;
-- policies unchanged.
alter table public.design_orders
  add column if not exists designed_quantities jsonb,
  add column if not exists designed_roster     jsonb;
