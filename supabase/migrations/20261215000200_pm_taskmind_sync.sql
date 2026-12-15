-- =============================================================================
-- PM Workspace - two-way sync with TaskMind (FR-SYN-1..8, FR-SYN-10)
-- =============================================================================
--
-- Runs inside Postgres as triggers, so it works with every browser closed.
-- It follows the contract TaskMind already has:
--
--   * The phone owns tasks. It pulls browser edits, then pushes its rows to
--     public.tasks (an upsert of changed rows), then deletes tombstones.
--   * A browser edits a public.tasks row in place and stamps web_updated_at.
--     The phone applies the edit when web_updated_at is later than its own
--     updatedAt - later edit wins, no merge.
--   * A browser never inserts into public.tasks. New tasks go to
--     public.web_new_tasks; the phone creates them through its intake funnel.
--
-- This file never changes a TaskMind column that TaskMind's own web page does
-- not already write (title, notes, due_at, reminder_at, priority, status,
-- tags - only the waiting-on tag - area, planned_for), and it never blocks the
-- phone's push: every trigger catches its own errors and writes them to
-- pm_sync_log instead.
--
-- Loop guard: a transaction-local setting pm.sync_dir is 'in' while a
-- TaskMind change is being written here and 'out' while one of ours is being
-- written there; each trigger exits when it sees the other direction.
--
-- Safe to run twice. Safe to run before TaskMind's schema exists: the
-- triggers on public.tasks are created only when that table is there, so run
-- this file again after applying TaskMind's schema.
-- =============================================================================

-- PM-side record of which TaskMind matter a task came from (mapping, FR-SYN-7)
alter table public.pm_task add column if not exists tm_matter_id text;
alter table public.pm_profile add column if not exists tm_paused_at timestamptz;

-- -----------------------------------------------------------------------------
-- Pure mapping helpers (mirrored in src/lib/sync/mapping.ts and unit-tested)
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_priority_out(p text) returns text
language sql immutable as $$
    select case p when 'P0' then 'URGENT' when 'P1' then 'HIGH' when 'P3' then 'LOW' else 'MEDIUM' end
$$;

create or replace function public.pm_tm_priority_in(p text) returns text
language sql immutable as $$
    select case upper(coalesce(p, '')) when 'URGENT' then 'P0' when 'HIGH' then 'P1' when 'LOW' then 'P3' else 'P2' end
$$;

create or replace function public.pm_tm_has_waiting(p_tags text[]) returns boolean
language sql immutable as $$
    select exists (select 1 from unnest(coalesce(p_tags, '{}')) t where lower(t) = 'waiting-on')
$$;

create or replace function public.pm_tm_strip_waiting(p_tags text[]) returns text[]
language sql immutable as $$
    select coalesce(array_agg(t order by ord), '{}')
    from unnest(coalesce(p_tags, '{}')) with ordinality u(t, ord)
    where lower(t) <> 'waiting-on'
$$;

-- TaskMind status + tags -> category here
create or replace function public.pm_tm_category_in(p_status text, p_tags text[], p_current text) returns text
language sql immutable as $$
    select case upper(coalesce(p_status, 'ACTIVE'))
        when 'COMPLETED' then 'done'
        when 'ARCHIVED'  then 'dropped'
        when 'DELETED'   then coalesce(p_current, 'todo')
        else case
            when public.pm_tm_has_waiting(p_tags) then 'waiting'
            when p_current in ('todo','doing') then p_current
            else 'todo' end
    end
$$;

-- category here -> TaskMind status
create or replace function public.pm_tm_status_out(p_category text, p_deleted boolean) returns text
language sql immutable as $$
    select case
        when p_deleted then 'DELETED'
        when p_category = 'done' then 'COMPLETED'
        when p_category = 'dropped' then 'ARCHIVED'
        else 'ACTIVE' end
$$;

-- TaskMind's tags with only the waiting-on tag changed to match the category
create or replace function public.pm_tm_tags_out(p_tm_tags text[], p_category text) returns text[]
language sql immutable as $$
    select case when p_category = 'waiting'
        then public.pm_tm_strip_waiting(p_tm_tags) || array['waiting-on']
        else public.pm_tm_strip_waiting(p_tm_tags) end
$$;

-- "Has a time of day": TaskMind stores date-only dues at midnight or 23:59 IST.
create or replace function public.pm_tm_has_time(p_due timestamptz) returns boolean
language sql immutable as $$
    select p_due is not null and to_char(p_due at time zone 'Asia/Kolkata', 'HH24:MI') not in ('00:00','23:59')
$$;

create or replace function public.pm_tm_log(p_owner uuid, p_dir text, p_task uuid, p_tm text, p_outcome text,
                                            p_detail text default null, p_lost jsonb default null)
returns void language sql security definer set search_path = public as $$
    insert into pm_sync_log (owner, direction, pm_task_id, tm_task_id, outcome, detail, lost_value)
    values (p_owner, p_dir, p_task, p_tm, p_outcome, p_detail, p_lost)
$$;

-- -----------------------------------------------------------------------------
-- Outbound writer: our task -> TaskMind's row, as a web edit
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_push(p_task public.pm_task, p_tm_id text)
returns text language plpgsql security definer set search_path = public as $$
declare
    v_row   jsonb;
    v_full  jsonb;
    v_patch jsonb;
    v_cols  text;
begin
    if to_regclass('public.tasks') is null then return 'no_taskmind'; end if;
    execute 'select to_jsonb(t) from public.tasks t where t.id = $1' using p_tm_id into v_row;
    if v_row is null then return 'missing'; end if;

    v_full := jsonb_build_object(
        'title',       p_task.title,
        'notes',       p_task.notes,
        'due_at',      p_task.due_at,
        'reminder_at', p_task.reminder_at,
        'priority',    pm_tm_priority_out(p_task.priority),
        'status',      pm_tm_status_out(p_task.category, p_task.deleted_at is not null),
        'tags',        to_jsonb(pm_tm_tags_out(array(select jsonb_array_elements_text(coalesce(v_row -> 'tags', '[]'))), p_task.category)));
    if v_row ? 'area'        then v_full := v_full || jsonb_build_object('area', p_task.area); end if;
    if v_row ? 'planned_for' then v_full := v_full || jsonb_build_object('planned_for', p_task.planned_for); end if;

    select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_patch
    from jsonb_each(v_full) where value is distinct from coalesce(v_row -> key, 'null'::jsonb);
    if v_patch = '{}'::jsonb then return 'same'; end if;

    select string_agg(format('%I', k), ', ') into v_cols from jsonb_object_keys(v_patch) k;
    perform set_config('pm.sync_dir', 'out', true);
    execute format('update public.tasks set (%s, web_updated_at) = (select %s, now() from jsonb_populate_record(null::public.tasks, $1)) where id = $2',
                   v_cols, v_cols)
       using v_patch, p_tm_id;
    perform set_config('pm.sync_dir', '', true);
    update pm_tm_link set last_pm_edit_at = now(), updated_at = now() where pm_task_id = p_task.id;
    perform pm_tm_log(p_task.owner, 'out', p_task.id, p_tm_id, 'applied', (select string_agg(k, ', ') from jsonb_object_keys(v_patch) k));
    return 'applied';
end $$;

-- -----------------------------------------------------------------------------
-- Inbound applier: a TaskMind row -> the linked task here
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_space_for(p_owner uuid, p_row jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
    v_space  uuid;
    v_matter text := nullif(p_row ->> 'matter_id', '');
    v_area   text := nullif(p_row ->> 'area', '');
    v_label  text;
begin
    if v_matter is not null then
        select space_id into v_space from pm_tm_mapping where owner = p_owner and kind = 'matter' and tm_value = v_matter and not ignored;
        if v_space is not null then return v_space; end if;
        if to_regclass('public.matters') is not null then
            execute 'select name from public.matters where id = $1' using v_matter into v_label;
        end if;
        insert into pm_tm_mapping (owner, kind, tm_value, tm_label) values (p_owner, 'matter', v_matter, v_label)
        on conflict (owner, kind, tm_value) do nothing;
        if found then
            insert into pm_inbox_item (owner, text, source, source_ref)
            values (p_owner, 'New TaskMind matter "' || coalesce(v_label, v_matter) || '": map it to a project in Settings, Sync.', 'taskmind', 'matter:' || v_matter);
        end if;
    end if;
    if v_area is not null then
        select space_id into v_space from pm_tm_mapping where owner = p_owner and kind = 'area' and tm_value = v_area and not ignored;
        if v_space is not null then return v_space; end if;
        insert into pm_tm_mapping (owner, kind, tm_value, tm_label) values (p_owner, 'area', v_area, v_area)
        on conflict (owner, kind, tm_value) do nothing;
    end if;
    return null;
end $$;

create or replace function public.pm_tm_apply_in(p_row jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
    v_owner   uuid := (p_row ->> 'owner')::uuid;
    v_tm_id   text := p_row ->> 'id';
    v_status  text := upper(coalesce(p_row ->> 'status', 'ACTIVE'));
    v_tags    text[] := array(select jsonb_array_elements_text(coalesce(p_row -> 'tags', '[]')));
    v_tm_time timestamptz;
    v_link    pm_tm_link;
    v_task    pm_task;
    v_space   uuid;
    v_patch   jsonb;
    v_cols    text;
    v_origin  text;
begin
    v_tm_time := greatest((p_row ->> 'updated_at')::timestamptz,
                          coalesce((p_row ->> 'web_updated_at')::timestamptz, (p_row ->> 'updated_at')::timestamptz));

    select * into v_link from pm_tm_link where tm_task_id = v_tm_id;

    if v_link.id is null then
        -- 1. one of ours, created by the phone from the queue
        v_origin := nullif(p_row ->> 'web_origin_id', '');
        if v_origin is not null and v_origin ~ '^[0-9a-f-]{36}$' then
            select * into v_link from pm_tm_link where pm_task_id = v_origin::uuid and state = 'pending' and owner = v_owner;
        end if;
        -- 2. until TaskMind writes web_origin_id: the oldest pending link with the same title
        if v_link.id is null and not (p_row ? 'web_origin_id' and v_origin is not null) then
            select * into v_link from pm_tm_link
            where owner = v_owner and state = 'pending' and tm_task_id is null
              and lower(trim(pending_title)) = lower(trim(p_row ->> 'title'))
              and (p_row ->> 'created_at')::timestamptz >= created_at - interval '1 minute'
            order by created_at limit 1;
        end if;
        if v_link.id is not null then
            update pm_tm_link set tm_task_id = v_tm_id, state = 'linked', last_tm_updated_at = v_tm_time, updated_at = now()
            where id = v_link.id;
            perform pm_tm_log(v_owner, 'in', v_link.pm_task_id, v_tm_id, 'linked');
            -- anything changed here while the task sat in the queue goes over now
            select * into v_task from pm_task where id = v_link.pm_task_id;
            if v_task.id is not null then perform pm_tm_push(v_task, v_tm_id); end if;
            return 'linked';
        end if;

        -- 3. a TaskMind task we have not seen: mirror it
        if v_status = 'DELETED' then return 'skipped'; end if;
        if v_status in ('COMPLETED','ARCHIVED')
           and coalesce((p_row ->> 'completed_at')::timestamptz, (p_row ->> 'updated_at')::timestamptz) < now() - interval '30 days' then
            return 'skipped';
        end if;
        v_space := pm_tm_space_for(v_owner, p_row);
        perform set_config('pm.sync_dir', 'in', true);
        perform set_config('pm.actor', 'taskmind', true);
        insert into pm_task (owner, space_id, title, notes, category, priority, due_at, due_has_time, reminder_at,
                             tags, area, planned_for, source_type, source_label, evidence, tm_recurrence, tm_matter_id, created_at)
        values (v_owner, v_space, coalesce(nullif(p_row ->> 'title', ''), '(untitled)'), p_row ->> 'notes',
                pm_tm_category_in(v_status, v_tags, 'todo'), pm_tm_priority_in(p_row ->> 'priority'),
                (p_row ->> 'due_at')::timestamptz, pm_tm_has_time((p_row ->> 'due_at')::timestamptz),
                (p_row ->> 'reminder_at')::timestamptz, pm_tm_strip_waiting(v_tags), p_row ->> 'area',
                (p_row ->> 'planned_for')::date, 'taskmind', p_row ->> 'source_label', p_row ->> 'evidence',
                p_row ->> 'recurrence_rule', p_row ->> 'matter_id', coalesce((p_row ->> 'created_at')::timestamptz, now()))
        returning * into v_task;
        insert into pm_tm_link (owner, pm_task_id, tm_task_id, state, last_tm_updated_at)
        values (v_owner, v_task.id, v_tm_id, 'linked', v_tm_time);
        perform set_config('pm.sync_dir', '', true);
        perform set_config('pm.actor', '', true);
        perform pm_tm_log(v_owner, 'in', v_task.id, v_tm_id, 'created');
        return 'created';
    end if;

    if v_link.state <> 'linked' then return 'not_linked'; end if;
    select * into v_task from pm_task where id = v_link.pm_task_id;
    if v_task.id is null then return 'missing'; end if;

    v_patch := jsonb_build_object(
        'title',         coalesce(nullif(p_row ->> 'title', ''), v_task.title),
        'notes',         p_row -> 'notes',
        'due_at',        p_row -> 'due_at',
        'reminder_at',   p_row -> 'reminder_at',
        'priority',      pm_tm_priority_in(p_row ->> 'priority'),
        'category',      pm_tm_category_in(v_status, v_tags, v_task.category),
        'tags',          to_jsonb(pm_tm_strip_waiting(v_tags)),
        'tm_recurrence', p_row -> 'recurrence_rule',
        'source_label',  p_row -> 'source_label',
        'evidence',      p_row -> 'evidence');
    if p_row ? 'area'        then v_patch := v_patch || jsonb_build_object('area', p_row -> 'area'); end if;
    if p_row ? 'planned_for' then v_patch := v_patch || jsonb_build_object('planned_for', p_row -> 'planned_for'); end if;
    if p_row ? 'matter_id'   then v_patch := v_patch || jsonb_build_object('tm_matter_id', p_row -> 'matter_id'); end if;
    if v_status = 'DELETED' and v_task.deleted_at is null then
        v_patch := v_patch || jsonb_build_object('deleted_at', now());
    elsif v_status <> 'DELETED' and v_task.deleted_at is not null then
        v_patch := v_patch || jsonb_build_object('deleted_at', null);
    end if;
    -- a task still unfiled here follows a mapping confirmed since
    if v_task.space_id is null then
        v_space := pm_tm_space_for(v_owner, p_row);
        if v_space is not null then v_patch := v_patch || jsonb_build_object('space_id', v_space); end if;
    end if;

    select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_patch
    from jsonb_each(v_patch)
    where value is distinct from coalesce(to_jsonb(v_task) -> key, 'null'::jsonb)
      -- timestamps and dates compare by value, not by text
      and not (key in ('due_at','reminder_at') and value <> 'null'::jsonb and to_jsonb(v_task) -> key <> 'null'::jsonb
               and (value #>> '{}')::timestamptz = (to_jsonb(v_task) ->> key)::timestamptz)
      and not (key = 'planned_for' and value <> 'null'::jsonb and to_jsonb(v_task) -> key <> 'null'::jsonb
               and (value #>> '{}')::date = (to_jsonb(v_task) ->> key)::date);

    if v_patch = '{}'::jsonb then
        update pm_tm_link set last_tm_updated_at = greatest(coalesce(last_tm_updated_at, v_tm_time), v_tm_time) where id = v_link.id;
        return 'same';
    end if;

    -- later edit wins: an edit made here after this TaskMind change stands,
    -- and what TaskMind said is kept in the sync log and the item's history
    if v_link.last_pm_edit_at is not null and v_tm_time <= v_link.last_pm_edit_at then
        perform pm_tm_log(v_owner, 'in', v_task.id, v_tm_id, 'conflict',
                          'An edit made here was later, so it was kept', v_patch);
        insert into pm_history (owner, entity_type, entity_id, actor, action, changes)
        values (v_owner, 'task', v_task.id, 'taskmind', 'conflict_lost', v_patch);
        return 'conflict';
    end if;

    select string_agg(format('%I', k), ', ') into v_cols from jsonb_object_keys(v_patch) k;
    perform set_config('pm.sync_dir', 'in', true);
    perform set_config('pm.actor', 'taskmind', true);
    execute format('update public.pm_task set (%s) = (select %s from jsonb_populate_record(null::public.pm_task, $1)) where id = $2',
                   v_cols, v_cols)
       using v_patch, v_task.id;
    perform set_config('pm.sync_dir', '', true);
    perform set_config('pm.actor', '', true);
    update pm_tm_link set last_tm_updated_at = v_tm_time, updated_at = now() where id = v_link.id;
    perform pm_tm_log(v_owner, 'in', v_task.id, v_tm_id, 'applied', (select string_agg(k, ', ') from jsonb_object_keys(v_patch) k));
    return 'applied';
end $$;

-- New here: queue it for the phone through TaskMind's web_new_tasks, under
-- this app's id, and remember a pending link.
create or replace function public.pm_tm_queue(p_task public.pm_task)
returns text language plpgsql security definer set search_path = public as $$
begin
    if to_regclass('public.web_new_tasks') is null then return 'no_taskmind'; end if;
    if p_task.deleted_at is not null or p_task.category in ('done','dropped') or p_task.source_type = 'taskmind'
       or exists (select 1 from pm_tm_link where pm_task_id = p_task.id) then
        return 'skipped';
    end if;
    execute 'insert into public.web_new_tasks (id, owner, title, notes, due_at, priority)
             values ($1, $2, $3, $4, $5, $6)
             on conflict (id) do update set title = excluded.title, notes = excluded.notes,
                                            due_at = excluded.due_at, priority = excluded.priority'
        using p_task.id::text, p_task.owner, p_task.title, p_task.notes, p_task.due_at, pm_tm_priority_out(p_task.priority);
    insert into pm_tm_link (owner, pm_task_id, state, pending_title, last_pm_edit_at)
    values (p_task.owner, p_task.id, 'pending', p_task.title, now())
    on conflict (pm_task_id) do nothing;
    perform pm_tm_log(p_task.owner, 'out', p_task.id, null, 'queued');
    return 'queued';
end $$;

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_inbound()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if coalesce(current_setting('pm.sync_dir', true), '') = 'out' then return null; end if;
    begin
        -- only for someone who uses this app, and not while paused
        if not exists (select 1 from pm_profile where owner = new.owner and not tm_sync_paused) then return null; end if;
        perform pm_tm_apply_in(to_jsonb(new));
    exception when others then
        perform set_config('pm.sync_dir', '', true);
        perform set_config('pm.actor', '', true);
        perform pm_tm_log(new.owner, 'in', null, new.id, 'error', sqlerrm);
    end;
    return null;
end $$;

-- A TaskMind row removed (a tombstone or "Erase everything"): keep the task
-- here, mark the link Unlinked (FR-SYN-10).
create or replace function public.pm_tm_removed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    begin
        update pm_tm_link set state = 'unlinked', updated_at = now() where tm_task_id = old.id and state <> 'unlinked';
        if found then perform pm_tm_log(old.owner, 'in', null, old.id, 'unlinked', 'Removed from TaskMind'); end if;
    exception when others then
        null;
    end;
    return null;
end $$;

create or replace function public.pm_tm_mapped_changed(o public.pm_task, n public.pm_task) returns boolean
language sql immutable as $$
    select o.title is distinct from n.title or o.notes is distinct from n.notes
        or o.due_at is distinct from n.due_at or o.reminder_at is distinct from n.reminder_at
        or o.priority is distinct from n.priority or o.category is distinct from n.category
        or (o.deleted_at is null) <> (n.deleted_at is null)
        or o.area is distinct from n.area or o.planned_for is distinct from n.planned_for
        or o.space_id is distinct from n.space_id
$$;

create or replace function public.pm_tm_outbound()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_link       pm_tm_link;
    v_space_sync boolean := true;
begin
    if coalesce(current_setting('pm.sync_dir', true), '') = 'in' then return null; end if;
    if to_regclass('public.tasks') is null or to_regclass('public.web_new_tasks') is null then return null; end if;
    begin
        if exists (select 1 from pm_profile where owner = new.owner and tm_sync_paused) then return null; end if;
        if tg_op = 'UPDATE' and not pm_tm_mapped_changed(old, new) then return null; end if;
        if new.space_id is not null then
            select tm_sync into v_space_sync from pm_space where id = new.space_id;
        end if;
        select * into v_link from pm_tm_link where pm_task_id = new.id;

        if v_link.id is null then
            if coalesce(v_space_sync, true) then perform pm_tm_queue(new); end if;
            return null;
        end if;

        if v_link.state = 'pending' then
            if new.deleted_at is not null or not coalesce(v_space_sync, true) then
                -- withdrawn before the phone took it
                execute 'delete from public.web_new_tasks where id = $1' using new.id::text;
                delete from pm_tm_link where id = v_link.id;
                perform pm_tm_log(new.owner, 'out', new.id, null, 'withdrawn');
            else
                execute 'update public.web_new_tasks set title = $2, notes = $3, due_at = $4, priority = $5 where id = $1'
                    using new.id::text, new.title, new.notes, new.due_at, pm_tm_priority_out(new.priority);
                update pm_tm_link set pending_title = new.title, last_pm_edit_at = now(), updated_at = now() where id = v_link.id;
            end if;
            return null;
        end if;

        if v_link.state <> 'linked' or not coalesce(v_space_sync, true) then return null; end if;
        if pm_tm_push(new, v_link.tm_task_id) = 'missing' then
            update pm_tm_link set state = 'unlinked', updated_at = now() where id = v_link.id;
            perform pm_tm_log(new.owner, 'out', new.id, v_link.tm_task_id, 'unlinked', 'TaskMind row not found');
        end if;
    exception when others then
        perform set_config('pm.sync_dir', '', true);
        perform pm_tm_log(new.owner, 'out', new.id, v_link.tm_task_id, 'error', sqlerrm);
    end;
    return null;
end $$;

drop trigger if exists pm_tm_outbound on public.pm_task;
create trigger pm_tm_outbound after insert or update on public.pm_task
    for each row execute function public.pm_tm_outbound();

do $$
begin
    if to_regclass('public.tasks') is not null then
        execute 'drop trigger if exists pm_tm_inbound on public.tasks';
        execute 'create trigger pm_tm_inbound after insert or update on public.tasks for each row execute function public.pm_tm_inbound()';
        execute 'drop trigger if exists pm_tm_removed on public.tasks';
        execute 'create trigger pm_tm_removed after delete on public.tasks for each row execute function public.pm_tm_removed()';
    end if;
end $$;

-- -----------------------------------------------------------------------------
-- Functions the app calls (FR-SYN-7, FR-SYN-8)
-- -----------------------------------------------------------------------------

-- Mirror every TaskMind task once (first run, or after confirming mappings).
create or replace function public.pm_tm_backfill()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_uid uuid := auth.uid();
    r jsonb;
    v_out text;
    v_counts jsonb := '{}'::jsonb;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if to_regclass('public.tasks') is null then return jsonb_build_object('taskmind', false); end if;
    for r in execute 'select to_jsonb(t) from public.tasks t where t.owner = $1 order by t.created_at' using v_uid loop
        begin
            v_out := pm_tm_apply_in(r);
        exception when others then
            v_out := 'error';
            perform pm_tm_log(v_uid, 'in', null, r ->> 'id', 'error', sqlerrm);
        end;
        v_counts := v_counts || jsonb_build_object(v_out, coalesce((v_counts ->> v_out)::int, 0) + 1);
    end loop;
    insert into pm_job_run (owner, job, ended_at, rows) values (v_uid, 'tm_backfill', now(), (select coalesce(sum(value::int), 0) from jsonb_each_text(v_counts)));
    return jsonb_build_object('taskmind', true, 'counts', v_counts);
end $$;

-- Confirm a mapping: file every unfiled task from that matter or area.
create or replace function public.pm_tm_set_mapping(p_kind text, p_value text, p_space uuid, p_ignored boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); n int;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if p_space is not null and not exists (select 1 from pm_space where id = p_space and owner = v_uid) then
        raise exception 'space not found' using errcode = '42501';
    end if;
    insert into pm_tm_mapping (owner, kind, tm_value, space_id, ignored)
    values (v_uid, p_kind, p_value, p_space, p_ignored)
    on conflict (owner, kind, tm_value) do update set space_id = excluded.space_id, ignored = excluded.ignored, updated_at = now();
    if p_space is null or p_ignored then return 0; end if;
    perform set_config('pm.actor', 'rule', true);
    perform set_config('pm.sync_dir', 'in', true);  -- filing is a PM-only change
    if p_kind = 'matter' then
        update pm_task set space_id = p_space where owner = v_uid and space_id is null and tm_matter_id = p_value and deleted_at is null;
    else
        update pm_task set space_id = p_space where owner = v_uid and space_id is null and area = p_value
            and (tm_matter_id is null or not exists (select 1 from pm_tm_mapping m where m.owner = v_uid and m.kind = 'matter'
                                                     and m.tm_value = pm_task.tm_matter_id and m.space_id is not null))
            and deleted_at is null;
    end if;
    get diagnostics n = row_count;
    perform set_config('pm.sync_dir', '', true);
    perform set_config('pm.actor', '', true);
    return n;
end $$;

-- Send this task's values to TaskMind again (this side wins).
create or replace function public.pm_tm_resync(p_task uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_task pm_task; v_link pm_tm_link;
begin
    select * into v_task from pm_task where id = p_task and owner = auth.uid();
    if v_task.id is null then raise exception 'task not found' using errcode = 'P0002'; end if;
    select * into v_link from pm_tm_link where pm_task_id = p_task;
    if v_link.id is null or v_link.tm_task_id is null then return 'not_linked'; end if;
    update pm_tm_link set state = 'linked', updated_at = now() where id = v_link.id;
    return pm_tm_push(v_task, v_link.tm_task_id);
end $$;

-- Stop mirroring one task; neither copy is deleted.
create or replace function public.pm_tm_unlink(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
    update pm_tm_link set state = 'unlinked', updated_at = now() where pm_task_id = p_task and owner = auth.uid();
    if to_regclass('public.web_new_tasks') is not null then
        execute 'delete from public.web_new_tasks where id = $1 and owner = $2' using p_task::text, auth.uid();
    end if;
end $$;

-- Pause and resume both directions. Resuming catches up on what changed on
-- either side meanwhile, later edit winning.
create or replace function public.pm_tm_set_paused(p_paused boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_uid    uuid := auth.uid();
    v_since  timestamptz;
    v_link   pm_tm_link;
    v_task   pm_task;
    v_row    jsonb;
    v_tm_time timestamptz;
    n_in int := 0; n_out int := 0;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    select tm_paused_at into v_since from pm_profile where owner = v_uid;
    update pm_profile set tm_sync_paused = p_paused, tm_paused_at = case when p_paused then now() else null end where owner = v_uid;
    if p_paused or v_since is null or to_regclass('public.tasks') is null then
        return jsonb_build_object('paused', p_paused);
    end if;
    for v_link in select * from pm_tm_link where owner = v_uid and state = 'linked' loop
        select * into v_task from pm_task where id = v_link.pm_task_id;
        execute 'select to_jsonb(t) from public.tasks t where t.id = $1' using v_link.tm_task_id into v_row;
        continue when v_task.id is null or v_row is null;
        v_tm_time := greatest((v_row ->> 'updated_at')::timestamptz, coalesce((v_row ->> 'web_updated_at')::timestamptz, (v_row ->> 'updated_at')::timestamptz));
        if v_task.updated_at > v_since and v_task.updated_at >= v_tm_time then
            if pm_tm_push(v_task, v_link.tm_task_id) = 'applied' then n_out := n_out + 1; end if;
        elsif v_tm_time > v_since then
            update pm_tm_link set last_pm_edit_at = least(last_pm_edit_at, v_since) where id = v_link.id;
            if pm_tm_apply_in(v_row) = 'applied' then n_in := n_in + 1; end if;
        end if;
    end loop;
    -- tasks created on either side while paused
    for v_task in select t.* from pm_task t
                  left join pm_space s on s.id = t.space_id
                  where t.owner = v_uid and t.created_at > v_since and coalesce(s.tm_sync, true)
                    and not exists (select 1 from pm_tm_link l where l.pm_task_id = t.id) loop
        if pm_tm_queue(v_task) = 'queued' then n_out := n_out + 1; end if;
    end loop;
    for v_row in execute 'select to_jsonb(t) from public.tasks t where t.owner = $1
                          and greatest(t.updated_at, coalesce(t.web_updated_at, t.updated_at)) > $2' using v_uid, v_since loop
        continue when exists (select 1 from pm_tm_link where tm_task_id = v_row ->> 'id');
        if pm_tm_apply_in(v_row) in ('created','linked') then n_in := n_in + 1; end if;
    end loop;
    return jsonb_build_object('paused', false, 'received', n_in, 'sent', n_out);
end $$;

grant execute on function public.pm_tm_backfill() to authenticated;
grant execute on function public.pm_tm_set_mapping(text, text, uuid, boolean) to authenticated;
grant execute on function public.pm_tm_resync(uuid) to authenticated;
grant execute on function public.pm_tm_unlink(uuid) to authenticated;
grant execute on function public.pm_tm_set_paused(boolean) to authenticated;
revoke execute on function public.pm_tm_apply_in(jsonb) from public, anon, authenticated;
revoke execute on function public.pm_tm_push(public.pm_task, text) from public, anon, authenticated;
revoke execute on function public.pm_tm_queue(public.pm_task) from public, anon, authenticated;
