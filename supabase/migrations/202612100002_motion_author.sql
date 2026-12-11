create function public.require_motion_owner()
returns trigger
language plpgsql security definer
set search_path = '' as $$
begin
  if exists(select 1 from jsonb_array_elements(new.patch) operation where operation ? 'motion')
     and not exists(
       select 1 from public.feedback_sessions session
       where session.id = new.session_id and session.owner_id = new.author_id
     ) then
    raise exception 'Only the session owner can add source code to a motion draft';
  end if;
  return new;
end;
$$;
revoke all on function public.require_motion_owner() from public;
create trigger feedback_edits_motion_owner
before insert on public.feedback_edits
for each row execute function public.require_motion_owner();
