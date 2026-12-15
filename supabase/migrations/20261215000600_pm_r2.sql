-- =============================================================================
-- PM Workspace - Release 2
-- =============================================================================
--
-- Custom fields, routines, deliverable sign-off and versions, weekly plans,
-- calendar feeds and time blocks, attachments, background AI suggestions,
-- task dependencies without cycles, scheduled briefs and meeting prompts, and
-- TaskMind's maybes.
--
-- Run after 20261215000100..500. Safe to run twice. It redefines a few
-- functions from the core file (the entity maps and the trash purge) to know
-- the new tables, so if the core file is ever run again, run this one after it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- New columns on existing tables
-- -----------------------------------------------------------------------------
alter table public.pm_profile add column if not exists score_weights jsonb;                       -- FR-PRI-4
alter table public.pm_profile add column if not exists briefs jsonb not null default
    '{"morning":{"on":true,"at":"09:00"},"evening":{"on":true,"at":"18:30"},"weekly":{"on":true,"day":0,"at":"18:00"}}'; -- FR-NTF-2
alter table public.pm_profile add column if not exists meeting_prompts jsonb not null default '{"prep":true,"agreed":true}'; -- FR-MTG-4
alter table public.pm_profile add column if not exists ai_background jsonb not null default
    '{"inbox_triage":false,"commitment_scan":false}';                                               -- FR-AI-9

alter table public.pm_commitment add column if not exists nudged_at timestamptz;                  -- FR-CMT-6
alter table public.pm_sprint add column if not exists retro_items jsonb not null default '[]';    -- FR-MTH-10
alter table public.pm_sprint add column if not exists review_notes text;                          -- FR-MTH-10
alter table public.pm_task add column if not exists custom jsonb not null default '{}';           -- FR-SRC-3
alter table public.pm_task add column if not exists block_start timestamptz;                      -- FR-PLN-2 time block
alter table public.pm_task add column if not exists block_min int check (block_min is null or block_min between 5 and 720);
alter table public.pm_task add column if not exists routine_id uuid;                              -- FR-PLN-5
alter table public.pm_note add column if not exists calendar_event_id uuid;                       -- FR-MTG-4
alter table public.pm_notification add column if not exists url text;

-- source_type 'routine' and 'template' for tasks made by a routine or a space template
alter table public.pm_task drop constraint if exists pm_task_source_type_check;
alter table public.pm_task add constraint pm_task_source_type_check
    check (source_type in ('pm','taskmind','import','ai','note','recurrence','routine','template'));

-- -----------------------------------------------------------------------------
-- New tables
-- -----------------------------------------------------------------------------

-- FR-SRC-3: custom fields per space. Values live in pm_task.custom keyed by field id.
create table if not exists public.pm_custom_field (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id    uuid not null references public.pm_space (id) on delete cascade,
    name        text not null check (length(name) between 1 and 60),
    kind        text not null check (kind in ('text','select','date','number')),
    options     text[] not null default '{}',
    position    int not null default 0,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1
);

-- FR-PLN-5: recurring checklists. items: [{"title":..,"offset_days":0,"priority":"P2","estimate_min":30}]
create table if not exists public.pm_routine (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id     uuid references public.pm_space (id) on delete set null,
    name         text not null check (length(name) between 1 and 200),
    rule         text not null,
    next_on      date not null,
    items        jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
    active       boolean not null default true,
    last_run_on  date,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    deleted_at   timestamptz,
    row_version  int not null default 1
);

-- FR-DLV-6: sign-off per reviewer
create table if not exists public.pm_deliverable_review (
    id             uuid primary key default gen_random_uuid(),
    owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
    deliverable_id uuid not null references public.pm_deliverable (id) on delete cascade,
    person_id      uuid not null references public.pm_person (id) on delete cascade,
    status         text not null default 'pending' check (status in ('pending','approved','changes')),
    review_by      date,
    decided_on     date,
    note           text,
    commitment_id  uuid,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    deleted_at     timestamptz,
    row_version    int not null default 1
);
create unique index if not exists pm_deliverable_review_uq
    on public.pm_deliverable_review (deliverable_id, person_id) where deleted_at is null;

-- FR-DLV-7: version log
create table if not exists public.pm_deliverable_version (
    id             uuid primary key default gen_random_uuid(),
    owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
    deliverable_id uuid not null references public.pm_deliverable (id) on delete cascade,
    version        int not null check (version >= 1),
    note           text,
    link           text,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    deleted_at     timestamptz,
    row_version    int not null default 1
);

-- FR-PRI-5: a week's top outcomes per project. outcomes: [{"text":..,"task_id":..,"done":false}]
create table if not exists public.pm_weekly_plan (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    week_start  date not null,
    space_id    uuid references public.pm_space (id) on delete cascade,
    outcomes    jsonb not null default '[]' check (jsonb_typeof(outcomes) = 'array'),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1
);
create unique index if not exists pm_weekly_plan_uq
    on public.pm_weekly_plan (owner, week_start, coalesce(space_id, '00000000-0000-0000-0000-000000000000'::uuid))
    where deleted_at is null;

-- FR-PLN-2: read-only calendar feeds (a private iCal address from Google or Outlook)
create table if not exists public.pm_calendar_source (
    id             uuid primary key default gen_random_uuid(),
    owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name           text not null default 'Calendar',
    ics_url        text not null check (ics_url ~* '^(https|webcal)://'),
    colour         text,
    last_synced_at timestamptz,
    last_error     text,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    deleted_at     timestamptz,
    row_version    int not null default 1
);

create table if not exists public.pm_calendar_event (
    id            uuid primary key default gen_random_uuid(),
    owner         uuid not null references auth.users (id) on delete cascade,
    source_id     uuid not null references public.pm_calendar_source (id) on delete cascade,
    uid           text not null,
    title         text not null,
    starts_at     timestamptz not null,
    ends_at       timestamptz not null,
    all_day       boolean not null default false,
    location      text,
    attendees     text[] not null default '{}',
    prep_prompt   boolean not null default true,
    agreed_prompt boolean not null default true,
    seen_at       timestamptz not null default now(),
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now(),
    deleted_at    timestamptz,
    row_version   int not null default 1
);
create unique index if not exists pm_calendar_event_uq on public.pm_calendar_event (source_id, uid, starts_at);
create index if not exists pm_calendar_event_when on public.pm_calendar_event (owner, starts_at);

-- FR-DAT-5: files in the private pm-attachments bucket, under <owner>/...
create table if not exists public.pm_attachment (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    entity_type text not null,
    entity_id   uuid not null,
    name        text not null check (length(name) between 1 and 255),
    size_bytes  bigint not null check (size_bytes between 0 and 26214400),
    mime        text,
    path        text not null,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1,
    check (path like owner::text || '/%')
);
create index if not exists pm_attachment_entity on public.pm_attachment (entity_id) where deleted_at is null;

-- FR-AI-9: what background AI proposed. Nothing is applied until you accept it.
create table if not exists public.pm_ai_suggestion (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null references auth.users (id) on delete cascade,
    action      text not null,
    title       text not null,
    proposals   jsonb not null default '[]',
    dropped     jsonb not null default '[]',
    known_refs  jsonb not null default '{}',
    status      text not null default 'pending' check (status in ('pending','applied','dismissed')),
    ai_call_id  uuid,
    created_at  timestamptz not null default now(),
    decided_at  timestamptz
);
create index if not exists pm_ai_suggestion_owner on public.pm_ai_suggestion (owner, status, created_at desc);

-- -----------------------------------------------------------------------------
-- Row-level security, triggers, entity maps
-- -----------------------------------------------------------------------------
do $$
declare
    t text;
    full_access text[] := array['pm_custom_field','pm_routine','pm_deliverable_review','pm_deliverable_version',
        'pm_weekly_plan','pm_calendar_source','pm_attachment'];
    touched text[] := array['pm_custom_field','pm_routine','pm_deliverable_review','pm_deliverable_version',
        'pm_weekly_plan','pm_calendar_source','pm_calendar_event','pm_attachment'];
    historied text[] := array['pm_custom_field','pm_routine','pm_deliverable_review','pm_deliverable_version','pm_attachment'];
    spaced text[] := array['pm_custom_field','pm_routine','pm_weekly_plan'];
begin
    foreach t in array full_access || array['pm_calendar_event','pm_ai_suggestion'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_read', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_update', t);
        execute format('revoke all on public.%I from anon', t);
    end loop;
    foreach t in array full_access loop
        execute format('create policy %I on public.%I for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t || '_owner_all', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end loop;
    -- events and suggestions are written by Edge Functions; you read them and change a few switches
    foreach t in array array['pm_calendar_event','pm_ai_suggestion'] loop
        execute format('create policy %I on public.%I for select to authenticated using (owner = auth.uid())', t || '_owner_read', t);
        execute format('create policy %I on public.%I for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t || '_owner_update', t);
        execute format('grant select on public.%I to authenticated', t);
    end loop;
    grant update (prep_prompt, agreed_prompt, updated_at, row_version) on public.pm_calendar_event to authenticated;
    grant update (status, decided_at) on public.pm_ai_suggestion to authenticated;

    foreach t in array touched loop
        execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
        execute format('create trigger %I before update on public.%I for each row execute function public.pm_touch()', t || '_touch', t);
    end loop;
    foreach t in array historied loop
        execute format('drop trigger if exists %I on public.%I', t || '_history', t);
        execute format('create trigger %I after insert or update on public.%I for each row execute function public.pm_history_trg()', t || '_history', t);
    end loop;
    foreach t in array spaced loop
        execute format('drop trigger if exists %I on public.%I', t || '_space_owner', t);
        execute format('create trigger %I before insert or update of space_id on public.%I for each row execute function public.pm_check_space_owner()', t || '_space_owner', t);
    end loop;
end $$;

create or replace function public.pm_entity_table(p_entity text)
returns text language plpgsql immutable as $$
begin
    return case p_entity
        when 'task' then 'pm_task' when 'space' then 'pm_space' when 'status' then 'pm_workflow_status'
        when 'person' then 'pm_person' when 'project_person' then 'pm_project_person' when 'sprint' then 'pm_sprint'
        when 'phase' then 'pm_phase' when 'deliverable' then 'pm_deliverable' when 'commitment' then 'pm_commitment'
        when 'link' then 'pm_link' when 'raid' then 'pm_raid_item' when 'decision' then 'pm_decision'
        when 'note' then 'pm_note' when 'update' then 'pm_status_update' when 'inbox' then 'pm_inbox_item'
        when 'review' then 'pm_review' when 'saved_view' then 'pm_saved_view' when 'report_template' then 'pm_report_template'
        when 'custom_field' then 'pm_custom_field' when 'routine' then 'pm_routine'
        when 'deliverable_review' then 'pm_deliverable_review' when 'deliverable_version' then 'pm_deliverable_version'
        when 'weekly_plan' then 'pm_weekly_plan' when 'calendar_source' then 'pm_calendar_source'
        when 'attachment' then 'pm_attachment'
        else null end;
end $$;

create or replace function public.pm_entity_name(p_table text)
returns text language sql immutable as $$
    select case p_table
        when 'pm_task' then 'task' when 'pm_space' then 'space' when 'pm_commitment' then 'commitment'
        when 'pm_deliverable' then 'deliverable' when 'pm_person' then 'person' when 'pm_raid_item' then 'raid'
        when 'pm_decision' then 'decision' when 'pm_note' then 'note' when 'pm_status_update' then 'update'
        when 'pm_inbox_item' then 'inbox' when 'pm_sprint' then 'sprint' when 'pm_workflow_status' then 'status'
        when 'pm_project_person' then 'project_person' when 'pm_link' then 'link' when 'pm_review' then 'review'
        when 'pm_saved_view' then 'saved_view' when 'pm_report_template' then 'report_template' when 'pm_phase' then 'phase'
        when 'pm_custom_field' then 'custom_field' when 'pm_routine' then 'routine'
        when 'pm_deliverable_review' then 'deliverable_review' when 'pm_deliverable_version' then 'deliverable_version'
        when 'pm_weekly_plan' then 'weekly_plan' when 'pm_calendar_source' then 'calendar_source'
        when 'pm_attachment' then 'attachment'
        else p_table end
$$;

create or replace function public.pm_purge_trash()
returns int language plpgsql security definer set search_path = public as $$
declare t text; n int := 0; c int;
begin
    foreach t in array array['pm_task','pm_commitment','pm_deliverable_review','pm_deliverable_version','pm_deliverable',
                             'pm_raid_item','pm_decision','pm_note','pm_status_update','pm_inbox_item','pm_project_person',
                             'pm_link','pm_sprint','pm_phase','pm_saved_view','pm_report_template','pm_review',
                             'pm_custom_field','pm_routine','pm_weekly_plan','pm_calendar_source','pm_person',
                             'pm_workflow_status','pm_space'] loop
        execute format('delete from public.%I where deleted_at < now() - interval ''30 days''', t);
        get diagnostics c = row_count;
        n := n + c;
    end loop;
    -- attachments are not purged here: the reminders function removes the file
    -- from Storage first, then the row (Storage files cannot be removed from SQL)
    delete from pm_calendar_event where ends_at < now() - interval '90 days';
    delete from pm_ai_suggestion where status <> 'pending' and decided_at < now() - interval '30 days';
    insert into pm_job_run (job, ended_at, rows) values ('purge_trash', now(), n);
    return n;
end $$;
revoke execute on function public.pm_purge_trash() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- FR-TSK-7: "blocks" links may not form a cycle
-- -----------------------------------------------------------------------------
create or replace function public.pm_link_no_cycle()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if new.kind <> 'blocks' or new.deleted_at is not null then return new; end if;
    if new.from_id = new.to_id then
        raise exception 'an item cannot block itself' using errcode = '22023';
    end if;
    -- a cycle exists if the new target already blocks the new source, directly or through others
    if exists (
        with recursive chain(id, depth) as (
            select l.to_id, 1 from pm_link l
            where l.from_id = new.to_id and l.kind = 'blocks' and l.deleted_at is null and l.owner = new.owner and l.id <> new.id
            union
            select l.to_id, c.depth + 1 from pm_link l join chain c on l.from_id = c.id
            where l.kind = 'blocks' and l.deleted_at is null and l.owner = new.owner and l.id <> new.id and c.depth < 200
        )
        select 1 from chain where id = new.from_id
    ) then
        raise exception 'that would make a circle of blockers' using errcode = '22023';
    end if;
    return new;
end $$;
drop trigger if exists pm_link_no_cycle on public.pm_link;
create trigger pm_link_no_cycle before insert or update on public.pm_link
    for each row execute function public.pm_link_no_cycle();

-- -----------------------------------------------------------------------------
-- FR-DLV-6: a "review by" date is a promise owed to you by the reviewer
-- -----------------------------------------------------------------------------
create or replace function public.pm_deliverable_review_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_tz   text;
    v_name text;
    v_due  timestamptz;
begin
    select coalesce(time_zone, 'Asia/Kolkata') into v_tz from pm_profile where owner = new.owner;
    v_tz := coalesce(v_tz, 'Asia/Kolkata');
    if not exists (select 1 from pm_deliverable d where d.id = new.deliverable_id and d.owner = new.owner) then
        raise exception 'deliverable does not belong to this user' using errcode = '42501';
    end if;
    if not exists (select 1 from pm_person p where p.id = new.person_id and p.owner = new.owner) then
        raise exception 'person does not belong to this user' using errcode = '42501';
    end if;
    if new.status <> 'pending' and (tg_op = 'INSERT' or old.status = 'pending') then
        new.decided_on := coalesce(new.decided_on, (now() at time zone v_tz)::date);
    elsif new.status = 'pending' then
        new.decided_on := null;
    end if;
    v_due := case when new.review_by is null then null else (new.review_by + time '23:59') at time zone v_tz end;

    if new.commitment_id is null and new.review_by is not null and new.status = 'pending' and new.deleted_at is null then
        select name into v_name from pm_deliverable where id = new.deliverable_id;
        new.commitment_id := gen_random_uuid();
        insert into pm_commitment (id, owner, space_id, direction, person_id, what, due_at, source_type, source_ref)
        select new.commitment_id, new.owner, d.space_id, 'owed', new.person_id, 'Review: ' || v_name, v_due, 'link', new.deliverable_id::text
        from pm_deliverable d where d.id = new.deliverable_id;
    elsif new.commitment_id is not null and tg_op = 'UPDATE' then
        if new.status <> 'pending' or new.deleted_at is not null then
            update pm_commitment set status = case when new.deleted_at is not null then 'cancelled' else 'kept' end
            where id = new.commitment_id and status in ('open','at_risk','renegotiated');
        elsif new.review_by is distinct from old.review_by and v_due is not null then
            update pm_commitment set due_at = v_due where id = new.commitment_id and status in ('open','at_risk','renegotiated');
        end if;
    end if;
    return new;
end $$;
drop trigger if exists pm_deliverable_review_before on public.pm_deliverable_review;
create trigger pm_deliverable_review_before before insert or update on public.pm_deliverable_review
    for each row execute function public.pm_deliverable_review_before();

-- FR-DLV-7: the deliverable shows its newest version
create or replace function public.pm_deliverable_version_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    update pm_deliverable d set version = coalesce((
        select max(v.version) from pm_deliverable_version v where v.deliverable_id = new.deliverable_id and v.deleted_at is null), 1)
    where d.id = new.deliverable_id and d.owner = new.owner;
    return null;
end $$;
drop trigger if exists pm_deliverable_version_after on public.pm_deliverable_version;
create trigger pm_deliverable_version_after after insert or update on public.pm_deliverable_version
    for each row execute function public.pm_deliverable_version_after();

-- attachments may only point at the owner's own folder
create or replace function public.pm_attachment_before()
returns trigger language plpgsql as $$
begin
    if new.path not like new.owner::text || '/%' then
        raise exception 'attachment path must start with the owner id' using errcode = '42501';
    end if;
    return new;
end $$;
drop trigger if exists pm_attachment_before on public.pm_attachment;
create trigger pm_attachment_before before insert or update on public.pm_attachment
    for each row execute function public.pm_attachment_before();

-- -----------------------------------------------------------------------------
-- FR-PLN-5: routines create their checklist as tasks on each occurrence date
-- -----------------------------------------------------------------------------
create or replace function public.pm_run_routines(p_owner uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare
    r     record;
    v_tz  text;
    v_today date;
    v_next date;
    v_item jsonb;
    v_status uuid;
    n int := 0;
    v_guard int;
begin
    perform set_config('pm.actor', 'rule', true);
    for r in
        select ro.* from pm_routine ro
        where ro.active and ro.deleted_at is null and (p_owner is null or ro.owner = p_owner)
        for update skip locked
    loop
        select coalesce(time_zone, 'Asia/Kolkata') into v_tz from pm_profile where owner = r.owner;
        v_tz := coalesce(v_tz, 'Asia/Kolkata');
        v_today := (now() at time zone v_tz)::date;
        if r.next_on > v_today then continue; end if;

        -- one checklist for the latest occurrence that has come; missed ones are skipped
        v_next := r.next_on;
        v_guard := 0;
        loop
            exit when v_guard > 1000;
            v_guard := v_guard + 1;
            declare v_after date := (pm_next_due(r.rule, (v_next + time '12:00') at time zone v_tz, null, v_tz) at time zone v_tz)::date;
            begin
                exit when v_after is null or v_after > v_today;
                v_next := v_after;
            end;
        end loop;

        for v_item in select value from jsonb_array_elements(r.items) loop
            continue when coalesce(trim(v_item ->> 'title'), '') = '';
            v_status := case when r.space_id is null then null else pm_status_for(r.space_id, 'todo') end;
            insert into pm_task (owner, space_id, title, notes, category, status_id, priority, due_at, due_has_time,
                                 estimate_min, source_type, source_label, routine_id, rank)
            values (r.owner, r.space_id, v_item ->> 'title', nullif(v_item ->> 'notes', ''), 'todo', v_status,
                    coalesce(nullif(v_item ->> 'priority', ''), 'P2'),
                    ((v_next + coalesce((v_item ->> 'offset_days')::int, 0)) + time '23:59') at time zone v_tz, false,
                    nullif(v_item ->> 'estimate_min', '')::int, 'routine', r.name, r.id, 'a');
            n := n + 1;
        end loop;

        update pm_routine set last_run_on = v_next,
            next_on = coalesce((pm_next_due(r.rule, (v_next + time '12:00') at time zone v_tz, null, v_tz) at time zone v_tz)::date, v_next + 1),
            active = pm_next_due(r.rule, (v_next + time '12:00') at time zone v_tz, null, v_tz) is not null
        where id = r.id;
    end loop;
    perform set_config('pm.actor', '', true);
    if n > 0 and p_owner is null then insert into pm_job_run (job, ended_at, rows) values ('run_routines', now(), n); end if;
    return n;
end $$;
revoke execute on function public.pm_run_routines(uuid) from public, anon, authenticated;

-- the signed-in user's own routines, run when the app opens
create or replace function public.pm_run_my_routines()
returns int language plpgsql security definer set search_path = public as $$
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    return pm_run_routines(auth.uid());
end $$;
revoke execute on function public.pm_run_my_routines() from public, anon;
grant execute on function public.pm_run_my_routines() to authenticated;

-- -----------------------------------------------------------------------------
-- FR-NTF-2 briefs and FR-MTG-4 meeting prompts, collected every minute.
-- A brief with nothing to say is not created. The reminders function sends
-- them and holds them during quiet hours.
-- -----------------------------------------------------------------------------
create or replace function public.pm_brief_counts(p_owner uuid, p_tz text)
returns jsonb language sql stable security definer set search_path = public as $$
    with today as (select (now() at time zone p_tz)::date as d)
    select jsonb_build_object(
        'focus',    (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.focus_on = today.d and t.category not in ('done','dropped')),
        'due',      (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category not in ('done','dropped') and (t.due_at at time zone p_tz)::date = today.d),
        'overdue',  (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category not in ('done','dropped') and (t.due_at at time zone p_tz)::date < today.d),
        'chase',    (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category = 'waiting' and t.chase_on <= today.d)
                  + (select count(*) from pm_commitment c, today where c.owner = p_owner and c.deleted_at is null
                     and c.direction = 'owed' and c.status in ('open','at_risk','renegotiated') and (c.due_at at time zone p_tz)::date <= today.d),
        'owe',      (select count(*) from pm_commitment c, today where c.owner = p_owner and c.deleted_at is null
                     and c.direction = 'owe' and c.status in ('open','at_risk','renegotiated') and (c.due_at at time zone p_tz)::date <= today.d + 1),
        'done',     (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category = 'done' and (t.done_at at time zone p_tz)::date = today.d),
        'open_focus', (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.focus_on = today.d and t.category not in ('done','dropped')),
        'tomorrow', (select count(*) from pm_task t, today where t.owner = p_owner and t.deleted_at is null
                     and t.category not in ('done','dropped') and (t.due_at at time zone p_tz)::date = today.d + 1),
        'assumptions', (select count(*) from pm_raid_item r, today where r.owner = p_owner and r.deleted_at is null
                     and r.kind = 'assumption' and r.status not in ('validated','invalid','closed') and r.validate_by < today.d)
    )
$$;
revoke execute on function public.pm_brief_counts(uuid, text) from public, anon, authenticated;

create or replace function public.pm_collect_briefs()
returns int language plpgsql security definer set search_path = public as $$
declare
    p       record;
    v_tz    text;
    v_local timestamp;
    v_day   date;
    v_at    timestamptz;
    v_c     jsonb;
    v_parts text[];
    n int := 0; c int;
begin
    for p in select * from pm_profile loop
        v_tz := coalesce(p.time_zone, 'Asia/Kolkata');
        v_local := now() at time zone v_tz;

        -- today's slot, and yesterday's for a brief whose window runs past midnight
        foreach v_day in array array[v_local::date - 1, v_local::date] loop
            -- morning brief
            if coalesce((p.briefs -> 'morning' ->> 'on')::boolean, true) then
                v_at := (v_day + coalesce(p.briefs -> 'morning' ->> 'at', '09:00')::time) at time zone v_tz;
                if now() >= v_at and now() < v_at + interval '2 hours' then
                    v_c := pm_brief_counts(p.owner, v_tz);
                    v_parts := array_remove(array[
                        case when (v_c ->> 'focus')::int > 0 then (v_c ->> 'focus') || ' in Focus' end,
                        case when (v_c ->> 'due')::int > 0 then (v_c ->> 'due') || ' due today' end,
                        case when (v_c ->> 'overdue')::int > 0 then (v_c ->> 'overdue') || ' overdue' end,
                        case when (v_c ->> 'chase')::int > 0 then (v_c ->> 'chase') || ' to chase' end,
                        case when (v_c ->> 'owe')::int > 0 then (v_c ->> 'owe') || ' promises due by tomorrow' end,
                        case when (v_c ->> 'assumptions')::int > 0 then (v_c ->> 'assumptions') || ' assumptions to check' end], null);
                    if cardinality(v_parts) > 0 then
                        insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at, url)
                        values (p.owner, 'brief_morning', 'Good morning', array_to_string(v_parts, ', ') || '.', 'profile', p.owner, v_at, '/')
                        on conflict do nothing;
                        get diagnostics c = row_count; n := n + c;
                    end if;
                end if;
            end if;

            -- evening wrap-up
            if coalesce((p.briefs -> 'evening' ->> 'on')::boolean, true) then
                v_at := (v_day + coalesce(p.briefs -> 'evening' ->> 'at', '18:30')::time) at time zone v_tz;
                if now() >= v_at and now() < v_at + interval '2 hours' then
                    v_c := pm_brief_counts(p.owner, v_tz);
                    v_parts := array_remove(array[
                        case when (v_c ->> 'done')::int > 0 then (v_c ->> 'done') || ' done today' end,
                        case when (v_c ->> 'open_focus')::int > 0 then (v_c ->> 'open_focus') || ' Focus items still open' end,
                        case when (v_c ->> 'tomorrow')::int > 0 then (v_c ->> 'tomorrow') || ' due tomorrow' end], null);
                    if cardinality(v_parts) > 0 then
                        insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at, url)
                        values (p.owner, 'brief_evening', 'Wrap up the day', array_to_string(v_parts, ', ') || '.', 'profile', p.owner, v_at, '/')
                        on conflict do nothing;
                        get diagnostics c = row_count; n := n + c;
                    end if;
                end if;
            end if;

            -- weekly review reminder
            if coalesce((p.briefs -> 'weekly' ->> 'on')::boolean, true)
               and extract(dow from v_day)::int = coalesce((p.briefs -> 'weekly' ->> 'day')::int, 0) then
                v_at := (v_day + coalesce(p.briefs -> 'weekly' ->> 'at', '18:00')::time) at time zone v_tz;
                if now() >= v_at and now() < v_at + interval '2 hours' then
                    insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at, url)
                    values (p.owner, 'brief_weekly', 'Weekly review', 'About 15 minutes: empty the Inbox, check projects, plan the week.',
                            'profile', p.owner, v_at, '/review')
                    on conflict do nothing;
                    get diagnostics c = row_count; n := n + c;
                end if;
            end if;
        end loop;

        -- meeting prep, 30 minutes before
        if coalesce((p.meeting_prompts ->> 'prep')::boolean, true) then
            insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at, url)
            select e.owner, 'meeting_prep', 'Prep: ' || e.title,
                   'Starts at ' || to_char(e.starts_at at time zone v_tz, 'HH24:MI') || '. Open the prep view.',
                   'calendar_event', e.id, e.starts_at - interval '30 minutes', '/prep?event=' || e.id
            from pm_calendar_event e
            where e.owner = p.owner and e.deleted_at is null and not e.all_day and e.prep_prompt
              and now() >= e.starts_at - interval '30 minutes' and now() < e.starts_at
            on conflict do nothing;
            get diagnostics c = row_count; n := n + c;
        end if;

        -- "anything agreed?" after a meeting with no note
        if coalesce((p.meeting_prompts ->> 'agreed')::boolean, true) then
            insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at, url)
            select e.owner, 'meeting_agreed', 'Anything agreed? ' || e.title,
                   'Capture actions and promises while they are fresh.',
                   'calendar_event', e.id, e.ends_at, '/notes?event=' || e.id
            from pm_calendar_event e
            where e.owner = p.owner and e.deleted_at is null and not e.all_day and e.agreed_prompt
              and now() >= e.ends_at and now() < e.ends_at + interval '3 hours'
              and not exists (select 1 from pm_note nt where nt.calendar_event_id = e.id and nt.deleted_at is null)
            on conflict do nothing;
            get diagnostics c = row_count; n := n + c;
        end if;
    end loop;
    if n > 0 then insert into pm_job_run (job, ended_at, rows) values ('collect_briefs', now(), n); end if;
    return n;
end $$;
revoke execute on function public.pm_collect_briefs() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- FR-SYN-9: TaskMind's maybes. The decision is recorded in review_items and
-- carried out by the phone at its next sync, as TaskMind's own web page does.
-- Works only once TaskMind's schema (v2 or later) is in this project.
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_maybes()
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare v jsonb;
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if to_regclass('public.review_items') is null
       or not exists (select 1 from information_schema.columns where table_schema = 'public'
                      and table_name = 'review_items' and column_name = 'web_decision') then
        return '[]'::jsonb;
    end if;
    execute $q$
        select coalesce(jsonb_agg(jsonb_build_object(
                   'id', r.id, 'title', r.title, 'notes', r.notes, 'due_at', r.due_at, 'priority', r.priority,
                   'evidence', r.evidence, 'confidence', r.confidence, 'reasoning', r.reasoning,
                   'source_type', r.source_type, 'source_label', r.source_label, 'occurred_at', r.occurred_at)
               order by r.created_at desc), '[]'::jsonb)
        from public.review_items r
        where r.owner = auth.uid() and upper(r.state) = 'PENDING' and r.web_decision is null
    $q$ into v;
    return v;
end $$;

-- security definer to write the sync log; the update itself is limited to the caller's rows
create or replace function public.pm_tm_decide(p_id text, p_decision text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if p_decision not in ('APPROVED','REJECTED') then
        raise exception 'decision must be APPROVED or REJECTED' using errcode = '22023';
    end if;
    if to_regclass('public.review_items') is null then
        raise exception 'TaskMind is not set up in this project' using errcode = 'P0002';
    end if;
    execute 'update public.review_items set web_decision = $1, web_decided_at = now()
             where id = $2 and owner = auth.uid() and web_decision is null'
       using p_decision, p_id;
    get diagnostics n = row_count;
    if n > 0 then
        perform pm_tm_log(auth.uid(), 'out', null, p_id, 'maybe_' || lower(p_decision),
                          'Decided here; the phone applies it at its next sync');
    end if;
    return n > 0;
end $$;

revoke execute on function public.pm_tm_maybes() from public, anon;
revoke execute on function public.pm_tm_decide(text, text) from public, anon;
grant execute on function public.pm_tm_maybes() to authenticated;
grant execute on function public.pm_tm_decide(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- FR-DAT-5: private storage bucket, one folder per owner (Supabase Storage)
-- -----------------------------------------------------------------------------
do $$
begin
    if to_regclass('storage.buckets') is not null then
        insert into storage.buckets (id, name, public, file_size_limit)
        values ('pm-attachments', 'pm-attachments', false, 26214400)
        on conflict (id) do update set public = false, file_size_limit = 26214400;

        drop policy if exists pm_attachments_read on storage.objects;
        drop policy if exists pm_attachments_insert on storage.objects;
        drop policy if exists pm_attachments_delete on storage.objects;
        create policy pm_attachments_read on storage.objects for select to authenticated
            using (bucket_id = 'pm-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
        create policy pm_attachments_insert on storage.objects for insert to authenticated
            with check (bucket_id = 'pm-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
        create policy pm_attachments_delete on storage.objects for delete to authenticated
            using (bucket_id = 'pm-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
    end if;
end $$;

-- -----------------------------------------------------------------------------
-- Realtime and schedules
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        foreach t in array array['pm_custom_field','pm_routine','pm_deliverable_review','pm_deliverable_version',
                                 'pm_weekly_plan','pm_calendar_event','pm_attachment','pm_ai_suggestion'] loop
            if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                           and schemaname = 'public' and tablename = t) then
                execute format('alter publication supabase_realtime add table public.%I', t);
            end if;
        end loop;
    end if;
    if exists (select 1 from pg_available_extensions where name = 'pg_cron')
       and exists (select 1 from pg_extension where extname = 'pg_cron') then
        perform cron.schedule('pm-collect-briefs', '* * * * *', 'select public.pm_collect_briefs()');
        perform cron.schedule('pm-run-routines', '5 * * * *', 'select public.pm_run_routines()');
    end if;
end $$;
