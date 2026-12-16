-- =============================================================================
-- PM Workspace - Release 3
-- =============================================================================
--
-- Shape Up cycles and bets, OKRs (FR-MTH-11); scheduled report drafts
-- (FR-RPT-12); link previews (FR-INT-1); email and Slack capture into the
-- Inbox (FR-INT-2); personal access tokens, a REST API and webhooks
-- (FR-INT-3); and TaskMind matters written from here.
--
-- Run after 20261215000100..600. Safe to run twice. Like the R2 file, it
-- redefines a few functions from earlier files (entity maps, trash purge,
-- default workflows, the TaskMind push), so if an earlier file is ever run
-- again, run this one after it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Shape Up: a methodology, cycles (sprints of kind 'cycle') and bets
-- -----------------------------------------------------------------------------
alter table public.pm_space drop constraint if exists pm_space_methodology_check;
alter table public.pm_space add constraint pm_space_methodology_check
    check (methodology in ('scrum','kanban','scrumban','waterfall','shapeup','custom'));

alter table public.pm_sprint add column if not exists kind text not null default 'sprint';
alter table public.pm_sprint drop constraint if exists pm_sprint_kind_check;
alter table public.pm_sprint add constraint pm_sprint_kind_check check (kind in ('sprint','cycle','cooldown'));

create table if not exists public.pm_bet (
    id             uuid primary key default gen_random_uuid(),
    owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id       uuid not null references public.pm_space (id) on delete cascade,
    cycle_id       uuid references public.pm_sprint (id) on delete set null,
    title          text not null check (length(title) between 1 and 200),
    problem        text,
    solution       text,
    rabbit_holes   text,
    no_gos         text,
    appetite_weeks int not null default 6 check (appetite_weeks between 1 and 6),
    status         text not null default 'shaped' check (status in ('shaped','bet','building','shipped','dropped')),
    hill           int not null default 0 check (hill between 0 and 100),   -- 0-50 figuring out, 50-100 making it happen
    rank           text not null default 'a0',
    breaker_note   text,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    deleted_at     timestamptz,
    row_version    int not null default 1
);
create index if not exists pm_bet_space on public.pm_bet (owner, space_id, cycle_id);

-- -----------------------------------------------------------------------------
-- OKRs: objectives with key results; a key result measures linked tasks or a number
-- -----------------------------------------------------------------------------
create table if not exists public.pm_objective (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id     uuid references public.pm_space (id) on delete cascade,     -- null: across everything
    title        text not null check (length(title) between 1 and 300),
    why          text,
    period_start date not null,
    period_end   date not null,
    status       text not null default 'active' check (status in ('draft','active','closed')),
    score        numeric check (score is null or score between 0 and 1),     -- set when closed
    rank         text not null default 'a0',
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    deleted_at   timestamptz,
    row_version  int not null default 1,
    check (period_end >= period_start)
);

create table if not exists public.pm_key_result (
    id            uuid primary key default gen_random_uuid(),
    owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
    objective_id  uuid not null references public.pm_objective (id) on delete cascade,
    title         text not null check (length(title) between 1 and 300),
    measure       text not null default 'tasks' check (measure in ('tasks','number')),
    start_value   numeric not null default 0,
    target_value  numeric,
    current_value numeric,
    unit          text,
    rank          text not null default 'a0',
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now(),
    deleted_at    timestamptz,
    row_version   int not null default 1
);
create index if not exists pm_key_result_objective on public.pm_key_result (objective_id);

alter table public.pm_task add column if not exists bet_id uuid references public.pm_bet (id) on delete set null;
alter table public.pm_task add column if not exists key_result_id uuid references public.pm_key_result (id) on delete set null;
create index if not exists pm_task_bet on public.pm_task (bet_id) where bet_id is not null;
create index if not exists pm_task_kr on public.pm_task (key_result_id) where key_result_id is not null;

-- -----------------------------------------------------------------------------
-- FR-RPT-12: report schedules and the drafts they prepare
-- schedule: {"on":true,"freq":"weekly","day":5,"at":"15:00","period":"this_week"}
--           freq monthly uses "dom" (1-28) instead of "day"
-- -----------------------------------------------------------------------------
alter table public.pm_report_template add column if not exists schedule jsonb;

create table if not exists public.pm_report_draft (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null references auth.users (id) on delete cascade,
    template_id  uuid not null references public.pm_report_template (id) on delete cascade,
    name         text not null,
    preset       text not null,
    as_of_day    date not null,
    content_md   text,
    built_at     timestamptz,
    reviewed_at  timestamptz,
    created_at   timestamptz not null default now(),
    unique (template_id, as_of_day)
);
create index if not exists pm_report_draft_owner on public.pm_report_draft (owner, created_at desc);

-- -----------------------------------------------------------------------------
-- FR-INT-1, FR-INT-2: integrations (secrets in Vault), link previews, inbound capture
-- -----------------------------------------------------------------------------
create table if not exists public.pm_integration (
    owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind            text not null check (kind in ('github','linear','jira','slack')),
    config          jsonb not null default '{}',   -- non-secret: jira site and email
    vault_secret_id uuid,
    secret_last4    text,
    updated_at      timestamptz not null default now(),
    primary key (owner, kind)
);

create table if not exists public.pm_link_preview (
    owner       uuid not null references auth.users (id) on delete cascade,
    url         text not null,
    provider    text not null,
    title       text,
    state       text,                -- open, closed, merged, In Progress ...
    detail      text,
    ok          boolean not null default false,
    error       text,
    fetched_at  timestamptz not null default now(),
    primary key (owner, url)
);

alter table public.pm_profile add column if not exists inbound_token text;
alter table public.pm_profile add column if not exists inbound_senders text[] not null default '{}';
create unique index if not exists pm_profile_inbound_token on public.pm_profile (inbound_token) where inbound_token is not null;

alter table public.pm_inbox_item add column if not exists source_url text;
alter table public.pm_inbox_item drop constraint if exists pm_inbox_item_source_check;
alter table public.pm_inbox_item add constraint pm_inbox_item_source_check
    check (source in ('quick','share','email','import','taskmind','brain_dump','system','slack','api'));
create index if not exists pm_inbox_item_ref on public.pm_inbox_item (owner, source, source_ref) where source_ref is not null;

create table if not exists public.pm_inbound_log (
    id          bigint generated always as identity primary key,
    owner       uuid not null references auth.users (id) on delete cascade,
    kind        text not null check (kind in ('email','slack')),
    sender      text,
    accepted    boolean not null,
    reason      text,
    inbox_id    uuid,
    created_at  timestamptz not null default now()
);
create index if not exists pm_inbound_log_owner on public.pm_inbound_log (owner, created_at desc);

-- -----------------------------------------------------------------------------
-- FR-INT-3: personal access tokens, the API call log, webhooks
-- -----------------------------------------------------------------------------
create table if not exists public.pm_api_token (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name         text not null check (length(name) between 1 and 80),
    prefix       text not null,                         -- first characters, to recognise it
    token_hash   text not null unique,                  -- sha256 hex; the token itself is never stored
    scopes       text[] not null check (scopes <@ array['read','write'] and cardinality(scopes) > 0),
    expires_at   timestamptz,
    revoked_at   timestamptz,
    last_used_at timestamptz,
    created_at   timestamptz not null default now()
);

create table if not exists public.pm_api_call (
    id         bigint generated always as identity primary key,
    owner      uuid not null references auth.users (id) on delete cascade,
    token_id   uuid references public.pm_api_token (id) on delete cascade,
    method     text not null,
    path       text not null,
    status     int,
    at         timestamptz not null default now()
);
create index if not exists pm_api_call_token_at on public.pm_api_call (token_id, at desc);
create index if not exists pm_api_call_owner_at on public.pm_api_call (owner, at desc);

create table if not exists public.pm_webhook (
    id            uuid primary key default gen_random_uuid(),
    owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name          text not null check (length(name) between 1 and 80),
    url           text not null check (url ~ '^https://'),
    events        text[] not null default array['task.*'],
    secret        text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
    active        boolean not null default true,
    failures      int not null default 0,
    last_status   int,
    last_error    text,
    last_sent_at  timestamptz,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);

create table if not exists public.pm_webhook_delivery (
    id           bigint generated always as identity primary key,
    owner        uuid not null references auth.users (id) on delete cascade,
    webhook_id   uuid not null references public.pm_webhook (id) on delete cascade,
    event        text not null,
    payload      jsonb not null,
    state        text not null default 'pending' check (state in ('pending','sending','sent','failed')),
    attempts     int not null default 0,
    next_at      timestamptz not null default now(),
    status_code  int,
    error        text,
    sent_at      timestamptz,
    created_at   timestamptz not null default now()
);
create index if not exists pm_webhook_delivery_due on public.pm_webhook_delivery (next_at) where state = 'pending';
create index if not exists pm_webhook_delivery_hook on public.pm_webhook_delivery (webhook_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Row-level security, triggers
-- -----------------------------------------------------------------------------
do $$
declare
    t text;
    full_access text[] := array['pm_bet','pm_objective','pm_key_result'];
    read_only   text[] := array['pm_report_draft','pm_integration','pm_link_preview','pm_inbound_log',
                                'pm_api_token','pm_api_call','pm_webhook','pm_webhook_delivery'];
begin
    foreach t in array full_access || read_only loop
        execute format('alter table public.%I enable row level security', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_read', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_update', t);
        execute format('revoke all on public.%I from anon', t);
    end loop;
    foreach t in array full_access loop
        execute format('create policy %I on public.%I for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t || '_owner_all', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
        execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
        execute format('create trigger %I before update on public.%I for each row execute function public.pm_touch()', t || '_touch', t);
        execute format('drop trigger if exists %I on public.%I', t || '_history', t);
        execute format('create trigger %I after insert or update on public.%I for each row execute function public.pm_history_trg()', t || '_history', t);
    end loop;
    foreach t in array array['pm_bet','pm_objective'] loop
        execute format('drop trigger if exists %I on public.%I', t || '_space_owner', t);
        execute format('create trigger %I before insert or update of space_id on public.%I for each row execute function public.pm_check_space_owner()', t || '_space_owner', t);
    end loop;
    -- Everything else is written by functions below; you read it, and change the few columns granted here.
    foreach t in array read_only loop
        execute format('create policy %I on public.%I for select to authenticated using (owner = auth.uid())', t || '_owner_read', t);
        execute format('revoke insert, update, delete on public.%I from authenticated', t);
        execute format('grant select on public.%I to authenticated', t);
    end loop;
    create policy pm_report_draft_owner_update on public.pm_report_draft for update to authenticated
        using (owner = auth.uid()) with check (owner = auth.uid());
    grant update (content_md, built_at, reviewed_at) on public.pm_report_draft to authenticated;
end $$;
-- the hash is not the token, but there is no reason for the browser to read it
revoke select on public.pm_api_token from authenticated;
grant select (id, owner, name, prefix, scopes, expires_at, revoked_at, last_used_at, created_at) on public.pm_api_token to authenticated;

-- a bet's cycle, a key result's objective and a task's bet or key result must be your own
create or replace function public.pm_r3_refs_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare v jsonb := to_jsonb(new);
begin
    if v ? 'cycle_id' and v ->> 'cycle_id' is not null
       and not exists (select 1 from pm_sprint s where s.id = (v ->> 'cycle_id')::uuid and s.owner = new.owner) then
        raise exception 'cycle does not belong to this user' using errcode = '42501';
    end if;
    if v ? 'objective_id'
       and not exists (select 1 from pm_objective o where o.id = (v ->> 'objective_id')::uuid and o.owner = new.owner) then
        raise exception 'objective does not belong to this user' using errcode = '42501';
    end if;
    if v ? 'bet_id' and v ->> 'bet_id' is not null
       and not exists (select 1 from pm_bet b where b.id = (v ->> 'bet_id')::uuid and b.owner = new.owner) then
        raise exception 'bet does not belong to this user' using errcode = '42501';
    end if;
    if v ? 'key_result_id' and v ->> 'key_result_id' is not null
       and not exists (select 1 from pm_key_result k where k.id = (v ->> 'key_result_id')::uuid and k.owner = new.owner) then
        raise exception 'key result does not belong to this user' using errcode = '42501';
    end if;
    return new;
end $$;
drop trigger if exists pm_bet_refs on public.pm_bet;
create trigger pm_bet_refs before insert or update of cycle_id on public.pm_bet
    for each row execute function public.pm_r3_refs_owner();
drop trigger if exists pm_key_result_refs on public.pm_key_result;
create trigger pm_key_result_refs before insert or update of objective_id on public.pm_key_result
    for each row execute function public.pm_r3_refs_owner();
drop trigger if exists pm_task_r3_refs on public.pm_task;
create trigger pm_task_r3_refs before insert or update of bet_id, key_result_id on public.pm_task
    for each row execute function public.pm_r3_refs_owner();

-- -----------------------------------------------------------------------------
-- FR-MTH-11: a cycle has a fixed end. Once it starts its end date cannot move,
-- and when it closes, bets that did not ship go back to shaping (the circuit
-- breaker) instead of rolling over.
-- -----------------------------------------------------------------------------
create or replace function public.pm_cycle_rules()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if new.kind <> 'cycle' then return new; end if;
    if tg_op = 'UPDATE' and old.status in ('active','closed') and new.end_on is distinct from old.end_on then
        raise exception 'a cycle has a fixed end: % cannot move once it has started', old.end_on using errcode = '22023';
    end if;
    if new.status = 'active' and (new.start_on is null or new.end_on is null) then
        raise exception 'a cycle needs a start and an end before it starts' using errcode = '22023';
    end if;
    return new;
end $$;
drop trigger if exists pm_cycle_rules on public.pm_sprint;
create trigger pm_cycle_rules before insert or update on public.pm_sprint
    for each row execute function public.pm_cycle_rules();

create or replace function public.pm_cycle_closed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if new.kind = 'cycle' and new.status = 'closed' and old.status <> 'closed' then
        update pm_bet set status = 'shaped', cycle_id = null,
                          breaker_note = 'Not shipped by the end of ' || new.name || ' (' || coalesce(new.end_on::text, '') || '). Reshape before betting again.'
        where cycle_id = new.id and owner = new.owner and status in ('bet','building') and deleted_at is null;
    end if;
    return null;
end $$;
drop trigger if exists pm_cycle_closed on public.pm_sprint;
create trigger pm_cycle_closed after update of status on public.pm_sprint
    for each row execute function public.pm_cycle_closed();

-- -----------------------------------------------------------------------------
-- Entity maps, trash, workflows (redefined to know the new tables)
-- -----------------------------------------------------------------------------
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
        when 'bet' then 'pm_bet' when 'objective' then 'pm_objective' when 'key_result' then 'pm_key_result'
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
        when 'pm_bet' then 'bet' when 'pm_objective' then 'objective' when 'pm_key_result' then 'key_result'
        else p_table end
$$;

create or replace function public.pm_purge_trash()
returns int language plpgsql security definer set search_path = public as $$
declare t text; n int := 0; c int;
begin
    foreach t in array array['pm_task','pm_commitment','pm_deliverable_review','pm_deliverable_version','pm_deliverable',
                             'pm_raid_item','pm_decision','pm_note','pm_status_update','pm_inbox_item','pm_project_person',
                             'pm_link','pm_bet','pm_key_result','pm_objective','pm_sprint','pm_phase','pm_saved_view',
                             'pm_report_template','pm_review','pm_custom_field','pm_routine','pm_weekly_plan',
                             'pm_calendar_source','pm_person','pm_workflow_status','pm_space'] loop
        execute format('delete from public.%I where deleted_at < now() - interval ''30 days''', t);
        get diagnostics c = row_count;
        n := n + c;
    end loop;
    delete from pm_calendar_event where ends_at < now() - interval '90 days';
    delete from pm_ai_suggestion where status <> 'pending' and decided_at < now() - interval '30 days';
    -- logs (NFR: calls and deliveries are kept 30 days, inbound 90)
    delete from pm_api_call where at < now() - interval '30 days';
    delete from pm_webhook_delivery where state in ('sent','failed') and created_at < now() - interval '30 days';
    delete from pm_inbound_log where created_at < now() - interval '90 days';
    delete from pm_link_preview where fetched_at < now() - interval '30 days';
    delete from pm_report_draft where reviewed_at < now() - interval '90 days';
    insert into pm_job_run (job, ended_at, rows) values ('purge_trash', now(), n);
    return n;
end $$;
revoke execute on function public.pm_purge_trash() from public, anon, authenticated;

create or replace function public.pm_default_statuses(p_methodology text)
returns table (name text, category text, wip int)
language sql immutable as $$
    select v.name, v.category, v.wip from (values
        ('scrum','To do','todo',null::int,1), ('scrum','In progress','doing',null,2), ('scrum','In review','doing',null,3),
        ('scrum','Blocked','waiting',null,4), ('scrum','Waiting','waiting',null,5), ('scrum','Done','done',null,6), ('scrum','Dropped','dropped',null,7),
        ('kanban','To do','todo',null,1), ('kanban','In progress','doing',3,2), ('kanban','Blocked','waiting',null,3),
        ('kanban','Waiting','waiting',null,4), ('kanban','Done','done',null,5), ('kanban','Dropped','dropped',null,6),
        ('scrumban','Backlog','todo',null,1), ('scrumban','Ready','todo',5,2), ('scrumban','In progress','doing',3,3),
        ('scrumban','Review','doing',2,4), ('scrumban','Blocked','waiting',null,5), ('scrumban','Done','done',null,6), ('scrumban','Dropped','dropped',null,7),
        ('waterfall','Not started','todo',null,1), ('waterfall','In progress','doing',null,2), ('waterfall','Blocked','waiting',null,3),
        ('waterfall','Waiting','waiting',null,4), ('waterfall','Done','done',null,5), ('waterfall','Dropped','dropped',null,6),
        ('shapeup','To do','todo',null,1), ('shapeup','Building','doing',null,2), ('shapeup','Blocked','waiting',null,3),
        ('shapeup','Done','done',null,4), ('shapeup','Cut','dropped',null,5),
        ('custom','To do','todo',null,1), ('custom','In progress','doing',null,2), ('custom','Blocked','waiting',null,3),
        ('custom','Waiting','waiting',null,4), ('custom','Done','done',null,5), ('custom','Dropped','dropped',null,6)
    ) v(m, name, category, wip, pos)
    where v.m = p_methodology
    order by pos
$$;

-- -----------------------------------------------------------------------------
-- OKR progress, for the API and reports (the browser computes the same in lib/okr.ts)
-- -----------------------------------------------------------------------------
create or replace function public.pm_kr_progress(p_kr uuid)
returns numeric language sql stable security invoker set search_path = public as $$
    select case k.measure
        when 'tasks' then (
            select case when count(*) filter (where t.category <> 'dropped') = 0 then 0
                        else round(count(*) filter (where t.category = 'done')::numeric
                                   / count(*) filter (where t.category <> 'dropped'), 3) end
            from pm_task t where t.key_result_id = k.id and t.deleted_at is null)
        else case when k.target_value is null or k.target_value = k.start_value then 0
                  else round(greatest(0, least(1, (coalesce(k.current_value, k.start_value) - k.start_value)
                                                   / (k.target_value - k.start_value))), 3) end
        end
    from pm_key_result k where k.id = p_kr
$$;
grant execute on function public.pm_kr_progress(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- FR-RPT-12: prepare drafts on schedule and announce them. Never sent anywhere.
-- -----------------------------------------------------------------------------
create or replace function public.pm_collect_report_drafts()
returns int language plpgsql security definer set search_path = public as $$
declare
    r       record;
    v_local timestamp;
    v_due   boolean;
    v_id    uuid;
    n       int := 0;
begin
    for r in
        select t.*, coalesce(p.time_zone, 'Asia/Kolkata') as tz
        from pm_report_template t join pm_profile p on p.owner = t.owner
        where t.deleted_at is null and coalesce((t.schedule ->> 'on')::boolean, false)
    loop
        v_local := now() at time zone r.tz;
        v_due := to_char(v_local, 'HH24:MI') >= coalesce(r.schedule ->> 'at', '15:00')
             and case coalesce(r.schedule ->> 'freq', 'weekly')
                    when 'daily'   then extract(isodow from v_local) < 6
                    when 'monthly' then extract(day from v_local) = coalesce((r.schedule ->> 'dom')::int, 1)
                    else extract(dow from v_local) = coalesce((r.schedule ->> 'day')::int, 5)
                 end;
        continue when not v_due;
        insert into pm_report_draft (owner, template_id, name, preset, as_of_day)
        values (r.owner, r.id, r.name, coalesce(r.schedule ->> 'period', r.relative_period, 'this_week'), v_local::date)
        on conflict (template_id, as_of_day) do nothing
        returning id into v_id;
        if v_id is not null then
            insert into pm_notification (owner, kind, title, body, entity_type, entity_id, fire_at, url)
            values (r.owner, 'report_draft', 'Report draft ready: ' || r.name,
                    'Review it, then copy or export. Nothing has been sent.', 'report_draft', v_id, now(),
                    '/reports?draft=' || v_id)
            on conflict do nothing;
            n := n + 1;
        end if;
        v_id := null;
    end loop;
    if n > 0 then insert into pm_job_run (job, ended_at, rows) values ('report_drafts', now(), n); end if;
    return n;
end $$;
revoke execute on function public.pm_collect_report_drafts() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Integration secrets (Vault), like the AI key
-- -----------------------------------------------------------------------------
create or replace function public.pm_set_integration(p_kind text, p_secret text, p_config jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare
    v_uid    uuid := auth.uid();
    v_row    pm_integration;
    v_secret uuid;
    v_name   text;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if p_kind not in ('github','linear','jira','slack') then raise exception 'unknown integration %', p_kind using errcode = '22023'; end if;
    select * into v_row from pm_integration where owner = v_uid and kind = p_kind;
    v_secret := v_row.vault_secret_id;
    if p_secret is not null and length(trim(p_secret)) > 0 then
        v_name := 'pm_integration_' || p_kind || '_' || v_uid;
        if v_secret is not null then
            perform vault.update_secret(v_secret, trim(p_secret));
        else
            select id into v_secret from vault.secrets where name = v_name;
            if v_secret is not null then perform vault.update_secret(v_secret, trim(p_secret));
            else v_secret := vault.create_secret(trim(p_secret), v_name, 'PM Workspace ' || p_kind || ' credential');
            end if;
        end if;
    end if;
    insert into pm_integration (owner, kind, config, vault_secret_id, secret_last4, updated_at)
    values (v_uid, p_kind, coalesce(p_config, '{}'), v_secret,
            case when p_secret is not null and length(trim(p_secret)) > 0 then right(trim(p_secret), 4) else v_row.secret_last4 end, now())
    on conflict (owner, kind) do update set config = excluded.config, vault_secret_id = excluded.vault_secret_id,
        secret_last4 = excluded.secret_last4, updated_at = now();
end $$;
grant execute on function public.pm_set_integration(text, text, jsonb) to authenticated;

create or replace function public.pm_clear_integration(p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare v_secret uuid;
begin
    delete from pm_integration where owner = auth.uid() and kind = p_kind returning vault_secret_id into v_secret;
    if v_secret is not null then delete from vault.secrets where id = v_secret; end if;
end $$;
grant execute on function public.pm_clear_integration(text) to authenticated;

-- for Edge Functions only
create or replace function public.pm_integration_secret(p_owner uuid, p_kind text)
returns table (secret text, config jsonb)
language sql stable security definer set search_path = public as $$
    select d.decrypted_secret, i.config
    from pm_integration i left join vault.decrypted_secrets d on d.id = i.vault_secret_id
    where i.owner = p_owner and i.kind = p_kind
$$;
revoke execute on function public.pm_integration_secret(uuid, text) from public, anon, authenticated;

-- link previews are written by the link-preview function
create or replace function public.pm_save_link_preview(p_owner uuid, p_url text, p_provider text, p_title text,
                                                       p_state text, p_detail text, p_ok boolean, p_error text)
returns void language sql security definer set search_path = public as $$
    insert into pm_link_preview (owner, url, provider, title, state, detail, ok, error, fetched_at)
    values (p_owner, p_url, p_provider, left(p_title, 300), left(p_state, 60), left(p_detail, 300), p_ok, left(p_error, 300), now())
    on conflict (owner, url) do update set provider = excluded.provider, title = excluded.title, state = excluded.state,
        detail = excluded.detail, ok = excluded.ok, error = excluded.error, fetched_at = now()
$$;
revoke execute on function public.pm_save_link_preview(uuid, text, text, text, text, text, boolean, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- FR-INT-2: forward-to-inbox and the Slack shortcut
-- -----------------------------------------------------------------------------
create or replace function public.pm_rotate_inbound_token()
returns text language plpgsql security definer set search_path = public as $$
declare v_token text := replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 8);
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    update pm_profile set inbound_token = v_token where owner = auth.uid();
    return v_token;
end $$;
grant execute on function public.pm_rotate_inbound_token() to authenticated;

create or replace function public.pm_inbound_owner(p_token text)
returns uuid language sql stable security definer set search_path = public as $$
    select owner from pm_profile where inbound_token = p_token and length(p_token) >= 32
$$;
revoke execute on function public.pm_inbound_owner(text) from public, anon, authenticated;

-- Email: only from your own sign-in address or an address on the allow list.
create or replace function public.pm_inbound_add(p_token text, p_kind text, p_sender text, p_text text,
                                                 p_url text default null, p_ref text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_owner  uuid := pm_inbound_owner(p_token);
    v_sender text := lower(coalesce(substring(p_sender from '<([^>]+)>'), trim(p_sender), ''));
    v_ok     boolean;
    v_id     uuid;
    v_text   text := left(trim(coalesce(p_text, '')), 5000);
begin
    if v_owner is null then return jsonb_build_object('ok', false, 'reason', 'unknown address'); end if;
    if p_kind not in ('email','slack') then return jsonb_build_object('ok', false, 'reason', 'unknown kind'); end if;
    if p_kind = 'email' then
        select v_sender = lower(u.email) or v_sender = any (select lower(s) from unnest(p.inbound_senders) s)
        into v_ok from pm_profile p join auth.users u on u.id = p.owner where p.owner = v_owner;
        if not coalesce(v_ok, false) then
            insert into pm_inbound_log (owner, kind, sender, accepted, reason) values (v_owner, p_kind, v_sender, false, 'sender not on the allow list');
            return jsonb_build_object('ok', false, 'reason', 'sender not allowed');
        end if;
    end if;
    if length(v_text) = 0 then
        insert into pm_inbound_log (owner, kind, sender, accepted, reason) values (v_owner, p_kind, v_sender, false, 'empty');
        return jsonb_build_object('ok', false, 'reason', 'empty');
    end if;
    if p_ref is not null then
        select id into v_id from pm_inbox_item where owner = v_owner and source = p_kind and source_ref = p_ref;
        if v_id is not null then return jsonb_build_object('ok', true, 'id', v_id, 'duplicate', true); end if;
    end if;
    perform set_config('pm.actor', 'rule', true);
    insert into pm_inbox_item (owner, text, source, source_ref, source_url)
    values (v_owner, v_text, p_kind, p_ref, p_url) returning id into v_id;
    insert into pm_inbound_log (owner, kind, sender, accepted, inbox_id) values (v_owner, p_kind, v_sender, true, v_id);
    return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.pm_inbound_add(text, text, text, text, text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- FR-INT-3: personal access tokens. Shown once, stored as a sha256 hash.
-- -----------------------------------------------------------------------------
create or replace function public.pm_create_api_token(p_name text, p_scopes text[], p_days int default 90)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_token text := 'pmw_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    v_id    uuid;
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if (select count(*) from pm_api_token where owner = auth.uid() and revoked_at is null) >= 20 then
        raise exception 'at most 20 live tokens; revoke one first' using errcode = '22023';
    end if;
    insert into pm_api_token (owner, name, prefix, token_hash, scopes, expires_at)
    values (auth.uid(), trim(p_name), left(v_token, 12), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
            (select array_agg(distinct s order by s) from unnest(p_scopes) s),
            case when p_days is null or p_days <= 0 then null else now() + make_interval(days => least(p_days, 366)) end)
    returning id into v_id;
    return jsonb_build_object('id', v_id, 'token', v_token);
end $$;
grant execute on function public.pm_create_api_token(text, text[], int) to authenticated;

create or replace function public.pm_revoke_api_token(p_id uuid)
returns void language sql security definer set search_path = public as $$
    update pm_api_token set revoked_at = now() where id = p_id and owner = auth.uid() and revoked_at is null
$$;
grant execute on function public.pm_revoke_api_token(uuid) to authenticated;

-- For the api function: check a token, rate-limit it (120 calls a minute) and log the call.
create or replace function public.pm_api_begin(p_hash text, p_method text, p_path text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_tok  pm_api_token;
    v_call bigint;
begin
    select * into v_tok from pm_api_token where token_hash = p_hash;
    if v_tok.id is null or v_tok.revoked_at is not null or (v_tok.expires_at is not null and v_tok.expires_at < now()) then
        return jsonb_build_object('error', 'invalid_token');
    end if;
    if (select count(*) from pm_api_call where token_id = v_tok.id and at > now() - interval '1 minute') >= 120 then
        insert into pm_api_call (owner, token_id, method, path, status) values (v_tok.owner, v_tok.id, p_method, left(p_path, 300), 429);
        return jsonb_build_object('error', 'rate_limited');
    end if;
    insert into pm_api_call (owner, token_id, method, path) values (v_tok.owner, v_tok.id, p_method, left(p_path, 300))
    returning id into v_call;
    update pm_api_token set last_used_at = now() where id = v_tok.id;
    return jsonb_build_object('owner', v_tok.owner, 'scopes', to_jsonb(v_tok.scopes), 'token_id', v_tok.id, 'call_id', v_call);
end $$;
revoke execute on function public.pm_api_begin(text, text, text) from public, anon, authenticated;

create or replace function public.pm_api_end(p_call bigint, p_status int)
returns void language sql security definer set search_path = public as $$
    update pm_api_call set status = p_status where id = p_call
$$;
revoke execute on function public.pm_api_end(bigint, int) from public, anon, authenticated;

-- Writes through the one door, as the token's owner. Only tasks, commitments
-- and inbox items, and only rows that owner already has.
create or replace function public.pm_api_apply(p_owner uuid, p_ops jsonb, p_label text default 'API')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_op    jsonb;
    v_table text;
    v_res   jsonb;
begin
    if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 or jsonb_array_length(p_ops) > 50 then
        raise exception 'send 1 to 50 operations' using errcode = '22023';
    end if;
    for v_op in select value from jsonb_array_elements(p_ops) loop
        if v_op ->> 'entity' not in ('task','commitment','inbox') then
            raise exception 'the API writes tasks, commitments and inbox items only' using errcode = '22023';
        end if;
        if v_op ->> 'op' not in ('create','update','delete','restore') then
            raise exception 'unknown op %', v_op ->> 'op' using errcode = '22023';
        end if;
        if v_op ->> 'op' <> 'create' then
            v_table := pm_entity_table(v_op ->> 'entity');
            execute format('select 1 from public.%I where id = $1 and owner = $2', v_table)
                using (v_op ->> 'id')::uuid, p_owner into v_res;
            if v_res is null then raise exception 'not found: %', v_op ->> 'id' using errcode = 'P0002'; end if;
            v_res := null;
        elsif v_op -> 'fields' ? 'id' or v_op ? 'id' then
            raise exception 'ids are assigned by the server' using errcode = '22023';
        end if;
    end loop;
    perform set_config('request.jwt.claim.sub', p_owner::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p_owner, 'role', 'authenticated')::text, true);
    v_res := pm_apply_changeset(p_ops, 'user', 'api', p_label);
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '', true);
    return v_res;
end $$;
revoke execute on function public.pm_api_apply(uuid, jsonb, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Webhooks: saved through functions, so the signing secret never goes through
-- history or undo. Deliveries are queued by triggers and sent by the reminders
-- function, signed with HMAC-SHA256.
-- -----------------------------------------------------------------------------
create or replace function public.pm_webhook_save(p_id uuid, p_name text, p_url text, p_events text[], p_active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if p_url !~ '^https://' then raise exception 'webhook URLs must start with https://' using errcode = '22023'; end if;
    if p_events is null or cardinality(p_events) = 0 or exists (
        select 1 from unnest(p_events) e
        where e not in ('*','task.*','task.created','task.updated','task.completed','task.deleted',
                        'commitment.*','commitment.created','commitment.updated','commitment.closed',
                        'deliverable.*','deliverable.created','deliverable.updated','deliverable.accepted','inbox.created')) then
        raise exception 'unknown event in %', p_events using errcode = '22023';
    end if;
    if p_id is null then
        if (select count(*) from pm_webhook where owner = auth.uid()) >= 10 then
            raise exception 'at most 10 webhooks' using errcode = '22023';
        end if;
        insert into pm_webhook (owner, name, url, events, active) values (auth.uid(), trim(p_name), p_url, p_events, coalesce(p_active, true))
        returning id into v_id;
    else
        update pm_webhook set name = trim(p_name), url = p_url, events = p_events, active = coalesce(p_active, true),
                              failures = case when coalesce(p_active, true) and not active then 0 else failures end, updated_at = now()
        where id = p_id and owner = auth.uid() returning id into v_id;
        if v_id is null then raise exception 'not found' using errcode = 'P0002'; end if;
    end if;
    return v_id;
end $$;
grant execute on function public.pm_webhook_save(uuid, text, text, text[], boolean) to authenticated;

create or replace function public.pm_webhook_delete(p_id uuid)
returns void language sql security definer set search_path = public as $$
    delete from pm_webhook where id = p_id and owner = auth.uid()
$$;
grant execute on function public.pm_webhook_delete(uuid) to authenticated;

-- the signing secret, shown in Settings on request
create or replace function public.pm_webhook_secret(p_id uuid, p_rotate boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare v text;
begin
    if p_rotate then
        update pm_webhook set secret = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), updated_at = now()
        where id = p_id and owner = auth.uid();
    end if;
    select secret into v from pm_webhook where id = p_id and owner = auth.uid();
    return v;
end $$;
grant execute on function public.pm_webhook_secret(uuid, boolean) to authenticated;

create or replace function public.pm_webhook_matches(p_events text[], p_event text)
returns boolean language sql immutable as $$
    select '*' = any (p_events) or p_event = any (p_events) or split_part(p_event, '.', 1) || '.*' = any (p_events)
$$;

create or replace function public.pm_webhook_enqueue(p_owner uuid, p_event text, p_data jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
    insert into pm_webhook_delivery (owner, webhook_id, event, payload)
    select p_owner, w.id, p_event,
           jsonb_build_object('event', p_event, 'at', now(), 'delivery', gen_random_uuid(), 'data', p_data)
    from pm_webhook w
    where w.owner = p_owner and w.active and pm_webhook_matches(w.events, p_event);
    get diagnostics n = row_count;
    return n;
end $$;
revoke execute on function public.pm_webhook_enqueue(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.pm_webhook_test(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
    insert into pm_webhook_delivery (owner, webhook_id, event, payload)
    select w.owner, w.id, 'ping', jsonb_build_object('event', 'ping', 'at', now(), 'delivery', gen_random_uuid(),
                                                    'data', jsonb_build_object('webhook', w.name))
    from pm_webhook w where w.id = p_id and w.owner = auth.uid();
end $$;
grant execute on function public.pm_webhook_test(uuid) to authenticated;

create or replace function public.pm_webhook_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_kind  text := pm_entity_name(tg_table_name);
    v_event text;
    v_data  jsonb;
begin
    if not exists (select 1 from pm_webhook w where w.owner = new.owner and w.active) then return null; end if;
    begin
        if tg_op = 'INSERT' then
            v_event := v_kind || '.created';
        elsif (to_jsonb(old) - 'updated_at' - 'row_version') = (to_jsonb(new) - 'updated_at' - 'row_version') then
            return null;
        elsif (to_jsonb(new) ->> 'deleted_at') is not null and (to_jsonb(old) ->> 'deleted_at') is null then
            v_event := v_kind || '.deleted';
        elsif v_kind = 'task' and (to_jsonb(new) ->> 'category') = 'done' and (to_jsonb(old) ->> 'category') <> 'done' then
            v_event := 'task.completed';
        elsif v_kind = 'commitment' and (to_jsonb(new) ->> 'status') in ('kept','broken','cancelled')
              and (to_jsonb(old) ->> 'status') is distinct from (to_jsonb(new) ->> 'status') then
            v_event := 'commitment.closed';
        elsif v_kind = 'deliverable' and (to_jsonb(new) ->> 'status') = 'accepted' and (to_jsonb(old) ->> 'status') <> 'accepted' then
            v_event := 'deliverable.accepted';
        else
            v_event := v_kind || '.updated';
        end if;
        if v_kind = 'inbox' and v_event <> 'inbox.created' then return null; end if;
        v_data := to_jsonb(new) - 'owner' - 'search' - 'embedding';
        perform pm_webhook_enqueue(new.owner, v_event, v_data);
    exception when others then
        null;   -- a webhook never blocks a change
    end;
    return null;
end $$;

do $$
declare t text;
begin
    foreach t in array array['pm_task','pm_commitment','pm_deliverable','pm_inbox_item'] loop
        execute format('drop trigger if exists %I on public.%I', t || '_webhook', t);
        execute format('create trigger %I after insert or update on public.%I for each row execute function public.pm_webhook_trg()', t || '_webhook', t);
    end loop;
end $$;

-- the reminders function claims due deliveries in batches
create or replace function public.pm_webhook_claim(p_limit int default 50)
returns table (id bigint, webhook_id uuid, url text, secret text, event text, payload jsonb, attempts int)
language sql security definer set search_path = public as $$
    update pm_webhook_delivery d set state = 'sending', attempts = d.attempts + 1
    from pm_webhook w
    where d.id in (select x.id from pm_webhook_delivery x where x.state = 'pending' and x.next_at <= now()
                   order by x.next_at limit p_limit for update skip locked)
      and w.id = d.webhook_id
    returning d.id, d.webhook_id, w.url, w.secret, d.event, d.payload, d.attempts
$$;
revoke execute on function public.pm_webhook_claim(int) from public, anon, authenticated;

-- 8 tries over about 4 hours; 20 failures in a row switch the webhook off
create or replace function public.pm_webhook_result(p_id bigint, p_status int, p_error text)
returns void language plpgsql security definer set search_path = public as $$
declare v pm_webhook_delivery;
begin
    select * into v from pm_webhook_delivery where id = p_id;
    if v.id is null then return; end if;
    if p_status between 200 and 299 then
        update pm_webhook_delivery set state = 'sent', status_code = p_status, error = null, sent_at = now() where id = p_id;
        update pm_webhook set failures = 0, last_status = p_status, last_error = null, last_sent_at = now() where id = v.webhook_id;
    else
        update pm_webhook_delivery
        set state = case when v.attempts >= 8 then 'failed' else 'pending' end,
            status_code = p_status, error = left(p_error, 300),
            next_at = now() + make_interval(mins => power(2, least(v.attempts, 8))::int)
        where id = p_id;
        update pm_webhook set failures = failures + 1, last_status = p_status, last_error = left(p_error, 300),
                              active = case when failures + 1 >= 20 then false else active end
        where id = v.webhook_id;
    end if;
end $$;
revoke execute on function public.pm_webhook_result(bigint, int, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- TaskMind: write matter_id for a task in a space paired with a matter
-- (Settings, Sync). Needs TaskMind 1.44, which applies it on the phone.
-- A space with no matter writes nothing, so a task is never unfiled.
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- Realtime for the new screens
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        foreach t in array array['pm_bet','pm_objective','pm_key_result','pm_report_draft'] loop
            if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
                execute format('alter publication supabase_realtime add table public.%I', t);
            end if;
        end loop;
    end if;
end $$;
