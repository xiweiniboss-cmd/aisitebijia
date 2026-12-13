-- PriceAI primary, AI价网 fills the gaps.
-- A site product is "covered" when PriceAI currently has >= 1 visible-or-duplicate-hidden, unexpired, in-stock offer
-- mapped to it. Catch-all buckets (other-product, other-tool-account, chatgpt-misc, chatgpt-pro-unspecified) are never covered.
-- Covered products: AI价网 rows are hidden with hidden_reason = 'superseded:priceai' (status untouched).
-- Uncovered products: those rows are restored, and a PriceAI row whose URL is also a visible AI价网 row is hidden as
-- 'duplicate:aiprice' so the same shop listing is not shown twice.
-- Never deletes. Runs inside the database because the Worker has a small subrequest budget and a plain PATCH over
-- tens of thousands of rows exceeds the 8s PostgREST statement timeout.
--
-- ROLLBACK
--   update raw_offers set hidden = false, hidden_reason = null where hidden_reason in ('superseded:priceai', 'duplicate:aiprice');
--   drop function public.reconcile_priceai_primary();
--   (and redeploy the previous code, otherwise the next sync re-applies the rule)

create or replace function public.reconcile_priceai_primary()
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '300s'
as $$
declare
  covered text[];
  n_hide_ai int := 0;
  n_restore_ai int := 0;
  n_hide_dup int := 0;
  n_restore_dup int := 0;
begin
  select coalesce(array_agg(distinct canonical_product_id), '{}') into covered
    from raw_offers
   where source_id = 'priceai-cc-snapshot'
     and canonical_product_id is not null
     and canonical_product_id not in ('other-product', 'other-tool-account', 'chatgpt-misc', 'chatgpt-pro-unspecified')
     and (hidden = false or hidden_reason = 'duplicate:aiprice')
     and (expires_at is null or expires_at > now())
     and status <> 'out_of_stock';

  update raw_offers
     set hidden = true, hidden_reason = 'superseded:priceai', updated_at = now()
   where source_id = 'aiprice-club-snapshot' and hidden = false
     and canonical_product_id = any(covered);
  get diagnostics n_hide_ai = row_count;

  update raw_offers
     set hidden = false, hidden_reason = null, updated_at = now()
   where source_id = 'aiprice-club-snapshot' and hidden = true and hidden_reason = 'superseded:priceai'
     and (canonical_product_id is null or not (canonical_product_id = any(covered)));
  get diagnostics n_restore_ai = row_count;

  update raw_offers p
     set hidden = true, hidden_reason = 'duplicate:aiprice', updated_at = now()
   where p.source_id = 'priceai-cc-snapshot' and p.hidden = false
     and (p.canonical_product_id is null or not (p.canonical_product_id = any(covered)))
     and exists (select 1 from raw_offers a where a.source_id = 'aiprice-club-snapshot' and a.hidden = false and a.url = p.url);
  get diagnostics n_hide_dup = row_count;

  update raw_offers p
     set hidden = false, hidden_reason = null, updated_at = now()
   where p.source_id = 'priceai-cc-snapshot' and p.hidden = true and p.hidden_reason = 'duplicate:aiprice'
     and (p.canonical_product_id = any(covered)
          or not exists (select 1 from raw_offers a where a.source_id = 'aiprice-club-snapshot' and a.hidden = false and a.url = p.url));
  get diagnostics n_restore_dup = row_count;

  return jsonb_build_object('covered', to_jsonb(covered), 'hiddenAiprice', n_hide_ai, 'restoredAiprice', n_restore_ai,
                            'hiddenPriceAiDuplicates', n_hide_dup, 'restoredPriceAiDuplicates', n_restore_dup);
end;
$$;
revoke execute on function public.reconcile_priceai_primary() from public, anon, authenticated;
grant execute on function public.reconcile_priceai_primary() to service_role;
