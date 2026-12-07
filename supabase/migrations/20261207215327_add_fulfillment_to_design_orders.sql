-- Shopify fulfillment (Denise, 2026-12-07): when Shopify sends orders/fulfilled or
-- orders/partially_fulfilled, record it on the paid design_orders row(s) WITHOUT changing
-- status (the row stays 'completed' = paid, same pattern as cancellations). The admin derives
-- "Picked up" / "Shipped" / "Partially fulfilled" from these. Additive, nullable; no data
-- touched; policies unchanged.
alter table public.design_orders
  add column if not exists fulfilled_at         timestamptz,
  add column if not exists fulfillment_status   text,
  add column if not exists fulfillment_tracking jsonb;
