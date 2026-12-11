create table public.feedback_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  revision integer not null default 0,
  saved_revision integer not null default 0,
  saved_commit text,
  created_at timestamptz not null default now()
);
create table public.feedback_members (
  session_id uuid not null references public.feedback_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (session_id, user_id)
);
create table public.feedback_edits (
  id uuid primary key,
  session_id uuid not null references public.feedback_sessions(id) on delete cascade,
  revision integer not null,
  author_id uuid not null references auth.users(id),
  feedback text not null check (char_length(feedback) between 1 and 1000),
  route text not null check (route in ('rule','model')),
  patch jsonb not null check (jsonb_typeof(patch) = 'array' and octet_length(patch::text) <= 12000),
  created_at timestamptz not null default now(),
  unique (session_id, revision)
);
create table public.feedback_model_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_request timestamptz not null default now()
);

alter table public.feedback_sessions enable row level security;
alter table public.feedback_members enable row level security;
alter table public.feedback_edits enable row level security;
alter table public.feedback_model_requests enable row level security;
revoke all on public.feedback_sessions, public.feedback_members, public.feedback_edits, public.feedback_model_requests from anon, authenticated;
grant select on public.feedback_sessions, public.feedback_members, public.feedback_edits to authenticated;
grant all on public.feedback_sessions, public.feedback_members, public.feedback_edits, public.feedback_model_requests to service_role;

create policy self_membership on public.feedback_members for select to authenticated
  using (user_id = (select auth.uid()));
create policy member_sessions on public.feedback_sessions for select to authenticated
  using (exists(select 1 from public.feedback_members m where m.session_id = feedback_sessions.id and m.user_id = (select auth.uid())));
create policy member_edits on public.feedback_edits for select to authenticated
  using (exists(select 1 from public.feedback_members m where m.session_id = feedback_edits.session_id and m.user_id = (select auth.uid())));

create function public.open_feedback_session(link_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to open a session'; end if;
  if link_id is null then
    insert into public.feedback_sessions (owner_id) values (uid) returning id into link_id;
  end if;
  if not exists(select 1 from public.feedback_sessions s where s.id = link_id) then
    raise exception 'Session link expired or invalid';
  end if;
  insert into public.feedback_members values (link_id, uid) on conflict do nothing;
  return link_id;
end;
$$;

create function public.append_feedback_edit(
  edit_id uuid, link_id uuid, base_revision integer, body text, engine text, operations jsonb
) returns public.feedback_edits language plpgsql security definer set search_path = '' as $$
declare next_revision integer;
declare row_value public.feedback_edits;
declare uid uuid := auth.uid();
begin
  if uid is null or not exists(select 1 from public.feedback_members m where m.session_id = link_id and m.user_id = uid) then
    raise exception 'Join the session before editing';
  end if;
  -- Serialize appends per session and accept a repeated request after a lost response.
  perform 1 from public.feedback_sessions where id = link_id for update;
  select * into row_value from public.feedback_edits where id = edit_id and session_id = link_id and author_id = uid;
  if found then return row_value; end if;
  update public.feedback_sessions set revision = revision + 1
    where id = link_id and revision = base_revision and revision < 200 returning revision into next_revision;
  if next_revision is null then raise exception 'The revision changed or the demo has reached 200 edits'; end if;
  insert into public.feedback_edits (id, session_id, revision, author_id, feedback, route, patch)
    values (edit_id, link_id, next_revision, uid, body, engine, operations) returning * into row_value;
  return row_value;
end;
$$;

revoke all on function public.open_feedback_session(uuid), public.append_feedback_edit(uuid,uuid,integer,text,text,jsonb) from public;
grant execute on function public.open_feedback_session(uuid), public.append_feedback_edit(uuid,uuid,integer,text,text,jsonb) to authenticated;
alter publication supabase_realtime add table public.feedback_edits, public.feedback_sessions;

create function public.claim_feedback_model_request(uid uuid)
returns boolean language sql security definer set search_path = '' as $$
  with accepted as (
    insert into public.feedback_model_requests(user_id) values (uid)
    on conflict (user_id) do update set last_request = now()
      where feedback_model_requests.last_request < now() - interval '8 seconds'
    returning 1
  )
  select exists(select 1 from accepted);
$$;
revoke all on function public.claim_feedback_model_request(uuid) from public;
grant execute on function public.claim_feedback_model_request(uuid) to service_role;
