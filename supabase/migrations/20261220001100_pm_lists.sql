-- Lists you can tell apart: To confirm, Active, Waiting, Later, Done.
--
-- TaskMind keeps tasks it just captured "not decided yet" (tasks.inbox) until you
-- choose Today, Later or Drop on the phone. PM never carried that mark, so such a
-- task looked settled here while the phone still listed it for review, and deciding
-- it in PM left it waiting on the phone. This adds the mark, and a "Later" list.
--
--  * pm_task.tm_inbox  mirrors the phone's mark. Deciding here clears it on the phone.
--  * pm_task.later_at  "not now": out of Today and Active until planned, or due.
--  * A before-update trigger clears tm_inbox when you do anything that decides the
--    task (plan it, date it, prioritise it, file it, finish it, drop it, set it aside).
--  * Choosing Later on the phone arrives here as Later.

alter table public.pm_task add column if not exists tm_inbox boolean not null default false;
alter table public.pm_task add column if not exists later_at timestamptz;
create index if not exists pm_task_tm_inbox_idx on public.pm_task (owner) where tm_inbox;
create index if not exists pm_task_later_idx on public.pm_task (owner) where later_at is not null;

create or replace function public.pm_task_lists_before() returns trigger
language plpgsql set search_path = public as $$
begin
    -- planning a task takes it off Later
    if new.later_at is not null and old.later_at is not distinct from new.later_at
       and ((new.focus_on is not null and new.focus_on is distinct from old.focus_on)
         or (new.planned_for is not null and new.planned_for is distinct from old.planned_for)) then
        new.later_at := null;
    end if;
    -- anything the phone sent is already its own decision
    if coalesce(current_setting('pm.sync_dir', true), '') = 'in' then return new; end if;
    if old.tm_inbox and new.tm_inbox and (
           new.category is distinct from old.category
        or new.due_at is distinct from old.due_at
        or new.priority is distinct from old.priority
        or new.space_id is distinct from old.space_id
        or new.planned_for is distinct from old.planned_for
        or new.focus_on is distinct from old.focus_on
        or new.later_at is distinct from old.later_at
        or (new.deleted_at is not null and old.deleted_at is null)) then
        new.tm_inbox := false;
    end if;
    return new;
end $$;

drop trigger if exists pm_task_lists on public.pm_task;
create trigger pm_task_lists before update on public.pm_task
    for each row execute function public.pm_task_lists_before();

create or replace function public.pm_tm_mapped_changed(o public.pm_task, n public.pm_task) returns boolean
language sql immutable as $$
    select o.title is distinct from n.title or o.notes is distinct from n.notes
        or o.due_at is distinct from n.due_at or o.reminder_at is distinct from n.reminder_at
        or o.priority is distinct from n.priority or o.category is distinct from n.category
        or (o.deleted_at is null) <> (n.deleted_at is null)
        or o.area is distinct from n.area or o.planned_for is distinct from n.planned_for
        or o.space_id is distinct from n.space_id
        or o.tm_inbox is distinct from n.tm_inbox
$$;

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
    -- the phone's "captured, not decided yet" mark. When it clears with no day chosen, the
    -- decision on the phone was "Later", which is a list here too.
    if p_row ? 'inbox' then
        v_patch := v_patch || jsonb_build_object('tm_inbox', coalesce((p_row ->> 'inbox')::boolean, false) and v_status = 'ACTIVE');
        if v_task.tm_inbox and not coalesce((p_row ->> 'inbox')::boolean, false)
           and v_status = 'ACTIVE' and nullif(p_row ->> 'planned_for', '') is null and v_task.later_at is null then
            v_patch := v_patch || jsonb_build_object('later_at', now());
        end if;
    end if;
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
        'tags',        to_jsonb(pm_tm_tags_out(array(select jsonb_array_elements_text(coalesce(v_row -> 'tags', '[]'))), p_task.category)));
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

-- tasks the phone had already sent before this existed: pick the mark up on the next sync
do $$
begin
    if to_regclass('public.tasks') is not null
       and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tasks' and column_name = 'inbox') then
        execute $q$
            update public.pm_task p set tm_inbox = true
            from public.pm_tm_link l join public.tasks t on t.id = l.tm_task_id
            where l.pm_task_id = p.id and l.state = 'linked' and t.inbox and upper(t.status) = 'ACTIVE'
              and p.category in ('todo','doing') and p.deleted_at is null and not p.tm_inbox
              and p.focus_on is null and p.planned_for is null
        $q$;
    end if;
end $$;
