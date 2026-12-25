-- PM Workspace, phase 4: people and promises that fill themselves in.
--
--  1. TaskMind schema v10, the same as its own script: a small table with the
--     name and number of people on your tasks, and tags on a maybe
--  2. A person here for everybody your confirmed phone tasks came from
--  3. A promise here for every task that is one: "Waiting" is owed to you, and
--     what you said you would do is owed by you. The task and the promise are
--     one thing: finishing, dropping or moving either does the same to the other
--  4. Two entries for the same person can be made one
--  5. Saying yes to a maybe keeps whose promise it is
--
-- Safe to run twice.

-- 1 ---------------------------------------------------------------------------
do $$
begin
    if to_regclass('public.tasks') is null then return; end if;
    create table if not exists public.people (
        id          text primary key,
        owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
        name        text not null,
        phone       text,
        updated_at  timestamptz not null,
        synced_at   timestamptz not null default now()
    );
    create index if not exists people_owner_idx on public.people (owner, name);
    alter table public.people enable row level security;
    drop policy if exists people_owner_all on public.people;
    create policy people_owner_all on public.people for all
        using (auth.uid() = owner) with check (auth.uid() = owner);
    if to_regprocedure('public.touch_synced_at()') is not null then
        drop trigger if exists people_touch_synced_at on public.people;
        create trigger people_touch_synced_at before insert or update on public.people
            for each row execute function public.touch_synced_at();
    end if;
    if to_regclass('public.review_items') is not null then
        alter table public.review_items add column if not exists tags text[] not null default '{}';
    end if;
end $$;

-- 2 ---------------------------------------------------------------------------
-- tm_names: the names TaskMind uses for this person, so a rename here is kept
-- and two entries made one stay one. tm_phone: the number it last sent.
alter table public.pm_person add column if not exists tm_names text[] not null default '{}';
alter table public.pm_person add column if not exists tm_phone text;
create index if not exists pm_person_tm_names_idx on public.pm_person using gin (tm_names);

alter table public.pm_task add column if not exists from_person_id uuid references public.pm_person (id) on delete set null;
create index if not exists pm_task_from_person_idx on public.pm_task (from_person_id) where from_person_id is not null;

-- "Sharma Ji", "sharma" and "Mr. Sharma" are one name
create or replace function public.pm_name_key(p_name text) returns text
language plpgsql immutable as $$
declare
    k text := btrim(regexp_replace(lower(coalesce(p_name, '')), '[[:space:][:punct:]]+', ' ', 'g'));
    s text;
begin
    loop
        s := regexp_replace(regexp_replace(k, '^(mr|mrs|ms|dr|shri|smt) ', ''),
                            ' (ji|sir|madam|mam|maam|ma am|bhai|bhaiya|didi|sahab|saab)$', '');
        exit when s = k;
        k := s;
    end loop;
    return nullif(k, '');
end $$;

-- Who a phone task came from, read from its label the way the phone reads it:
-- "Call with Amit - 14:32", "Priya in Project Alpha - WhatsApp", "Priya - WhatsApp".
-- Nothing when it is not a person: a number, an address, a bank, a mailing list.
create or replace function public.pm_tm_who(p_label text, out person text, out grp text)
language plpgsql immutable as $$
declare
    t    text := btrim(coalesce(p_label, ''));
    app  text;
    head text;
begin
    if t !~ ' - [^ ]' then return; end if;
    app  := btrim(regexp_replace(t, '^.* - ', ''));
    head := btrim(left(t, length(t) - length(regexp_replace(t, '^.*( - )', '')) - 3));
    if head ~* '^call with ' then
        person := btrim(substr(head, 11));
        app := 'Call';
    elsif position(' in ' in head) > 0 then
        person := btrim(split_part(head, ' in ', 1));
        grp := nullif(btrim(substr(head, position(' in ' in head) + 4)), '');
    else
        person := head;
    end if;
    if length(person) not between 2 and 60
       or lower(person) in ('unknown', 'unknown number', 'you', 'me', 'private number')
       or person ~ '@'
       or length(regexp_replace(person, '[^0-9]', '', 'g')) >= 5
       or person !~ '[^0-9 +()-]'
       or pm_name_key(person) is null
       or person ~* '\y(no-?reply|do not reply|donotreply|support|team|bank|alerts?|billing|payments?|notifications?|info|customer care|help ?desk|newsletter|official|updates|mailer|admin|hr desk)\y'
       -- a text message header, "HDFCBK" or "VM-AIRTEL"; people save friends in capitals too, but not there
       or (person ~ '^[A-Z0-9-]{3,}$' and app !~* '(call|whatsapp|telegram|signal|teams|slack)')
       -- mail from one bare word is a company far more often than a person
       or (app ~* '(e-?mail|gmail|outlook|yahoo|mail)' and person !~ '[^ ] +[^ ]') then
        person := null;
    end if;
end $$;

-- The person with this name, made when there is none. Someone you deleted is
-- not brought back.
create or replace function public.pm_tm_person_for(p_owner uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
    v_key text := pm_name_key(p_name);
    v     pm_person;
    v_phone text;
begin
    if v_key is null then return null; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_owner::text || v_key, 4));
    select * into v from pm_person
    where owner = p_owner and (v_key = any (tm_names) or pm_name_key(name) = v_key)
    order by (deleted_at is null) desc, (v_key = any (tm_names)) desc, created_at limit 1;
    if v.id is not null then
        if v.deleted_at is not null then return null; end if;
        if not v_key = any (v.tm_names) then
            update pm_person set tm_names = tm_names || v_key where id = v.id;
        end if;
        return v.id;
    end if;
    if to_regclass('public.people') is not null then
        execute 'select p.phone from public.people p where p.owner = $1 and pm_name_key(p.name) = $2 and p.phone is not null limit 1'
            into v_phone using p_owner, v_key;
    end if;
    insert into pm_person (owner, name, phone, tm_phone, tm_names)
    values (p_owner, left(btrim(p_name), 200), v_phone, v_phone, array[v_key]) returning * into v;
    return v.id;
end $$;

-- Whose turn it is on a waiting task: the person it came from, unless the
-- title says somebody else ("Rahul to send the file", from a chat with Priya)
create or replace function public.pm_tm_doer(p_owner uuid, p_title text, p_from uuid, p_grp text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
    v_name text := lower(coalesce(substring(p_title from '^([^[:space:][:punct:]]+) to '),
                                  substring(p_title from '^(?:Waiting on|Follow up with|Chase|Remind) ([^[:space:][:punct:]]+)')));
    v_from text;
    v_ids  uuid[];
begin
    select pm_name_key(name) into v_from from pm_person where id = p_from;
    if v_name is null or v_name in ('need', 'want', 'try', 'ask', 'remember', 'talk', 'speak', 'reply', 'respond', 'listen', 'get', 'have', 'go') then
        return case when p_grp is null then p_from end;
    end if;
    if split_part(coalesce(v_from, ''), ' ', 1) = v_name then return p_from; end if;
    select array_agg(id) into v_ids from pm_person
    where owner = p_owner and deleted_at is null and split_part(pm_name_key(name), ' ', 1) = v_name;
    return case when cardinality(v_ids) = 1 then v_ids[1] end;
end $$;

create or replace function public.pm_task_people_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare w record;
begin
    if new.source_type = 'taskmind' and new.source_label is not null and not new.tm_inbox
       and new.deleted_at is null and new.category <> 'dropped'
       and (tg_op = 'INSERT' or old.tm_inbox or old.source_label is distinct from new.source_label
            or (new.category = 'waiting' and old.category <> 'waiting')) then
        select * into w from pm_tm_who(new.source_label);
        if w.person is not null and new.from_person_id is null then
            new.from_person_id := pm_tm_person_for(new.owner, w.person);
        end if;
        if new.category = 'waiting' and new.waiting_person_id is null then
            new.waiting_person_id := pm_tm_doer(new.owner, new.title, new.from_person_id, w.grp);
        end if;
    end if;
    if tg_op = 'UPDATE' then
        -- yours after all: it no longer waits on the person who was filled in
        if old.category = 'waiting' and new.category in ('todo', 'doing')
           and new.waiting_person_id is not null and new.waiting_person_id = new.from_person_id
           and new.waiting_person_id is not distinct from old.waiting_person_id then
            new.waiting_person_id := null;
        end if;
        -- finished: "looks done" has been answered
        if new.category = 'done' and old.category <> 'done' then
            new.tags := array_remove(new.tags, 'maybe-done');
        end if;
    end if;
    return new;
end $$;
drop trigger if exists pm_task_people_before on public.pm_task;
create trigger pm_task_people_before before insert or update on public.pm_task
    for each row execute function public.pm_task_people_before();

-- a number from the phone fills an empty one, or follows the one it sent before; one you typed stays
create or replace function public.pm_tm_people_in()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_key text := pm_name_key(new.name);
begin
    begin
        if new.phone is null or v_key is null then return null; end if;
        perform set_config('pm.actor', 'taskmind', true);
        update pm_person p set phone = new.phone, tm_phone = new.phone
        where p.owner = new.owner and p.deleted_at is null
          and (v_key = any (p.tm_names) or pm_name_key(p.name) = v_key)
          and (coalesce(p.phone, '') = '' or p.phone = p.tm_phone)
          and p.phone is distinct from new.phone;
        perform set_config('pm.actor', '', true);
    exception when others then
        perform set_config('pm.actor', '', true);
        perform pm_tm_log(new.owner, 'in', null, null, 'error', 'person: ' || sqlerrm);
    end;
    return null;
end $$;
do $$ begin
    if to_regclass('public.people') is null then return; end if;
    drop trigger if exists pm_tm_people_in on public.people;
    create trigger pm_tm_people_in after insert or update on public.people
        for each row execute function public.pm_tm_people_in();
end $$;

-- 3 ---------------------------------------------------------------------------
-- source_type 'task': a promise that follows a task; source_ref is the task
alter table public.pm_commitment drop constraint if exists pm_commitment_source_type_check;
alter table public.pm_commitment add constraint pm_commitment_source_type_check
    check (source_type in ('manual','quote','meeting','link','ai','taskmind','task'));
create unique index if not exists pm_commitment_task_uq on public.pm_commitment (owner, source_ref) where source_type = 'task';

-- Which way a task is a promise, or null when it is not one (or not yet:
-- a new task from the phone is not a promise until you have kept it)
create or replace function public.pm_task_direction(t public.pm_task) returns text
language sql immutable as $$
    select case
        when t.deleted_at is not null or t.tm_inbox or t.category in ('done', 'dropped') then null
        when t.category = 'waiting' and (t.waiting_person_id is not null or t.source_type = 'taskmind') then 'owed'
        when t.category in ('todo', 'doing') and 'promised' = any (t.tags) then 'owe'
    end
$$;

-- Makes the promise match its task. p_was: the way it was a promise before the change.
create or replace function public.pm_task_promise(t public.pm_task, p_was text)
returns void language plpgsql security definer set search_path = public as $$
declare
    v_dir text := pm_task_direction(t);
    c     pm_commitment;
    v_who uuid;
begin
    select * into c from pm_commitment where owner = t.owner and source_type = 'task' and source_ref = t.id::text;
    if c.id is null then
        -- one you made yourself and linked to the task counts as its promise
        select x.* into c from pm_commitment x join pm_link l on l.from_id = x.id
        where l.owner = t.owner and l.from_type = 'commitment' and l.to_type = 'task' and l.to_id = t.id
          and l.kind = 'delivers' and l.deleted_at is null and x.deleted_at is null
        order by x.created_at limit 1;
    end if;

    if v_dir is null then
        if c.id is null or c.deleted_at is not null or c.status not in ('open', 'at_risk', 'renegotiated') then return; end if;
        if t.category = 'done' and t.deleted_at is null then
            update pm_commitment set status = 'kept' where id = c.id;
        elsif c.source_type = 'task' then
            update pm_commitment set status = 'cancelled' where id = c.id;
        end if;
        return;
    end if;

    v_who := case when v_dir = 'owed' then t.waiting_person_id else t.from_person_id end;
    if c.id is null then
        c.id := gen_random_uuid();
        insert into pm_commitment (id, owner, space_id, direction, person_id, what, due_at, priority, chase_on, source_type, source_ref, source_quote)
        values (c.id, t.owner, t.space_id, v_dir, v_who, t.title, t.due_at, t.priority, t.chase_on, 'task', t.id::text, t.evidence);
        insert into pm_link (owner, from_type, from_id, to_type, to_id, kind)
        values (t.owner, 'commitment', c.id, 'task', t.id, 'delivers');
        return;
    end if;
    if c.deleted_at is not null then return; end if;      -- you said it is not a promise

    -- open again only when the task came back, never when you closed the promise yourself
    if p_was is distinct from v_dir and c.status in ('kept', 'cancelled') then
        update pm_commitment set status = 'open' where id = c.id;
    end if;
    if c.source_type = 'task' then
        update pm_commitment set direction = v_dir, person_id = v_who, what = t.title, due_at = t.due_at,
                                 space_id = t.space_id, priority = t.priority, chase_on = t.chase_on
        where id = c.id and (direction, person_id, what, due_at, space_id, priority, chase_on)
              is distinct from (v_dir, v_who, t.title, t.due_at, t.space_id, t.priority, t.chase_on);
    end if;
end $$;

create or replace function public.pm_task_promise_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if coalesce(current_setting('pm.promise', true), '') = '1' then return null; end if;
    if tg_op = 'UPDATE' and pm_task_direction(old) is not distinct from pm_task_direction(new)
       and (old.category, old.deleted_at, old.title, old.due_at, old.space_id, old.priority, old.chase_on, old.waiting_person_id, old.from_person_id)
           is not distinct from
           (new.category, new.deleted_at, new.title, new.due_at, new.space_id, new.priority, new.chase_on, new.waiting_person_id, new.from_person_id) then
        return null;
    end if;
    begin
        perform set_config('pm.promise', '1', true);
        perform pm_task_promise(new, case when tg_op = 'UPDATE' then pm_task_direction(old) end);
        perform set_config('pm.promise', '', true);
    exception when others then
        -- a promise that could not be written never stops the task from being saved
        perform set_config('pm.promise', '', true);
        perform pm_tm_log(new.owner, 'in', new.id, null, 'error', 'promise: ' || sqlerrm);
    end;
    return null;
end $$;
drop trigger if exists pm_task_promise_after on public.pm_task;
create trigger pm_task_promise_after after insert or update on public.pm_task
    for each row execute function public.pm_task_promise_after();

-- and the other way: what you do to the promise happens to its task
create or replace function public.pm_commitment_task_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare t pm_task;
begin
    if coalesce(current_setting('pm.promise', true), '') = '1' or new.source_type <> 'task' or new.deleted_at is not null then return null; end if;
    select * into t from pm_task where id::text = new.source_ref and owner = new.owner and deleted_at is null;
    if t.id is null then return null; end if;
    perform set_config('pm.promise', '1', true);
    if new.status is distinct from old.status then
        if new.status = 'kept' and t.category not in ('done', 'dropped') then
            update pm_task set category = 'done' where id = t.id;
        elsif new.status = 'cancelled' and t.category not in ('done', 'dropped') then
            update pm_task set category = 'dropped' where id = t.id;
        elsif new.status in ('open', 'at_risk', 'renegotiated') and old.status in ('kept', 'cancelled') and t.category in ('done', 'dropped') then
            update pm_task set category = case new.direction when 'owed' then 'waiting' else 'todo' end where id = t.id;
        end if;
    end if;
    if (new.what, new.due_at, new.chase_on, new.priority, new.space_id, new.person_id)
       is distinct from (old.what, old.due_at, old.chase_on, old.priority, old.space_id, old.person_id) then
        update pm_task set
            title = case when new.what is distinct from old.what then left(new.what, 500) else title end,
            due_at = case when new.due_at is distinct from old.due_at then new.due_at else due_at end,
            due_has_time = case when new.due_at is distinct from old.due_at then pm_tm_has_time(new.due_at) else due_has_time end,
            chase_on = case when new.chase_on is distinct from old.chase_on then new.chase_on else chase_on end,
            priority = new.priority, space_id = new.space_id,
            waiting_person_id = case when new.direction = 'owed' and new.person_id is distinct from old.person_id then new.person_id else waiting_person_id end,
            from_person_id = case when new.direction = 'owe' and new.person_id is distinct from old.person_id then new.person_id else from_person_id end
        where id = t.id;
    end if;
    perform set_config('pm.promise', '', true);
    return null;
end $$;
drop trigger if exists pm_commitment_task_after on public.pm_commitment;
create trigger pm_commitment_task_after after update on public.pm_commitment
    for each row execute function public.pm_commitment_task_after();

-- A promise that follows a task is not reminded about or counted a second time
create or replace function public.pm_collect_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; c int;
begin
    -- task reminders at a time
    insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at)
    select t.owner, 'task_reminder', t.title, 'Reminder', 'task', t.id, t.reminder_at
    from pm_task t
    where t.reminder_at <= now() and t.reminder_at > now() - interval '1 day'
      and t.deleted_at is null and t.category not in ('done','dropped')
    on conflict do nothing;
    get diagnostics c = row_count; n := n + c;

    -- a set interval before a timed due date
    insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at)
    select t.owner, 'task_due', t.title, 'Due at ' || to_char(t.due_at at time zone coalesce(p.time_zone,'Asia/Kolkata'), 'HH24:MI'),
           'task', t.id, t.due_at - make_interval(mins => coalesce((p.notify ->> 'before_due_min')::int, 60))
    from pm_task t join pm_profile p on p.owner = t.owner
    where t.due_has_time and t.reminder_at is null and t.deleted_at is null and t.category not in ('done','dropped')
      and t.due_at - make_interval(mins => coalesce((p.notify ->> 'before_due_min')::int, 60)) <= now()
      and t.due_at > now() - interval '1 day'
    on conflict do nothing;
    get diagnostics c = row_count; n := n + c;

    -- chase dates: waiting-on tasks and commitments owed to me
    insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at)
    select t.owner, 'chase', 'Chase: ' || t.title, t.waiting_reason, 'task', t.id,
           (t.chase_on::timestamp + time '09:00') at time zone coalesce(p.time_zone,'Asia/Kolkata')
    from pm_task t join pm_profile p on p.owner = t.owner
    where t.chase_on is not null and t.category = 'waiting' and t.deleted_at is null
      and (t.chase_on::timestamp + time '09:00') at time zone coalesce(p.time_zone,'Asia/Kolkata') <= now()
      and t.chase_on > current_date - 2
    on conflict do nothing;
    get diagnostics c = row_count; n := n + c;

    insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at)
    select c.owner, 'commitment_due',
           case c.direction when 'owe' then 'You owe: ' else 'Owed to you: ' end || c.what,
           'Due ' || to_char(c.due_at at time zone coalesce(p.time_zone,'Asia/Kolkata'), 'DD Mon HH24:MI'),
           'commitment', c.id, coalesce((c.chase_on::timestamp + time '09:00') at time zone coalesce(p.time_zone,'Asia/Kolkata'), c.due_at - interval '1 hour')
    from pm_commitment c join pm_profile p on p.owner = c.owner
    where c.deleted_at is null and c.status in ('open','at_risk','renegotiated')
      and c.source_type <> 'task'          -- its task already reminds you
      and coalesce((c.chase_on::timestamp + time '09:00') at time zone coalesce(p.time_zone,'Asia/Kolkata'), c.due_at - interval '1 hour') <= now()
      and coalesce((c.chase_on::timestamp + time '09:00') at time zone coalesce(p.time_zone,'Asia/Kolkata'), c.due_at - interval '1 hour') > now() - interval '1 day'
    on conflict do nothing;
    get diagnostics c = row_count; n := n + c;

    -- deliverables due tomorrow, at 09:00
    insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at)
    select d.owner, 'deliverable_due', 'Due tomorrow: ' || d.name, null, 'deliverable', d.id,
           ((d.due_at at time zone coalesce(p.time_zone,'Asia/Kolkata'))::date - 1 + time '09:00') at time zone coalesce(p.time_zone,'Asia/Kolkata')
    from pm_deliverable d join pm_profile p on p.owner = d.owner
    where d.deleted_at is null and d.status not in ('delivered','accepted','dropped') and d.due_at is not null
      and ((d.due_at at time zone coalesce(p.time_zone,'Asia/Kolkata'))::date - 1 + time '09:00') at time zone coalesce(p.time_zone,'Asia/Kolkata') <= now()
      and d.due_at > now()
    on conflict do nothing;
    get diagnostics c = row_count; n := n + c;

    if n > 0 then insert into pm_job_run (job, ended_at, rows) values ('collect_reminders', now(), n); end if;
    return n;
end $$;

create or replace function public.pm_brief_counts(p_owner uuid, p_tz text)
returns jsonb language sql stable security definer set search_path = public as $$
    with today as (select (now() at time zone p_tz)::date as d)
    select jsonb_build_object(
        'focus',    (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null and not t.tm_inbox
                     and greatest(t.planned_for, t.focus_on) = today.d and t.category not in ('done','dropped')),
        'due',      (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category not in ('done','dropped') and (t.due_at at time zone p_tz)::date = today.d),
        'overdue',  (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category not in ('done','dropped') and (t.due_at at time zone p_tz)::date < today.d),
        'chase',    (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category = 'waiting' and t.chase_on <= today.d)
                  + (select count(*) from pm_commitment c, today where c.owner = p_owner and c.deleted_at is null and c.source_type <> 'task'
                     and c.direction = 'owed' and c.status in ('open','at_risk','renegotiated') and (c.due_at at time zone p_tz)::date <= today.d),
        'owe',      (select count(*) from pm_commitment c, today where c.owner = p_owner and c.deleted_at is null and c.source_type <> 'task'
                     and c.direction = 'owe' and c.status in ('open','at_risk','renegotiated') and (c.due_at at time zone p_tz)::date <= today.d + 1),
        'done',     (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category = 'done' and (t.done_at at time zone p_tz)::date = today.d),
        'open_focus', (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null and not t.tm_inbox
                     and greatest(t.planned_for, t.focus_on) = today.d and t.category not in ('done','dropped')),
        'tomorrow', (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category not in ('done','dropped') and (t.due_at at time zone p_tz)::date = today.d + 1),
        'assumptions', (select count(*) from pm_raid_item r, today where r.owner = p_owner and r.deleted_at is null
                     and r.kind = 'assumption' and r.status not in ('validated','invalid','closed') and r.validate_by < today.d)
    )
$$;

-- 4 ---------------------------------------------------------------------------
-- "Priya" and "Priya Sharma" are the same person: everything moves to p_keep.
create or replace function public.pm_person_merge(p_keep uuid, p_gone uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
    v_owner uuid := auth.uid();
    k pm_person;
    g pm_person;
begin
    select * into k from pm_person where id = p_keep and owner = v_owner and deleted_at is null for update;
    select * into g from pm_person where id = p_gone and owner = v_owner and deleted_at is null for update;
    if k.id is null or g.id is null or k.id = g.id then
        raise exception 'choose two different people' using errcode = '22023';
    end if;
    update pm_task set assignee_person_id = k.id where owner = v_owner and assignee_person_id = g.id;
    update pm_task set waiting_person_id = k.id where owner = v_owner and waiting_person_id = g.id;
    update pm_task set from_person_id = k.id where owner = v_owner and from_person_id = g.id;
    update pm_commitment set person_id = k.id where owner = v_owner and person_id = g.id;
    update pm_deliverable set owner_person_id = k.id where owner = v_owner and owner_person_id = g.id;
    update pm_raid_item set owner_person_id = k.id where owner = v_owner and owner_person_id = g.id;
    update pm_note set attendee_ids = (select array_agg(distinct case when a = g.id then k.id else a end) from unnest(attendee_ids) a)
    where owner = v_owner and g.id = any (attendee_ids);
    -- one entry per project and per review: where both are there, the kept one stays
    update pm_project_person x set deleted_at = now() where x.owner = v_owner and x.person_id = g.id and x.deleted_at is null
      and exists (select 1 from pm_project_person y where y.space_id = x.space_id and y.person_id = k.id and y.deleted_at is null);
    update pm_project_person set person_id = k.id where owner = v_owner and person_id = g.id and deleted_at is null;
    update pm_deliverable_review x set deleted_at = now() where x.owner = v_owner and x.person_id = g.id and x.deleted_at is null
      and exists (select 1 from pm_deliverable_review y where y.deliverable_id = x.deliverable_id and y.person_id = k.id and y.deleted_at is null);
    update pm_deliverable_review set person_id = k.id where owner = v_owner and person_id = g.id and deleted_at is null;
    update pm_person set
        tm_names = (select coalesce(array_agg(distinct n), '{}') from unnest(k.tm_names || g.tm_names || array[pm_name_key(k.name), pm_name_key(g.name)]) n where n is not null),
        phone = coalesce(nullif(k.phone, ''), g.phone),
        tm_phone = case when coalesce(k.phone, '') = '' then g.tm_phone else k.tm_phone end,
        email = coalesce(nullif(k.email, ''), g.email), organisation = coalesce(nullif(k.organisation, ''), g.organisation),
        role = coalesce(nullif(k.role, ''), g.role),
        notes = nullif(concat_ws(E'\n', nullif(k.notes, ''), nullif(g.notes, '')), ''),
        importance = case when 'key' in (k.importance, g.importance) then 'key' else 'normal' end
    where id = k.id;
    update pm_person set deleted_at = now(), tm_names = '{}' where id = g.id;
end $$;

-- 5 ---------------------------------------------------------------------------
create or replace function public.pm_tm_approve(p_id text, p_title text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
    v_owner uuid := auth.uid();
    v_item  jsonb;
    v_task  uuid := gen_random_uuid();
    v_title text;
    v_due   timestamptz;
    v_tags  text[];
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
    v_tags := array(select jsonb_array_elements_text(coalesce(v_item -> 'tags', '[]')));

    -- made here as if it came in from the phone: nothing is queued back out
    perform set_config('pm.sync_dir', 'in', true);
    perform set_config('pm.actor', 'taskmind', true);
    insert into pm_task (id, owner, title, notes, category, priority, due_at, due_has_time,
                         source_type, source_label, evidence, tm_inbox, tags)
    values (v_task, v_owner, v_title, nullif(v_item ->> 'notes', ''), pm_tm_category_in('ACTIVE', v_tags, 'todo'), pm_tm_priority_in(v_item ->> 'priority'),
            v_due, pm_tm_has_time(v_due), 'taskmind', v_item ->> 'source_label', v_item ->> 'evidence', false, pm_tm_strip_waiting(v_tags));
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

-- What is already here --------------------------------------------------------
-- Once, quietly: nothing is stamped as edited and nothing is sent to the phone.
do $$
declare
    t pm_task;
    w record;
    v_from uuid;
    v_wait uuid;
begin
    perform set_config('pm.actor', 'taskmind', true);
    alter table public.pm_task disable trigger user;
    for t in select * from pm_task where source_type = 'taskmind' and source_label is not null and from_person_id is null
             and not tm_inbox and deleted_at is null and category <> 'dropped' order by created_at loop
        select * into w from pm_tm_who(t.source_label);
        v_from := case when w.person is not null then pm_tm_person_for(t.owner, w.person) end;
        v_wait := coalesce(t.waiting_person_id, case when t.category = 'waiting' then pm_tm_doer(t.owner, t.title, v_from, w.grp) end);
        if v_from is not null or v_wait is distinct from t.waiting_person_id then
            update pm_task set from_person_id = v_from, waiting_person_id = v_wait where id = t.id;
        end if;
    end loop;
    alter table public.pm_task enable trigger user;
    for t in select x.* from pm_task x where pm_task_direction(x) is not null
             and not exists (select 1 from pm_commitment c where c.owner = x.owner and c.source_type = 'task' and c.source_ref = x.id::text) loop
        perform pm_task_promise(t, null);
    end loop;
    perform set_config('pm.actor', '', true);
end $$;

-- Who may call what: nobody without signing in, and the helpers only from here
do $$
declare f record;
begin
    for f in select p.oid::regprocedure as sig, p.proname as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
             where s.nspname = 'public' and p.prokind = 'f' and p.proname in (
                'pm_name_key','pm_tm_who','pm_tm_person_for','pm_tm_doer','pm_task_people_before','pm_tm_people_in','pm_task_direction',
                'pm_task_promise','pm_task_promise_after','pm_commitment_task_after','pm_collect_reminders','pm_brief_counts',
                'pm_person_merge','pm_tm_approve') loop
        execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
        if f.n in ('pm_person_merge', 'pm_tm_approve', 'pm_name_key') then
            execute format('grant execute on function %s to authenticated', f.sig);
        end if;
    end loop;
end $$;
