-- =============================================================================
-- Approve anywhere, and a bigger Today.
--
-- 1. A TaskMind maybe approved here becomes a task here at once. It used to
--    wait for the phone: the decision was written on review_items, the phone
--    made the task at its next sync, and only then did the task come back to
--    this app - minutes or hours later if the phone was asleep. Now
--    pm_tm_approve makes the task here straight away, with a pending link,
--    and records its id on the maybe (review_items.web_origin_id). The phone
--    makes its own copy when it applies the decision, sends that id back as
--    the task's web_origin_id, and the inbound sync links the two instead of
--    adding a second task. A phone without that update is still matched by
--    title, as tasks created here always have been.
-- 2. Today ("Do now") may hold up to 30 items; the default is 10. A profile
--    still on the old fixed default of 5 moves to 10.
--
-- Safe to run more than once.
-- =============================================================================

-- 1 --------------------------------------------------------------------------
do $$
begin
    if to_regclass('public.review_items') is not null then
        alter table public.review_items add column if not exists web_origin_id text;
    end if;
end $$;

create or replace function public.pm_tm_approve(p_id text, p_title text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
    v_owner uuid := auth.uid();
    v_item  jsonb;
    v_task  uuid := gen_random_uuid();
    v_title text;
    v_due   timestamptz;
begin
    if v_owner is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if to_regclass('public.review_items') is null then
        raise exception 'TaskMind is not set up in this project' using errcode = 'P0002';
    end if;
    execute 'select to_jsonb(r) from public.review_items r
             where r.id = $1 and r.owner = $2 and upper(r.state) = ''PENDING'' and r.web_decision is null'
       into v_item using p_id, v_owner;
    if v_item is null then return null; end if;   -- already decided, here or on the phone

    v_title := left(coalesce(nullif(trim(p_title), ''), nullif(trim(v_item ->> 'title'), ''), '(untitled)'), 500);
    v_due := (v_item ->> 'due_at')::timestamptz;

    -- made here as if it came in from the phone: nothing is queued back out
    perform set_config('pm.sync_dir', 'in', true);
    perform set_config('pm.actor', 'taskmind', true);
    insert into pm_task (id, owner, title, notes, category, priority, due_at, due_has_time,
                         source_type, source_label, evidence, tm_inbox)
    values (v_task, v_owner, v_title, nullif(v_item ->> 'notes', ''), 'todo', pm_tm_priority_in(v_item ->> 'priority'),
            v_due, pm_tm_has_time(v_due), 'taskmind', v_item ->> 'source_label', v_item ->> 'evidence', false);
    perform set_config('pm.sync_dir', '', true);
    perform set_config('pm.actor', '', true);

    -- the phone's copy links to this one when it arrives
    insert into pm_tm_link (owner, pm_task_id, state, pending_title)
    values (v_owner, v_task, 'pending', v_title)
    on conflict (pm_task_id) do nothing;

    if exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = 'review_items' and column_name = 'web_origin_id') then
        execute 'update public.review_items set web_decision = ''APPROVED'', web_decided_at = now(), web_origin_id = $1
                 where id = $2 and owner = $3'
           using v_task::text, p_id, v_owner;
    else
        execute 'update public.review_items set web_decision = ''APPROVED'', web_decided_at = now()
                 where id = $1 and owner = $2'
           using p_id, v_owner;
    end if;
    perform pm_tm_log(v_owner, 'out', v_task, p_id, 'maybe_approved',
                      'Added here at once; the phone adds its copy at its next sync and the two are linked');
    return v_task;
end $$;

revoke execute on function public.pm_tm_approve(text, text) from public, anon;
grant execute on function public.pm_tm_approve(text, text) to authenticated;

-- 2 --------------------------------------------------------------------------
alter table public.pm_profile drop constraint if exists pm_profile_focus_size_check;
alter table public.pm_profile add constraint pm_profile_focus_size_check check (focus_size between 1 and 30);
alter table public.pm_profile alter column focus_size set default 10;
update public.pm_profile set focus_size = 10 where focus_size = 5;
