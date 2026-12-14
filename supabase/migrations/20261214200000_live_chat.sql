begin;

create table public.chat_sessions (
  id uuid primary key,
  token_hash text not null check (length(token_hash) = 64),
  site text not null,
  page text not null,
  ip_hash text not null,
  ua text not null,
  verified_until timestamptz,
  status text not null default 'open' check (status in ('open', 'closed')),
  unread_admin integer not null default 0,
  unread_user integer not null default 0,
  last_msg text not null default '',
  last_sender text,
  last_id bigint not null default 0,
  last_msg_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chat_sessions_recent on public.chat_sessions (updated_at desc);

create table public.chat_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  sender text not null check (sender in ('user', 'admin')),
  body text not null check (length(body) <= 2000),
  att_key text,
  att_type text,
  att_name text,
  att_size integer check (att_size between 1 and 5242880),
  created_at timestamptz not null default now(),
  check (body <> '' or att_key is not null)
);
create index chat_messages_thread on public.chat_messages (session_id, id);

create table public.chat_presence (
  k text primary key check (k = 'admin'),
  last_seen timestamptz not null
);
create table public.chat_limits (
  ip_hash text primary key,
  day date not null,
  sent integer not null default 0,
  sessions integer not null default 0,
  images integer not null default 0,
  last_sent timestamptz
);

alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_presence enable row level security;
alter table public.chat_limits enable row level security;
revoke all on public.chat_sessions, public.chat_messages, public.chat_presence, public.chat_limits from public, anon, authenticated;
grant select, insert, update, delete on public.chat_sessions, public.chat_messages, public.chat_presence, public.chat_limits to service_role;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('chat-images', 'chat-images', false, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Reserve quota before touching Storage. A failed upload still consumes its reservation.
create function public.chat_reserve(ip_key text, new_session boolean, image boolean)
returns boolean language plpgsql set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Shanghai')::date;
begin
  insert into chat_limits(ip_hash, day) values (ip_key, today) on conflict do nothing;
  update chat_limits set
    sent = (case when day = today then sent else 0 end) + 1,
    sessions = (case when day = today then sessions else 0 end) + new_session::int,
    images = (case when day = today then images else 0 end) + image::int,
    day = today, last_sent = now()
  where ip_hash = ip_key and (last_sent is null or last_sent <= now() - interval '1.2 seconds')
    and (day <> today or (sent < 120 and (not new_session or sessions < 10) and (not image or images < 20)));
  return found;
end $$;

-- Serialize writes for a conversation before allocating message IDs. The preview
-- and unread counts commit with the message, including on the very first send.
create function public.chat_append(sid uuid, msg jsonb, new_hash text, verified boolean)
returns bigint language plpgsql set search_path = public as $$
declare
  mid bigint;
  visitor boolean := msg->>'sender' = 'user';
begin
  if new_hash is not null then
    insert into chat_sessions(id, token_hash, site, page, ip_hash, ua)
    values (sid, new_hash, msg->>'site', msg->>'page', msg->>'ip_hash', msg->>'ua');
  end if;
  perform 1 from chat_sessions where id = sid and status = 'open' for update;
  if not found then raise exception 'chat_closed' using errcode = 'P0001'; end if;

  insert into chat_messages(session_id, sender, body, att_key, att_type, att_name, att_size)
  values (sid, msg->>'sender', msg->>'body', msg->>'att_key', msg->>'att_type', msg->>'att_name',
    (msg->>'att_size')::int) returning id into mid;
  update chat_sessions set last_id = mid, last_sender = msg->>'sender',
    last_msg = coalesce(nullif(left(msg->>'body', 100), ''), '[图片]'),
    last_msg_at = now(), updated_at = now(),
    unread_user = unread_user + (not visitor)::int, unread_admin = unread_admin + visitor::int,
    page = case when visitor then msg->>'page' else page end,
    ip_hash = case when verified then msg->>'ip_hash' else ip_hash end,
    verified_until = case when verified then now() + interval '15 minutes' else verified_until end
  where id = sid;
  return mid;
end $$;

revoke execute on function public.chat_reserve(text, boolean, boolean), public.chat_append(uuid, jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.chat_reserve(text, boolean, boolean), public.chat_append(uuid, jsonb, text, boolean) to service_role;
commit;
