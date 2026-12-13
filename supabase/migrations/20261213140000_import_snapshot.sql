-- Snapshot imports (AI价网 / PriceAI) can hold ~30k offers. Aggregate them in the database
-- so the Worker never has to download them all.
create index if not exists raw_offers_source_product_price_idx
  on raw_offers(source_id, canonical_product_id, price);

create or replace function public.imported_product_stats(p_source_ids text[])
returns table (
  canonical_product_id text,
  offer_count bigint,
  in_stock_count bigint,
  latest_seen_at timestamptz,
  lowest_offer jsonb
)
language sql
stable
set search_path = public
as $$
  with base as (
    select * from raw_offers
    where source_id = any(p_source_ids)
      and hidden = false
      and canonical_product_id is not null
  ),
  avail as (
    select * from base
    where status <> 'out_of_stock'
      and price is not null
      and effective_status not in ('unavailable', 'stale', 'failed')
      and freshness_status not in ('expired', 'failed')
      and (expires_at is null or expires_at > now())
  )
  select
    b.canonical_product_id,
    count(*) as offer_count,
    (select count(*) from avail a where a.canonical_product_id = b.canonical_product_id) as in_stock_count,
    max(coalesce(b.verified_at, b.last_seen_at, b.captured_at)) as latest_seen_at,
    (
      select to_jsonb(a) from avail a
      where a.canonical_product_id = b.canonical_product_id
      order by a.price asc, a.verified_at desc
      limit 1
    ) as lowest_offer
  from base b
  group by b.canonical_product_id;
$$;

revoke execute on function public.imported_product_stats(text[]) from public, anon, authenticated;
grant execute on function public.imported_product_stats(text[]) to service_role;
