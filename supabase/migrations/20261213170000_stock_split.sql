-- Stock split: invalid offers are hidden (raw_offers.hidden + hidden_reason), out-of-stock offers stay visible=false-free
-- but are counted/listed separately ("缺货" section) and never feed lowest prices or the main list.
--
-- ROLLBACK NOTES
--   * imported_product_stats: re-create the previous definition from 20261213150000_faster_imported_stats.sql
--     (drop function first: the new one returns an extra column).
--   * hidden rows: update raw_offers set hidden = false, hidden_reason = null where hidden_reason like 'invalid:%';
--   * renew_source_offers: drop function public.renew_source_offers(text, timestamptz, timestamptz);
--   * column: alter table raw_offers drop column hidden_reason;  (optional; harmless to keep)

alter table public.raw_offers add column if not exists hidden_reason text;

drop function if exists public.imported_product_stats(text[]);
create function public.imported_product_stats(p_source_ids text[])
returns table (
  canonical_product_id text,
  offer_count bigint,        -- in-stock, valid, unexpired offers (the main list)
  in_stock_count bigint,     -- same as offer_count (kept for API compatibility)
  latest_seen_at timestamptz,
  lowest_offer jsonb,        -- cheapest in-stock offer only
  out_of_stock_count bigint  -- valid, unexpired offers the source marks out of stock (the 缺货 section)
)
language sql stable set search_path = public
as $$
  with base as (
    select r.id, r.canonical_product_id, r.price, r.verified_at,
      coalesce(r.verified_at, r.last_seen_at, r.captured_at) as seen_at,
      (r.expires_at is null or r.expires_at > now()) and r.freshness_status not in ('expired', 'failed') as live,
      r.status, r.effective_status
    from raw_offers r
    where r.source_id = any(p_source_ids) and r.hidden = false
      and r.canonical_product_id is not null and r.url is not null and r.price is not null
  ),
  tagged as (
    select b.*,
      (b.live and b.status <> 'out_of_stock' and b.effective_status not in ('unavailable', 'stale', 'failed')) as is_avail,
      (b.live and b.status = 'out_of_stock') as is_oos
    from base b
  ),
  agg as (
    select t.canonical_product_id,
      count(*) filter (where t.is_avail) as offer_count,
      count(*) filter (where t.is_oos) as out_of_stock_count,
      max(t.seen_at) filter (where t.is_avail or t.is_oos) as latest_seen_at
    from tagged t group by t.canonical_product_id
    having count(*) filter (where t.is_avail or t.is_oos) > 0
  ),
  lowest as (
    select distinct on (t.canonical_product_id) t.canonical_product_id, t.id
    from tagged t where t.is_avail
    order by t.canonical_product_id, t.price asc, t.verified_at desc
  )
  select a.canonical_product_id, a.offer_count, a.offer_count as in_stock_count, a.latest_seen_at,
    (select to_jsonb(o) from raw_offers o where o.id = l.id) as lowest_offer,
    a.out_of_stock_count
  from agg a left join lowest l using (canonical_product_id);
$$;

revoke execute on function public.imported_product_stats(text[]) from public, anon, authenticated;
grant execute on function public.imported_product_stats(text[]) to service_role;

-- Renewing ~70k rows with a plain PATCH exceeds the 8s PostgREST statement timeout (that broke the 16:05 sync).
-- Only rows in the second half of their TTL are rewritten, so steady state rewrites each row about every TTL/2.
create or replace function public.renew_source_offers(p_source_id text, p_now timestamptz, p_expires timestamptz)
returns bigint
language plpgsql
security definer
set search_path = public
set statement_timeout = '300s'
as $$
declare n bigint;
begin
  update raw_offers
     set last_seen_at = p_now, verified_at = p_now, expires_at = p_expires
   where source_id = p_source_id and hidden = false
     and (expires_at is null or expires_at < p_now + (p_expires - p_now) / 2);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.renew_source_offers(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.renew_source_offers(text, timestamptz, timestamptz) to service_role;
