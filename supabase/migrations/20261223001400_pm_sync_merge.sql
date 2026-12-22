-- Sync that loses nothing.
--
-- 1. Edits made in both apps before they have heard from each other are merged
--    field by field; before this the later edit replaced the whole task.
-- 2. Tags travel both ways, and a tag added here survives the phone's next edit.
-- 3. A due time added on the phone counts as a time here.
-- 4. A task dropped on the phone goes to Trash here (the phone says so before it
--    removes its row, from TaskMind 1.48); put back there, it comes back here.
--    Finished tasks the phone clears away stay in the record.
-- 5. A repeating task made here goes on repeating while it is on the phone: the
--    next one is made here and sent over. Tasks that repeat on the phone are
--    still repeated by the phone.
-- 6. The sync's helper functions can no longer be called from outside.
--
-- 7. The background assistant remembers what it has read, and every screen hears
--    of changes to the tables it shows.
--
-- Safe to run more than once, with or without TaskMind's tables.

-- 1 ---------------------------------------------------------------------------
-- The same as TaskMind's schema_v9.sql.
do $do$
begin
    if to_regclass('public.tasks') is null then return; end if;
    execute $ddl$
alter table public.tasks add column if not exists web_changes  jsonb not null default '{}'::jsonb;
alter table public.tasks add column if not exists web_seen_at timestamptz;

create or replace function public.tm_web_merge() returns trigger
language plpgsql set search_path = public as $fn$
declare
    v_fields constant text[] := array['title','notes','due_at','reminder_at','priority','status','tags',
                                      'recurrence_rule','area','planned_for','inbox','matter_id'];
    o  jsonb := to_jsonb(old);
    n  jsonb := to_jsonb(new);
    c  jsonb := coalesce(old.web_changes, '{}'::jsonb);
    keep jsonb := '{}'::jsonb;
    k  text;
begin
    if new.web_updated_at is not null and new.web_updated_at is distinct from old.web_updated_at then
        -- an edit from a browser: note each field it changed, and what the phone last sent for it
        foreach k in array v_fields loop
            if n ? k and (n -> k) is distinct from (o -> k) then
                c := c || jsonb_build_object(k, jsonb_build_object(
                    'at', new.web_updated_at, 'was', coalesce(c -> k -> 'was', o -> k)));
            end if;
        end loop;
    elsif new.web_seen_at is null then
        c := '{}'::jsonb;                       -- a phone from before this: it sends whole rows, as it always did
    else
        -- the phone's push: a browser edit it has not read yet is kept, everything else is the phone's
        for k in select jsonb_object_keys(c) loop
            if (c -> k ->> 'at')::timestamptz > new.web_seen_at then
                keep := keep || jsonb_build_object(k, o -> k);
            else
                c := c - k;
            end if;
        end loop;
        if keep <> '{}'::jsonb then new := jsonb_populate_record(new, keep); end if;
    end if;
    new.web_changes := c;
    return new;
end $fn$;

drop trigger if exists tm_web_merge on public.tasks;
create trigger tm_web_merge before update on public.tasks
    for each row execute function public.tm_web_merge();
    $ddl$;
end $do$;

-- 2 ---------------------------------------------------------------------------
-- The tags here, with what changed between two versions of the other side's tags applied.
create or replace function public.pm_tm_tags_diff(p_mine text[], p_before text[], p_after text[]) returns text[]
language sql immutable as $$
    with kept as (
        select t, ord from unnest(coalesce(p_mine, '{}')) with ordinality u(t, ord)
        where not (lower(t) in (select lower(b) from unnest(coalesce(p_before, '{}')) b)
                   and lower(t) not in (select lower(a) from unnest(coalesce(p_after, '{}')) a))
    ), added as (
        select t, 100000 + ord as ord from unnest(coalesce(p_after, '{}')) with ordinality u(t, ord)
        where lower(t) not in (select lower(b) from unnest(coalesce(p_before, '{}')) b)
          and lower(t) not in (select lower(k.t) from kept k)
    )
    select coalesce(array_agg(t order by ord), '{}') from (select * from kept union all select * from added) x
$$;

-- The phone's row gets the tags here, in the order it already has them, and its
-- waiting-on tag set by the list the task is in.
create or replace function public.pm_tm_tags_send(p_tm_tags text[], p_tags text[], p_category text) returns text[]
language sql immutable as $$
    select public.pm_tm_tags_out(
        (select coalesce(array_agg(t order by ord), '{}') from (
            select t, ord from unnest(coalesce(p_tm_tags, '{}')) with ordinality u(t, ord)
            where lower(t) = 'waiting-on' or lower(t) in (select lower(x) from unnest(coalesce(p_tags, '{}')) x)
            union all
            select t, 100000 + ord from unnest(coalesce(p_tags, '{}')) with ordinality u(t, ord)
            where lower(t) not in (select lower(x) from unnest(coalesce(p_tm_tags, '{}')) x)
        ) y), p_category)
$$;

create or replace function public.pm_tm_mapped_changed(o public.pm_task, n public.pm_task) returns boolean
language sql immutable as $$
    select o.title is distinct from n.title or o.notes is distinct from n.notes
        or o.due_at is distinct from n.due_at or o.reminder_at is distinct from n.reminder_at
        or o.priority is distinct from n.priority or o.category is distinct from n.category
        or (o.deleted_at is null) <> (n.deleted_at is null)
        or o.area is distinct from n.area or o.planned_for is distinct from n.planned_for
        or o.space_id is distinct from n.space_id
        or o.tm_inbox is distinct from n.tm_inbox
        or o.tags is distinct from n.tags
$$;

-- 5 ---------------------------------------------------------------------------
-- Whether the phone makes the next one of this task when it is finished.
create or replace function public.pm_tm_phone_repeats(p_task uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_tm text; v_yes boolean := false;
begin
    if to_regclass('public.tasks') is null then return false; end if;
    select tm_task_id into v_tm from pm_tm_link where pm_task_id = p_task and state = 'linked';
    if v_tm is null then return false; end if;
    execute 'select recurrence_rule is not null and recurrence_rule ~ $e$[^ ]$e$ from public.tasks where id = $1' into v_yes using v_tm;
    return coalesce(v_yes, false);
end $$;

create or replace function public.pm_task_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_status_space uuid;
    v_status_cat   text;
    v_depth        int := 0;
    v_parent       uuid;
begin
    -- status belongs to the task's space; category follows the status
    if new.space_id is null then
        new.status_id := null;
    else
        if tg_op = 'UPDATE' and new.status_id is not distinct from old.status_id
           and new.category is distinct from old.category then
            -- category changed directly (e.g. from TaskMind): pick a matching status
            new.status_id := pm_status_for(new.space_id, new.category);
        end if;
        if new.status_id is not null then
            select space_id, category into v_status_space, v_status_cat
            from pm_workflow_status where id = new.status_id;
            if v_status_space is distinct from new.space_id then
                new.status_id := pm_status_for(new.space_id, new.category);
                select category into v_status_cat from pm_workflow_status where id = new.status_id;
            end if;
        else
            new.status_id := pm_status_for(new.space_id, new.category);
            select category into v_status_cat from pm_workflow_status where id = new.status_id;
        end if;
        if v_status_cat is not null then new.category := v_status_cat; end if;
    end if;

    -- methodology timestamps (cycle and lead time)
    if new.category = 'doing' and new.started_at is null then new.started_at := now(); end if;
    if new.category = 'done' and (tg_op = 'INSERT' or old.category <> 'done') then
        new.done_at := coalesce(new.done_at, now());
    elsif new.category <> 'done' then
        new.done_at := null;
    end if;

    -- sub-tasks to three levels below a top item
    v_parent := new.parent_task_id;
    while v_parent is not null loop
        if v_parent = new.id then raise exception 'a task cannot be its own ancestor' using errcode = '22023'; end if;
        v_depth := v_depth + 1;
        if v_depth > 3 then raise exception 'sub-tasks go at most three levels deep' using errcode = '22023'; end if;
        select parent_task_id into v_parent from pm_task where id = v_parent;
    end loop;

    if tg_op = 'UPDATE' then
        if new.due_at is distinct from old.due_at and old.due_at is not null then
            new.reschedule_count := old.reschedule_count + 1;
        end if;
        if coalesce(current_setting('pm.actor', true), '') not in ('taskmind', 'rule') then
            new.last_touched_at := now();
        end if;
        -- recurrence: completing spawns the next occurrence once
        if new.category = 'done' and old.category <> 'done' and new.recurrence_spawned_id is null
           and pm_next_due(new.recurrence_rule, new.due_at, now()) is not null
           and not pm_tm_phone_repeats(new.id) then
            new.recurrence_spawned_id := gen_random_uuid();
        end if;
        -- reopening before the spawned copy was touched removes the copy
        if old.category = 'done' and new.category <> 'done' and old.recurrence_spawned_id is not null then
            update pm_task set deleted_at = now()
            where id = old.recurrence_spawned_id and row_version = 1 and deleted_at is null;
            if found then new.recurrence_spawned_id := null; end if;
        end if;
    end if;
    return new;
end $$;

-- 1 to 5: the sync itself -------------------------------------------------------
drop function if exists public.pm_tm_apply_in(jsonb);

create or replace function public.pm_tm_apply_in(p_row jsonb, p_old jsonb default null)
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
    v_src     jsonb;
    v_new_tags text[];
    v_next    uuid;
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
              -- a task finished or deleted here is not waiting for a copy
              and exists (select 1 from pm_task t where t.id = pm_task_id and t.deleted_at is null and t.category not in ('done','dropped'))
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
                             tags, area, planned_for, source_type, source_label, evidence, tm_recurrence, tm_matter_id, created_at, tm_inbox)
        values (v_owner, v_space, coalesce(nullif(p_row ->> 'title', ''), '(untitled)'), p_row ->> 'notes',
                pm_tm_category_in(v_status, v_tags, 'todo'), pm_tm_priority_in(p_row ->> 'priority'),
                (p_row ->> 'due_at')::timestamptz, pm_tm_has_time((p_row ->> 'due_at')::timestamptz),
                (p_row ->> 'reminder_at')::timestamptz, pm_tm_strip_waiting(v_tags), p_row ->> 'area',
                (p_row ->> 'planned_for')::date, 'taskmind', p_row ->> 'source_label', p_row ->> 'evidence',
                p_row ->> 'recurrence_rule', p_row ->> 'matter_id', coalesce((p_row ->> 'created_at')::timestamptz, now()),
                coalesce((p_row ->> 'inbox')::boolean, false) and v_status = 'ACTIVE')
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

    -- tags: what the phone added or removed, applied to the tags here; without its
    -- previous row to compare with, both sets are kept
    if p_old is not null then
        v_new_tags := pm_tm_tags_diff(v_task.tags,
            pm_tm_strip_waiting(array(select jsonb_array_elements_text(coalesce(p_old -> 'tags', '[]')))), pm_tm_strip_waiting(v_tags));
    else
        v_new_tags := pm_tm_tags_diff(v_task.tags, '{}', pm_tm_strip_waiting(v_tags));
    end if;

    v_patch := jsonb_build_object(
        'title',         coalesce(nullif(p_row ->> 'title', ''), v_task.title),
        'notes',         p_row -> 'notes',
        'due_at',        p_row -> 'due_at',
        'reminder_at',   p_row -> 'reminder_at',
        'priority',      pm_tm_priority_in(p_row ->> 'priority'),
        'category',      pm_tm_category_in(v_status, v_tags, v_task.category),
        'tags',          to_jsonb(v_new_tags),
        'due_has_time',  pm_tm_has_time((p_row ->> 'due_at')::timestamptz),
        'tm_recurrence', p_row -> 'recurrence_rule',
        'source_label',  p_row -> 'source_label',
        'evidence',      p_row -> 'evidence');
    if p_row ? 'area'        then v_patch := v_patch || jsonb_build_object('area', p_row -> 'area'); end if;
    if p_row ? 'planned_for' then v_patch := v_patch || jsonb_build_object('planned_for', p_row -> 'planned_for'); end if;
    if p_row ? 'matter_id'   then v_patch := v_patch || jsonb_build_object('tm_matter_id', p_row -> 'matter_id'); end if;
    -- the phone's "captured, not decided yet" mark. When it clears with no day chosen, the
    -- decision on the phone was "Later", which is a list here too.
    if p_row ? 'inbox' then
        v_patch := v_patch || jsonb_build_object('tm_inbox', coalesce((p_row ->> 'inbox')::boolean, false) and v_status = 'ACTIVE');
        if v_task.tm_inbox and not coalesce((p_row ->> 'inbox')::boolean, false)
           and v_status = 'ACTIVE' and nullif(p_row ->> 'planned_for', '') is null and v_task.later_at is null then
            v_patch := v_patch || jsonb_build_object('later_at', now());
        end if;
    end if;
    -- finished work stays in the record when the phone clears it away
    if v_status = 'DELETED' and v_task.deleted_at is null and v_task.category not in ('done','dropped') then
        v_patch := v_patch || jsonb_build_object('deleted_at', now());
    elsif v_status <> 'DELETED' and v_task.deleted_at is not null then
        v_patch := v_patch || jsonb_build_object('deleted_at', null);
    end if;
    -- only what the phone changed: a field it sent unchanged says nothing about an edit made here
    if p_old is not null then
        v_src := '{"title":["title"],"notes":["notes"],"due_at":["due_at"],"due_has_time":["due_at"],"reminder_at":["reminder_at"],
                   "priority":["priority"],"category":["status","tags"],"tags":["tags"],"tm_recurrence":["recurrence_rule"],
                   "source_label":["source_label"],"evidence":["evidence"],"area":["area"],"planned_for":["planned_for"],
                   "tm_matter_id":["matter_id"],"tm_inbox":["inbox","status"],"later_at":["inbox"],"deleted_at":["status"]}'::jsonb;
        select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into v_patch
        from jsonb_each(v_patch) e
        where exists (select 1 from jsonb_array_elements_text(v_src -> e.key) s where (p_row -> s) is distinct from (p_old -> s));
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
    -- (a phone that merges field by field has already settled this: see tm_web_merge)
    if (p_old is null or p_row ->> 'web_seen_at' is null)
       and v_link.last_pm_edit_at is not null and v_tm_time <= v_link.last_pm_edit_at then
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
    -- finished on the phone and repeating here: the next one, made just now, goes to the phone
    select recurrence_spawned_id into v_next from pm_task where id = v_task.id;
    if v_next is not null and v_next is distinct from v_task.recurrence_spawned_id then
        select * into v_task from pm_task where id = v_next;
        if v_task.id is not null and coalesce((select tm_sync from pm_space where id = v_task.space_id), true) then
            perform pm_tm_queue(v_task);
        end if;
        v_task.id := v_link.pm_task_id;
    end if;
    perform pm_tm_log(v_owner, 'in', v_task.id, v_tm_id, 'applied', (select string_agg(k, ', ') from jsonb_object_keys(v_patch) k));
    return 'applied';
end $$;

create or replace function public.pm_tm_push(p_task public.pm_task, p_tm_id text)
returns text language plpgsql security definer set search_path = public as $$
declare
    v_row    jsonb;
    v_full   jsonb;
    v_patch  jsonb;
    v_cols   text;
    v_matter text;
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
        'tags',        to_jsonb(pm_tm_tags_send(array(select jsonb_array_elements_text(coalesce(v_row -> 'tags', '[]'))), p_task.tags, p_task.category)));
    if v_row ? 'area'        then v_full := v_full || jsonb_build_object('area', p_task.area); end if;
    if v_row ? 'planned_for' then v_full := v_full || jsonb_build_object('planned_for', p_task.planned_for); end if;
    -- confirming a new task here clears "not decided yet" on the phone. Never set it from here.
    if v_row ? 'inbox' and not p_task.tm_inbox and coalesce((v_row ->> 'inbox')::boolean, false) then
        v_full := v_full || jsonb_build_object('inbox', false);
    end if;
    if v_row ? 'matter_id' and p_task.space_id is not null then
        select m.tm_value into v_matter from pm_tm_mapping m
        where m.owner = p_task.owner and m.kind = 'matter' and m.space_id = p_task.space_id and not m.ignored
        order by m.updated_at desc limit 1;
        if v_matter is not null then v_full := v_full || jsonb_build_object('matter_id', v_matter); end if;
    end if;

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

create or replace function public.pm_tm_inbound()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if coalesce(current_setting('pm.sync_dir', true), '') = 'out' then return null; end if;
    begin
        -- only for someone who uses this app, and not while paused
        if not exists (select 1 from pm_profile where owner = new.owner and not tm_sync_paused) then return null; end if;
        if tg_op = 'INSERT' and upper(new.status) <> 'DELETED' then
            -- put back on the phone after being dropped there: the two are one task again
            update pm_tm_link set state = 'linked', last_pm_edit_at = null, updated_at = now()
            where tm_task_id = new.id and owner = new.owner and state = 'unlinked';
        end if;
        perform pm_tm_apply_in(to_jsonb(new), case when tg_op = 'UPDATE' then to_jsonb(old) end);
    exception when others then
        perform set_config('pm.sync_dir', '', true);
        perform set_config('pm.actor', '', true);
        perform pm_tm_log(new.owner, 'in', null, new.id, 'error', sqlerrm);
    end;
    return null;
end $$;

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
            if not coalesce(v_space_sync, true) then
                -- withdrawn before the phone took it
                execute 'delete from public.web_new_tasks where id = $1' using new.id::text;
                delete from pm_tm_link where id = v_link.id;
                perform pm_tm_log(new.owner, 'out', new.id, null, 'withdrawn');
            elsif new.deleted_at is not null or new.category in ('done','dropped') then
                -- over before the phone took it: nothing to send. The link stays, so a copy the phone
                -- had already begun is still recognised, and is then closed there too.
                execute 'delete from public.web_new_tasks where id = $1' using new.id::text;
            elsif new.source_type = 'taskmind' then
                null;                          -- the phone is making this one from its own maybe
            else
                execute 'insert into public.web_new_tasks (id, owner, title, notes, due_at, priority)
                         values ($1, $2, $3, $4, $5, $6)
                         on conflict (id) do update set title = excluded.title, notes = excluded.notes,
                                                        due_at = excluded.due_at, priority = excluded.priority'
                    using new.id::text, new.owner, new.title, new.notes, new.due_at, pm_tm_priority_out(new.priority);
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

-- 6 ---------------------------------------------------------------------------
-- Supabase lets every function in the public schema be called by anyone unless
-- told otherwise. Nothing here is for callers who are not signed in, and
-- the sync's own helpers are for the triggers only.
do $$
declare f record;
begin
    for f in select p.oid::regprocedure as sig, has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
                    has_function_privilege('service_role', p.oid, 'execute') as service
             from pg_proc p join pg_namespace s on s.oid = p.pronamespace
             where s.nspname = 'public' and (p.proname like 'pm\_%' or p.proname = 'tm_web_merge') and p.prokind = 'f' loop
        if f.signed_in then execute format('grant execute on function %s to authenticated', f.sig); end if;
        if f.service then execute format('grant execute on function %s to service_role', f.sig); end if;
        execute format('revoke execute on function %s from public, anon', f.sig);
    end loop;
end $$;
revoke execute on function public.pm_tm_log(uuid, text, uuid, text, text, text, jsonb) from authenticated;
revoke execute on function public.pm_tm_space_for(uuid, jsonb) from authenticated;
revoke execute on function public.pm_tm_apply_in(jsonb, jsonb) from authenticated;
revoke execute on function public.pm_tm_push(public.pm_task, text) from authenticated;
revoke execute on function public.pm_tm_queue(public.pm_task) from authenticated;
revoke execute on function public.pm_tm_phone_repeats(uuid) from authenticated;

-- 7 ---------------------------------------------------------------------------
alter table public.pm_profile add column if not exists ai_background_state jsonb not null default '{}'::jsonb;

do $$
declare t text;
begin
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
    foreach t in array array['pm_link','pm_project_person','pm_phase','pm_saved_view','pm_report_template','pm_tm_link',
                             'pm_review','pm_calendar_source','pm_profile'] loop
        if to_regclass('public.' || t) is not null
           and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
            execute format('alter publication supabase_realtime add table public.%I', t);
        end if;
    end loop;
end $$;
