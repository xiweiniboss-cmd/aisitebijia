-- imported_product_stats got slow (6s, near the 8s PostgREST limit) once non-GPT AI价网 categories pushed the
-- imported rows past 70k. Same output, one pass over narrow columns instead of correlated subqueries per product.
create or replace function public.imported_product_stats(p_source_ids text[])
returns table (canonical_product_id text, offer_count bigint, in_stock_count bigint, latest_seen_at timestamptz, lowest_offer jsonb)
language sql stable set search_path = public
as $$
  with base as (
    select r.id, r.canonical_product_id, r.price, r.verified_at,
      coalesce(r.verified_at, r.last_seen_at, r.captured_at) as seen_at,
      (r.status <> 'out_of_stock'
        and r.price is not null
        and r.effective_status not in ('unavailable', 'stale', 'failed')
        and r.freshness_status not in ('expired', 'failed')
        and (r.expires_at is null or r.expires_at > now())) as is_avail
    from raw_offers r
    where r.source_id = any(p_source_ids) and r.hidden = false and r.canonical_product_id is not null
  ),
  agg as (
    select b.canonical_product_id, count(*) as offer_count, count(*) filter (where b.is_avail) as in_stock_count, max(b.seen_at) as latest_seen_at
    from base b group by b.canonical_product_id
  ),
  lowest as (
    select distinct on (b.canonical_product_id) b.canonical_product_id, b.id
    from base b where b.is_avail
    order by b.canonical_product_id, b.price asc, b.verified_at desc
  )
  select a.canonical_product_id, a.offer_count, a.in_stock_count, a.latest_seen_at,
    (select to_jsonb(o) from raw_offers o where o.id = l.id) as lowest_offer
  from agg a left join lowest l using (canonical_product_id);
$$;

revoke execute on function public.imported_product_stats(text[]) from public, anon, authenticated;
grant execute on function public.imported_product_stats(text[]) to service_role;
