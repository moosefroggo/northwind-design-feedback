create table public.feedback_guest_budget (
  day date not null,
  route text not null check (route in ('style','motion')),
  used integer not null default 1,
  primary key (day,route)
);
alter table public.feedback_guest_budget enable row level security;
revoke all on public.feedback_guest_budget from public, anon, authenticated;
create function public.consume_feedback_guest_budget(request_kind text)
returns boolean language sql security definer set search_path = '' as $$
  with claimed as (
    insert into public.feedback_guest_budget(day,route)
    select (now() at time zone 'UTC')::date,request_kind where request_kind in ('style','motion')
    on conflict(day,route) do update set used = feedback_guest_budget.used + 1
      where feedback_guest_budget.used < case when request_kind = 'motion' then 12 else 60 end
    returning 1
  )
  select exists(select 1 from claimed);
$$;
revoke all on function public.consume_feedback_guest_budget(text) from public, anon, authenticated;
grant execute on function public.consume_feedback_guest_budget(text) to service_role;
