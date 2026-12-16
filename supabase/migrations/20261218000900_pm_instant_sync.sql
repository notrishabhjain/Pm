-- =============================================================================
-- PM Workspace - instant two-way sync with TaskMind
-- =============================================================================
--
-- 1. Puts the tables the phone listens to in Supabase Realtime's publication,
--    so a tick or a new task in PM reaches the phone in seconds instead of at
--    its next scheduled sync. Without this the phone still syncs on its timer.
-- 2. pm_tm_sync_status(): what is still waiting for the phone, and when the
--    phone last synced. Read by the PM header.
-- 3. pm_tm_sync_now(): the "Sync now" button. Brings both copies of every
--    linked task level (the later edit wins, as everywhere else), queues
--    recent tasks that never got across, and returns the status.
--
-- Safe to run twice, and safe to run before TaskMind's schema exists.
-- =============================================================================

do $$
declare t text;
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        foreach t in array array['tasks', 'web_new_tasks', 'review_items'] loop
            if to_regclass('public.' || t) is not null
               and not exists (select 1 from pg_publication_tables
                               where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
                execute format('alter publication supabase_realtime add table public.%I', t);
            end if;
        end loop;
    end if;
end $$;

-- -----------------------------------------------------------------------------
-- Status
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_sync_status()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_uid     uuid := auth.uid();
    v_waiting int := 0;
    v_queued  int := 0;
    v_last    timestamptz;
    v_paused  boolean := false;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    select coalesce(tm_sync_paused, false) into v_paused from pm_profile where owner = v_uid;
    if to_regclass('public.tasks') is not null then
        -- edits made here that the phone has not applied yet: the phone stamps
        -- the task's own updated_at when it applies one, so it overtakes this
        execute 'select count(*) from public.tasks where owner = $1 and web_updated_at is not null and web_updated_at > updated_at'
            into v_waiting using v_uid;
    end if;
    if to_regclass('public.web_new_tasks') is not null then
        execute 'select count(*) from public.web_new_tasks where owner = $1' into v_queued using v_uid;
    end if;
    if to_regclass('public.matters') is not null then
        -- the phone rewrites its matters on every sync, so this is its pulse
        execute 'select max(updated_at) from public.matters where owner = $1' into v_last using v_uid;
    end if;
    return jsonb_build_object(
        'connected',  to_regclass('public.tasks') is not null,
        'paused',     v_paused,
        'waiting',    v_waiting + v_queued,
        'last_phone_sync', v_last);
end $$;

-- -----------------------------------------------------------------------------
-- Sync now
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_sync_now()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_uid     uuid := auth.uid();
    v_link    pm_tm_link;
    v_task    pm_task;
    v_row     jsonb;
    v_tm_time timestamptz;
    n_in int := 0; n_out int := 0; n_new int := 0;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if to_regclass('public.tasks') is null or to_regclass('public.web_new_tasks') is null then
        return pm_tm_sync_status() || jsonb_build_object('sent', 0, 'received', 0, 'queued', 0);
    end if;
    if exists (select 1 from pm_profile where owner = v_uid and tm_sync_paused) then
        return pm_tm_sync_status() || jsonb_build_object('sent', 0, 'received', 0, 'queued', 0);
    end if;

    -- linked tasks: whichever side was edited last wins
    for v_link in select * from pm_tm_link where owner = v_uid and state = 'linked' and tm_task_id is not null loop
        select * into v_task from pm_task where id = v_link.pm_task_id;
        execute 'select to_jsonb(t) from public.tasks t where t.id = $1' using v_link.tm_task_id into v_row;
        continue when v_task.id is null or v_row is null;
        v_tm_time := greatest((v_row ->> 'updated_at')::timestamptz,
                              coalesce((v_row ->> 'web_updated_at')::timestamptz, (v_row ->> 'updated_at')::timestamptz));
        if v_task.updated_at >= v_tm_time then
            if pm_tm_push(v_task, v_link.tm_task_id) = 'applied' then n_out := n_out + 1; end if;
        else
            if pm_tm_apply_in(v_row) = 'applied' then n_in := n_in + 1; end if;
        end if;
    end loop;

    -- tasks made on either side in the last week that never got across
    for v_task in select t.* from pm_task t
                  left join pm_space s on s.id = t.space_id
                  where t.owner = v_uid and t.created_at > now() - interval '7 days' and coalesce(s.tm_sync, true)
                    and not exists (select 1 from pm_tm_link l where l.pm_task_id = t.id) loop
        if pm_tm_queue(v_task) = 'queued' then n_new := n_new + 1; end if;
    end loop;
    for v_row in execute 'select to_jsonb(t) from public.tasks t where t.owner = $1
                          and greatest(t.updated_at, coalesce(t.web_updated_at, t.updated_at)) > now() - interval ''7 days''' using v_uid loop
        continue when exists (select 1 from pm_tm_link where tm_task_id = v_row ->> 'id');
        if pm_tm_apply_in(v_row) in ('created', 'linked') then n_in := n_in + 1; end if;
    end loop;

    return pm_tm_sync_status() || jsonb_build_object('sent', n_out, 'received', n_in, 'queued', n_new);
end $$;

grant execute on function public.pm_tm_sync_status() to authenticated;
grant execute on function public.pm_tm_sync_now() to authenticated;
