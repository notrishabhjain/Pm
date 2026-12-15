-- =============================================================================
-- PM Workspace - core schema
-- =============================================================================
--
-- Lives in the same Supabase project as TaskMind. Every table is prefixed pm_
-- so it can never collide with TaskMind's tasks, matters or review_items.
-- Safe to run twice: every statement is idempotent.
--
-- Shape of every item table:
--   id uuid, owner uuid default auth.uid() (TaskMind's column name),
--   created_at, updated_at, deleted_at (soft delete), row_version (conflicts).
--
-- Writes from the app go through ONE door, pm_apply_changeset(), which records
-- a change set with its inverse so any action can be undone in one step, and
-- stamps who made the change (you, AI, import, rule) into the item history.
-- =============================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- -----------------------------------------------------------------------------
-- profile: one row per user
-- -----------------------------------------------------------------------------
create table if not exists public.pm_profile (
    owner               uuid primary key default auth.uid() references auth.users (id) on delete cascade,
    display_name        text,
    time_zone           text not null default 'Asia/Kolkata',
    week_start          int  not null default 1 check (week_start between 0 and 6),
    working_hours       jsonb not null default '{"start":"09:30","end":"18:30","days":[1,2,3,4,5]}',
    quiet_hours         jsonb not null default '{"enabled":true,"start":"22:00","end":"07:30"}',
    focus_size          int  not null default 5 check (focus_size between 1 and 5),
    priority_labels     jsonb not null default '{"P0":"Do today","P1":"This week","P2":"This month","P3":"Someday"}',
    theme               text not null default 'system' check (theme in ('system','light','dark')),
    clock24             boolean not null default false,
    closeout_time       text not null default '18:30',
    notify              jsonb not null default '{"in_app":true,"push":true,"email":false,"before_due_min":60}',
    tm_sync_paused      boolean not null default false,
    ai_redact           boolean not null default true,
    ai_log              boolean not null default true,
    ai_daily_cap_tokens int  not null default 200000 check (ai_daily_cap_tokens >= 0),
    onboarded_at        timestamptz,
    created_at          timestamptz not null default now(),
    updated_at          timestamptz not null default now(),
    row_version         int not null default 1
);

-- -----------------------------------------------------------------------------
-- spaces: projects and personal areas
-- -----------------------------------------------------------------------------
create table if not exists public.pm_space (
    id            uuid primary key default gen_random_uuid(),
    owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name          text not null check (length(name) between 1 and 200),
    kind          text not null default 'project' check (kind in ('project','personal')),
    methodology   text not null default 'kanban' check (methodology in ('scrum','kanban','scrumban','waterfall','custom')),
    status        text not null default 'active' check (status in ('idea','planned','active','on_hold','done','cancelled')),
    health        text not null default 'green' check (health in ('green','amber','red')),
    goal          text,
    start_date    date,
    target_date   date,
    rank          text collate "C" not null default 'a0',
    colour        text not null default '#6366f1',
    icon          text,
    tm_sync       boolean not null default true,
    never_send_ai boolean not null default false,
    archived_at   timestamptz,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now(),
    deleted_at    timestamptz,
    row_version   int not null default 1
);
create index if not exists pm_space_owner_idx on public.pm_space (owner, rank);

create table if not exists public.pm_workflow_status (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id    uuid not null references public.pm_space (id) on delete cascade,
    name        text not null check (length(name) between 1 and 60),
    category    text not null check (category in ('todo','doing','waiting','done','dropped')),
    position    int  not null default 0,
    wip_limit   int  check (wip_limit is null or wip_limit > 0),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1
);
create index if not exists pm_workflow_status_space_idx on public.pm_workflow_status (space_id, position);

-- -----------------------------------------------------------------------------
-- people and stakeholders
-- -----------------------------------------------------------------------------
create table if not exists public.pm_person (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name         text not null check (length(name) between 1 and 200),
    organisation text,
    role         text,
    email        text,
    phone        text,
    notes        text,
    importance   text not null default 'normal' check (importance in ('key','normal')),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    deleted_at   timestamptz,
    row_version  int not null default 1
);
create index if not exists pm_person_owner_idx on public.pm_person (owner, name);

create table if not exists public.pm_project_person (
    id              uuid primary key default gen_random_uuid(),
    owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id        uuid not null references public.pm_space (id) on delete cascade,
    person_id       uuid not null references public.pm_person (id) on delete cascade,
    role            text not null default 'contributor' check (role in ('sponsor','approver','contributor','informed')),
    cadence_days    int check (cadence_days is null or cadence_days > 0),
    last_contact_at date,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    deleted_at      timestamptz,
    row_version     int not null default 1
);
create unique index if not exists pm_project_person_uq on public.pm_project_person (space_id, person_id) where deleted_at is null;

-- -----------------------------------------------------------------------------
-- sprints, phases
-- -----------------------------------------------------------------------------
create table if not exists public.pm_sprint (
    id               uuid primary key default gen_random_uuid(),
    owner            uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id         uuid not null references public.pm_space (id) on delete cascade,
    name             text not null,
    goal             text,
    start_on         date,
    end_on           date,
    capacity_points  numeric,
    status           text not null default 'planned' check (status in ('planned','active','closed')),
    committed_points numeric,
    completed_points numeric,
    closed_at        timestamptz,
    retro            text,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),
    deleted_at       timestamptz,
    row_version      int not null default 1
);
-- One active sprint per project (SRS, Methodology rules).
create unique index if not exists pm_sprint_one_active on public.pm_sprint (space_id) where status = 'active' and deleted_at is null;

create table if not exists public.pm_sprint_snapshot (
    owner            uuid not null default auth.uid() references auth.users (id) on delete cascade,
    sprint_id        uuid not null references public.pm_sprint (id) on delete cascade,
    day              date not null,
    remaining_points numeric not null default 0,
    done_points      numeric not null default 0,
    primary key (sprint_id, day)
);

create table if not exists public.pm_phase (
    id             uuid primary key default gen_random_uuid(),
    owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id       uuid not null references public.pm_space (id) on delete cascade,
    name           text not null,
    position       int not null default 0,
    start_on       date,
    end_on         date,
    entry_criteria jsonb not null default '[]',
    exit_criteria  jsonb not null default '[]',
    gate_state     text not null default 'open' check (gate_state in ('open','passed','failed')),
    override_note  text,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    deleted_at     timestamptz,
    row_version    int not null default 1
);

-- -----------------------------------------------------------------------------
-- deliverables
-- -----------------------------------------------------------------------------
create table if not exists public.pm_deliverable (
    id                uuid primary key default gen_random_uuid(),
    owner             uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id          uuid not null references public.pm_space (id) on delete cascade,
    phase_id          uuid references public.pm_phase (id) on delete set null,
    name              text not null check (length(name) between 1 and 300),
    type              text not null default 'document' check (type in ('document','release','decision','report','milestone','other')),
    status            text not null default 'not_started' check (status in ('not_started','in_progress','in_review','delivered','accepted','rework','dropped')),
    priority          text not null default 'P2' check (priority in ('P0','P1','P2','P3')),
    start_on          date,
    due_at            timestamptz,
    owner_person_id   uuid references public.pm_person (id) on delete set null,
    acceptance        text,
    reviewers         text,
    notes             text,
    link              text,
    version           int not null default 1,
    progress_override int check (progress_override is null or progress_override between 0 and 100),
    delivered_at      timestamptz,
    accepted_at       timestamptz,
    rank              text collate "C" not null default 'a0',
    created_at        timestamptz not null default now(),
    updated_at        timestamptz not null default now(),
    deleted_at        timestamptz,
    row_version       int not null default 1
);
create index if not exists pm_deliverable_due_idx on public.pm_deliverable (owner, due_at) where deleted_at is null;

-- -----------------------------------------------------------------------------
-- tasks (all work item types: epic, story, task, bug, spike, subtask)
-- -----------------------------------------------------------------------------
create table if not exists public.pm_task (
    id                    uuid primary key default gen_random_uuid(),
    owner                 uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id              uuid references public.pm_space (id) on delete set null,
    parent_task_id        uuid references public.pm_task (id) on delete set null,
    item_type             text not null default 'task' check (item_type in ('epic','story','task','bug','spike','subtask')),
    title                 text not null check (length(title) between 1 and 500),
    notes                 text,
    status_id             uuid references public.pm_workflow_status (id) on delete set null,
    category              text not null default 'todo' check (category in ('todo','doing','waiting','done','dropped')),
    priority              text not null default 'P2' check (priority in ('P0','P1','P2','P3')),
    due_at                timestamptz,
    due_has_time          boolean not null default false,
    start_at              timestamptz,
    reminder_at           timestamptz,
    estimate_min          int check (estimate_min is null or estimate_min >= 0),
    story_points          numeric check (story_points is null or story_points >= 0),
    rank                  text collate "C" not null default 'a0',
    sprint_id             uuid references public.pm_sprint (id) on delete set null,
    deliverable_id        uuid references public.pm_deliverable (id) on delete set null,
    phase_id              uuid references public.pm_phase (id) on delete set null,
    assignee_person_id    uuid references public.pm_person (id) on delete set null,
    waiting_person_id     uuid references public.pm_person (id) on delete set null,
    waiting_reason        text,
    chase_on              date,
    recurrence_rule       text,
    recurrence_spawned_id uuid,
    tags                  text[] not null default '{}',
    area                  text,
    planned_for           date,
    focus_on              date,
    focus_rank            text collate "C",
    source_type           text not null default 'pm' check (source_type in ('pm','taskmind','import','ai','note','recurrence')),
    source_label          text,
    evidence              text,
    tm_recurrence         text,
    started_at            timestamptz,
    done_at               timestamptz,
    last_touched_at       timestamptz not null default now(),
    reschedule_count      int not null default 0,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now(),
    deleted_at            timestamptz,
    row_version           int not null default 1
);
create index if not exists pm_task_space_idx   on public.pm_task (space_id, category, rank) where deleted_at is null;
create index if not exists pm_task_owner_due   on public.pm_task (owner, due_at) where deleted_at is null;
create index if not exists pm_task_sprint_idx  on public.pm_task (sprint_id) where deleted_at is null;
create index if not exists pm_task_parent_idx  on public.pm_task (parent_task_id);
create index if not exists pm_task_focus_idx   on public.pm_task (owner, focus_on) where focus_on is not null;
create index if not exists pm_task_title_trgm  on public.pm_task using gin (title gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- commitments
-- -----------------------------------------------------------------------------
create table if not exists public.pm_commitment (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id     uuid references public.pm_space (id) on delete set null,
    direction    text not null check (direction in ('owe','owed')),
    person_id    uuid references public.pm_person (id) on delete set null,
    what         text not null check (length(what) between 1 and 1000),
    due_at       timestamptz,
    status       text not null default 'open' check (status in ('open','at_risk','kept','broken','renegotiated','cancelled')),
    priority     text not null default 'P2' check (priority in ('P0','P1','P2','P3')),
    slip_count   int not null default 0,
    source_type  text not null default 'manual' check (source_type in ('manual','quote','meeting','link','ai','taskmind')),
    source_quote text,
    source_ref   text,
    notes        text,
    chase_on     date,
    closed_at    timestamptz,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    deleted_at   timestamptz,
    row_version  int not null default 1
);
create index if not exists pm_commitment_owner_idx on public.pm_commitment (owner, status, due_at) where deleted_at is null;

create table if not exists public.pm_commitment_change (
    id            uuid primary key default gen_random_uuid(),
    owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
    commitment_id uuid not null references public.pm_commitment (id) on delete cascade,
    old_due       timestamptz,
    new_due       timestamptz,
    reason        text,
    requested_by  text,
    at            timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- links between items (commitment -> task, risk blocks task, ...)
-- -----------------------------------------------------------------------------
create table if not exists public.pm_link (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    from_type   text not null,
    from_id     uuid not null,
    to_type     text not null,
    to_id       uuid not null,
    kind        text not null default 'relates' check (kind in ('relates','blocks','delivers')),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1
);
create unique index if not exists pm_link_uq on public.pm_link (from_id, to_id, kind) where deleted_at is null;
create index if not exists pm_link_to_idx on public.pm_link (to_id);

-- -----------------------------------------------------------------------------
-- RAID and decisions
-- -----------------------------------------------------------------------------
create table if not exists public.pm_raid_item (
    id              uuid primary key default gen_random_uuid(),
    owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id        uuid not null references public.pm_space (id) on delete cascade,
    kind            text not null check (kind in ('risk','issue','assumption')),
    title           text not null,
    description     text,
    likelihood      int check (likelihood between 1 and 3),
    impact          int check (impact between 1 and 3),
    score           int generated always as (coalesce(likelihood, 0) * coalesce(impact, 0)) stored,
    severity        text check (severity in ('low','medium','high','critical')),
    owner_person_id uuid references public.pm_person (id) on delete set null,
    status          text not null default 'open' check (status in ('open','mitigating','closed','occurred','resolved','validated','invalid')),
    due_at          timestamptz,
    review_on       date,
    validate_by     date,
    mitigation      text,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    deleted_at      timestamptz,
    row_version     int not null default 1
);

create table if not exists public.pm_decision (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id     uuid references public.pm_space (id) on delete set null,
    title        text not null,
    context      text,
    options      text,
    decider      text,
    decided_on   date,
    status       text not null default 'proposed' check (status in ('proposed','decided','reversed')),
    needed_by    date,
    source_quote text,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    deleted_at   timestamptz,
    row_version  int not null default 1
);

-- -----------------------------------------------------------------------------
-- notes, project updates, inbox, reviews
-- -----------------------------------------------------------------------------
create table if not exists public.pm_note (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id     uuid references public.pm_space (id) on delete set null,
    kind         text not null default 'meeting' check (kind in ('meeting','general')),
    title        text not null default 'Untitled',
    agenda       text,
    body         text not null default '',
    held_at      timestamptz,
    attendee_ids uuid[] not null default '{}',
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    deleted_at   timestamptz,
    row_version  int not null default 1
);

create table if not exists public.pm_status_update (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    space_id    uuid not null references public.pm_space (id) on delete cascade,
    week_of     date not null default current_date,
    health      text not null default 'green' check (health in ('green','amber','red')),
    summary     text,
    next_steps  text,
    blockers    text,
    asks        text,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1
);

create table if not exists public.pm_inbox_item (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    text        text not null check (length(text) between 1 and 5000),
    source      text not null default 'quick' check (source in ('quick','share','email','import','taskmind','brain_dump','system')),
    source_ref  text,
    captured_at timestamptz not null default now(),
    triaged_at  timestamptz,
    outcome     text,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1
);

create table if not exists public.pm_review (
    id           uuid primary key default gen_random_uuid(),
    owner        uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind         text not null check (kind in ('daily','weekly')),
    period_start date not null,
    completed_at timestamptz,
    notes        jsonb not null default '{}',
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    deleted_at   timestamptz,
    row_version  int not null default 1
);

-- -----------------------------------------------------------------------------
-- saved views and report templates
-- -----------------------------------------------------------------------------
create table if not exists public.pm_saved_view (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name        text not null,
    entity      text not null default 'task',
    filters     jsonb not null default '{}',
    pinned      boolean not null default false,
    position    int not null default 0,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    deleted_at  timestamptz,
    row_version int not null default 1
);

create table if not exists public.pm_report_template (
    id              uuid primary key default gen_random_uuid(),
    owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name            text not null,
    scope           jsonb not null default '{}',
    sections        jsonb not null default '[]',
    relative_period text,
    options         jsonb not null default '{}',
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    deleted_at      timestamptz,
    row_version     int not null default 1
);

-- -----------------------------------------------------------------------------
-- notifications and push subscriptions
-- -----------------------------------------------------------------------------
create table if not exists public.pm_notification (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind        text not null,
    title       text not null,
    body        text,
    entity_type text,
    entity_id   uuid,
    fire_at     timestamptz not null default now(),
    pushed_at   timestamptz,
    emailed_at  timestamptz,
    read_at     timestamptz,
    created_at  timestamptz not null default now()
);
create unique index if not exists pm_notification_once on public.pm_notification (owner, kind, entity_id, fire_at);
create index if not exists pm_notification_unread on public.pm_notification (owner, read_at, fire_at desc);

create table if not exists public.pm_push_subscription (
    id         uuid primary key default gen_random_uuid(),
    owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
    endpoint   text not null unique,
    p256dh     text not null,
    auth       text not null,
    user_agent text,
    created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- history and change sets
-- -----------------------------------------------------------------------------
create table if not exists public.pm_changeset (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    source      text not null default 'app',
    actor       text not null default 'user' check (actor in ('user','ai','import','rule','taskmind')),
    label       text,
    ops         jsonb not null default '[]',
    inverse     jsonb not null default '[]',
    ai_call_id  uuid,
    created_at  timestamptz not null default now(),
    applied_at  timestamptz,
    undone_at   timestamptz
);
create index if not exists pm_changeset_owner_idx on public.pm_changeset (owner, created_at desc);

create table if not exists public.pm_history (
    id           bigserial primary key,
    owner        uuid not null references auth.users (id) on delete cascade,
    entity_type  text not null,
    entity_id    uuid not null,
    at           timestamptz not null default now(),
    actor        text not null default 'user',
    changeset_id uuid,
    action       text not null,
    changes      jsonb not null default '{}'
);
create index if not exists pm_history_entity_idx on public.pm_history (entity_id, at desc);
create index if not exists pm_history_owner_idx on public.pm_history (owner, at desc);

create table if not exists public.pm_external_ref (
    id          uuid primary key default gen_random_uuid(),
    owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    entity_type text not null,
    entity_id   uuid not null,
    system      text not null,
    external_id text not null,
    created_at  timestamptz not null default now()
);
create unique index if not exists pm_external_ref_uq on public.pm_external_ref (owner, system, external_id);

create table if not exists public.pm_job_run (
    id         bigserial primary key,
    owner      uuid references auth.users (id) on delete cascade,
    job        text not null,
    started_at timestamptz not null default now(),
    ended_at   timestamptz,
    rows       int,
    error      text
);

-- TaskMind link tables live here so core functions can see them; the sync
-- triggers are in the next migration.
create table if not exists public.pm_tm_link (
    id                 uuid primary key default gen_random_uuid(),
    owner              uuid not null default auth.uid() references auth.users (id) on delete cascade,
    pm_task_id         uuid not null unique references public.pm_task (id) on delete cascade,
    tm_task_id         text unique,
    state              text not null default 'pending' check (state in ('pending','linked','paused','unlinked')),
    pending_title      text,
    last_pm_edit_at    timestamptz,
    last_tm_updated_at timestamptz,
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now()
);

create table if not exists public.pm_tm_mapping (
    id         uuid primary key default gen_random_uuid(),
    owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind       text not null check (kind in ('matter','area')),
    tm_value   text not null,
    tm_label   text,
    space_id   uuid references public.pm_space (id) on delete cascade,
    ignored    boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create unique index if not exists pm_tm_mapping_uq on public.pm_tm_mapping (owner, kind, tm_value);

create table if not exists public.pm_sync_log (
    id          bigserial primary key,
    owner       uuid not null references auth.users (id) on delete cascade,
    at          timestamptz not null default now(),
    direction   text not null check (direction in ('in','out')),
    pm_task_id  uuid,
    tm_task_id  text,
    outcome     text not null,
    detail      text,
    lost_value  jsonb,
    seen        boolean not null default false
);
create index if not exists pm_sync_log_owner_idx on public.pm_sync_log (owner, at desc);

-- -----------------------------------------------------------------------------
-- AI tables (functions are in the AI migration)
-- -----------------------------------------------------------------------------
create table if not exists public.pm_ai_provider (
    id              uuid primary key default gen_random_uuid(),
    owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
    kind            text not null check (kind in ('openai_compatible','anthropic')),
    base_url        text,
    model           text not null,
    vault_secret_id uuid,
    key_last4       text,
    is_backup       boolean not null default false,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);
create unique index if not exists pm_ai_provider_uq on public.pm_ai_provider (owner, is_backup);

create table if not exists public.pm_ai_setting (
    id              uuid primary key default gen_random_uuid(),
    owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
    feature         text not null,
    enabled         boolean not null default true,
    prompt_override text,
    updated_at      timestamptz not null default now()
);
create unique index if not exists pm_ai_setting_uq on public.pm_ai_setting (owner, feature);

create table if not exists public.pm_ai_call_log (
    id         uuid primary key default gen_random_uuid(),
    owner      uuid not null references auth.users (id) on delete cascade,
    at         timestamptz not null default now(),
    feature    text not null,
    provider   text,
    model      text,
    text_sent  text,
    raw_reply  text,
    tokens_in  int not null default 0,
    tokens_out int not null default 0,
    ok         boolean not null default true,
    error      text
);
create index if not exists pm_ai_call_log_owner_idx on public.pm_ai_call_log (owner, at desc);

-- =============================================================================
-- Row-level security: owner equals the signed-in user, on every table.
-- =============================================================================
do $$
declare
    t text;
    full_access text[] := array[
        'pm_profile','pm_space','pm_workflow_status','pm_person','pm_project_person',
        'pm_sprint','pm_sprint_snapshot','pm_phase','pm_deliverable','pm_task','pm_commitment',
        'pm_commitment_change','pm_link','pm_raid_item','pm_decision','pm_note','pm_status_update',
        'pm_inbox_item','pm_review','pm_saved_view','pm_report_template','pm_notification',
        'pm_push_subscription','pm_changeset','pm_external_ref','pm_tm_mapping','pm_ai_setting'];
    read_only text[] := array['pm_history','pm_job_run','pm_tm_link','pm_ai_provider'];
    read_delete text[] := array['pm_ai_call_log'];
    read_update text[] := array['pm_sync_log'];
begin
    foreach t in array full_access || read_only || read_delete || read_update loop
        execute format('alter table public.%I enable row level security', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_read', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_delete', t);
        execute format('drop policy if exists %I on public.%I', t || '_owner_update', t);
        execute format('revoke all on public.%I from anon', t);
    end loop;
    foreach t in array full_access loop
        execute format('create policy %I on public.%I for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t || '_owner_all', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end loop;
    foreach t in array read_only || read_delete || read_update loop
        execute format('create policy %I on public.%I for select to authenticated using (owner = auth.uid())', t || '_owner_read', t);
        execute format('grant select on public.%I to authenticated', t);
    end loop;
    foreach t in array read_delete loop
        execute format('create policy %I on public.%I for delete to authenticated using (owner = auth.uid())', t || '_owner_delete', t);
        execute format('grant delete on public.%I to authenticated', t);
    end loop;
    foreach t in array read_update loop
        execute format('create policy %I on public.%I for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t || '_owner_update', t);
        execute format('grant update (seen) on public.%I to authenticated', t);
    end loop;
end $$;

-- =============================================================================
-- Generic triggers
-- =============================================================================

-- updated_at and row_version on every update.
create or replace function public.pm_touch()
returns trigger language plpgsql as $$
begin
    new.updated_at := now();
    if to_jsonb(new) ? 'row_version' then
        new.row_version := old.row_version + 1;
    end if;
    return new;
end $$;

-- A row may only point at a space the same owner has (FKs ignore RLS).
create or replace function public.pm_check_space_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_space uuid := (to_jsonb(new) ->> 'space_id')::uuid;
begin
    if v_space is not null and not exists (select 1 from pm_space s where s.id = v_space and s.owner = new.owner) then
        raise exception 'space % does not belong to this user', v_space using errcode = '42501';
    end if;
    return new;
end $$;

-- Item history: one row per create, change, delete or restore, with who made it.
create or replace function public.pm_entity_name(p_table text)
returns text language sql immutable as $$
    select case p_table
        when 'pm_task' then 'task' when 'pm_space' then 'space' when 'pm_commitment' then 'commitment'
        when 'pm_deliverable' then 'deliverable' when 'pm_person' then 'person' when 'pm_raid_item' then 'raid'
        when 'pm_decision' then 'decision' when 'pm_note' then 'note' when 'pm_status_update' then 'update'
        when 'pm_inbox_item' then 'inbox' when 'pm_sprint' then 'sprint' when 'pm_workflow_status' then 'status'
        when 'pm_project_person' then 'project_person' when 'pm_link' then 'link' when 'pm_review' then 'review'
        when 'pm_saved_view' then 'saved_view' when 'pm_report_template' then 'report_template' when 'pm_phase' then 'phase'
        else p_table end
$$;

create or replace function public.pm_history_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_changes jsonb;
    v_action  text;
    v_actor   text := coalesce(nullif(current_setting('pm.actor', true), ''), 'user');
    v_cs      uuid := nullif(current_setting('pm.changeset', true), '')::uuid;
begin
    if tg_op = 'INSERT' then
        v_action := 'create';
        v_changes := (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(to_jsonb(new))
                      where value <> 'null'::jsonb and key not in ('owner','created_at','updated_at','row_version','last_touched_at','id'));
    else
        v_changes := (select coalesce(jsonb_object_agg(n.key, jsonb_build_array(o.value, n.value)), '{}')
                      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
                      where n.value is distinct from o.value
                        and n.key not in ('updated_at','row_version','last_touched_at'));
        if v_changes = '{}'::jsonb then return null; end if;
        v_action := case
            when old.deleted_at is null and new.deleted_at is not null then 'delete'
            when old.deleted_at is not null and new.deleted_at is null then 'restore'
            else 'update' end;
    end if;
    insert into pm_history (owner, entity_type, entity_id, actor, changeset_id, action, changes)
    values (new.owner, pm_entity_name(tg_table_name), new.id, v_actor, v_cs, v_action, v_changes);
    return null;
end $$;

-- =============================================================================
-- Spaces: default workflow per methodology (FR-MTH-1, FR-MTH-3)
-- =============================================================================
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
        ('custom','To do','todo',null,1), ('custom','In progress','doing',null,2), ('custom','Blocked','waiting',null,3),
        ('custom','Waiting','waiting',null,4), ('custom','Done','done',null,5), ('custom','Dropped','dropped',null,6)
    ) v(m, name, category, wip, pos)
    where v.m = p_methodology
    order by pos
$$;

create or replace function public.pm_space_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    insert into pm_workflow_status (owner, space_id, name, category, position, wip_limit)
    select new.owner, new.id, d.name, d.category, row_number() over () * 10, d.wip
    from pm_default_statuses(new.methodology) d;
    return null;
end $$;

-- First status of a space in a category (falls back to the first status).
create or replace function public.pm_status_for(p_space uuid, p_category text)
returns uuid language sql stable security definer set search_path = public as $$
    select id from pm_workflow_status
    where space_id = p_space and deleted_at is null
    order by (category = p_category) desc, position
    limit 1
$$;

-- =============================================================================
-- Recurrence (same grammar as TaskMind: DAILY | WEEKLY | MONTHLY | YEARLY |
-- CUSTOM:<n><d|w|m|y>) plus AFTER:<n>d, "n days after completion".
-- =============================================================================
create or replace function public.pm_next_due(p_rule text, p_due timestamptz, p_done timestamptz, p_tz text default 'Asia/Kolkata')
returns timestamptz language plpgsql immutable as $$
declare
    r text := upper(trim(coalesce(p_rule, '')));
    m text[];
    anchor timestamp;
    n int;
begin
    if r = '' then return null; end if;
    m := regexp_match(r, '^AFTER:(\d{1,3})D$');
    if m is not null then
        anchor := coalesce(p_done, now()) at time zone p_tz;
        if p_due is not null then
            -- keep the time of day of the original due date
            anchor := date_trunc('day', anchor) + ((p_due at time zone p_tz) - date_trunc('day', p_due at time zone p_tz));
        end if;
        return (anchor + make_interval(days => m[1]::int)) at time zone p_tz;
    end if;
    anchor := coalesce(p_due, p_done, now()) at time zone p_tz;
    if r = 'DAILY' then return (anchor + interval '1 day') at time zone p_tz; end if;
    if r = 'WEEKLY' then return (anchor + interval '1 week') at time zone p_tz; end if;
    if r = 'MONTHLY' then return (anchor + interval '1 month') at time zone p_tz; end if;
    if r = 'YEARLY' then return (anchor + interval '1 year') at time zone p_tz; end if;
    m := regexp_match(r, '^CUSTOM:(\d{1,3})([DWMY])$');
    if m is null then return null; end if;
    n := m[1]::int;
    if n < 1 then return null; end if;
    return (anchor + case m[2]
        when 'D' then make_interval(days => n)
        when 'W' then make_interval(weeks => n)
        when 'M' then make_interval(months => n)
        else make_interval(years => n) end) at time zone p_tz;
end $$;

-- =============================================================================
-- Tasks: status category, timestamps, depth, recurrence
-- =============================================================================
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
           and not exists (select 1 from pm_tm_link l where l.pm_task_id = new.id and l.state in ('pending','linked')) then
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

create or replace function public.pm_task_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_tz text;
begin
    if new.recurrence_spawned_id is not null
       and (tg_op = 'INSERT' or old.recurrence_spawned_id is distinct from new.recurrence_spawned_id) then
        select coalesce(time_zone, 'Asia/Kolkata') into v_tz from pm_profile where owner = new.owner;
        insert into pm_task (id, owner, space_id, parent_task_id, item_type, title, notes, category, priority,
                             due_at, due_has_time, estimate_min, story_points, rank, deliverable_id,
                             assignee_person_id, recurrence_rule, tags, area, source_type, source_label)
        values (new.recurrence_spawned_id, new.owner, new.space_id, new.parent_task_id, new.item_type, new.title,
                new.notes, 'todo', new.priority,
                pm_next_due(new.recurrence_rule, new.due_at, coalesce(new.done_at, now()), coalesce(v_tz, 'Asia/Kolkata')),
                new.due_has_time, new.estimate_min, new.story_points, new.rank, new.deliverable_id,
                new.assignee_person_id, new.recurrence_rule, new.tags, new.area, 'recurrence', new.source_label)
        on conflict (id) do nothing;
    end if;
    return null;
end $$;

-- =============================================================================
-- Commitments: renegotiation and slip count (FR-CMT-3)
-- =============================================================================
create or replace function public.pm_commitment_before()
returns trigger language plpgsql security definer set search_path = public as $$
begin
    if tg_op = 'UPDATE' then
        if new.due_at is distinct from old.due_at and old.due_at is not null then
            new.slip_count := old.slip_count + 1;
            insert into pm_commitment_change (owner, commitment_id, old_due, new_due, reason, requested_by)
            values (new.owner, new.id, old.due_at, new.due_at,
                    nullif(current_setting('pm.reason', true), ''),
                    nullif(current_setting('pm.requested_by', true), ''));
            if new.status = old.status and old.status in ('open','at_risk') then
                new.status := 'renegotiated';
            end if;
        end if;
        if new.status in ('kept','broken','cancelled') and old.status not in ('kept','broken','cancelled') then
            new.closed_at := now();
        elsif new.status not in ('kept','broken','cancelled') then
            new.closed_at := null;
        end if;
    end if;
    return new;
end $$;

-- Deliverables: delivery and acceptance dates (FR-DLV-2)
create or replace function public.pm_deliverable_before()
returns trigger language plpgsql as $$
begin
    if new.status in ('delivered','accepted') and new.delivered_at is null then new.delivered_at := now(); end if;
    if new.status = 'accepted' and new.accepted_at is null then new.accepted_at := now(); end if;
    if new.status not in ('delivered','accepted') then new.delivered_at := null; new.accepted_at := null; end if;
    return new;
end $$;

-- =============================================================================
-- Attach triggers
-- =============================================================================
do $$
declare
    t text;
    touched text[] := array['pm_profile','pm_space','pm_workflow_status','pm_person','pm_project_person','pm_sprint',
        'pm_phase','pm_deliverable','pm_task','pm_commitment','pm_link','pm_raid_item','pm_decision','pm_note',
        'pm_status_update','pm_inbox_item','pm_review','pm_saved_view','pm_report_template'];
    historied text[] := array['pm_space','pm_workflow_status','pm_person','pm_project_person','pm_sprint','pm_phase',
        'pm_deliverable','pm_task','pm_commitment','pm_link','pm_raid_item','pm_decision','pm_note',
        'pm_status_update','pm_inbox_item'];
    spaced text[] := array['pm_workflow_status','pm_project_person','pm_sprint','pm_phase','pm_deliverable','pm_task',
        'pm_commitment','pm_raid_item','pm_decision','pm_note','pm_status_update'];
begin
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

drop trigger if exists pm_space_defaults on public.pm_space;
create trigger pm_space_defaults after insert on public.pm_space
    for each row execute function public.pm_space_after_insert();

drop trigger if exists pm_task_before on public.pm_task;
create trigger pm_task_before before insert or update on public.pm_task
    for each row execute function public.pm_task_before();

drop trigger if exists pm_task_after on public.pm_task;
create trigger pm_task_after after insert or update on public.pm_task
    for each row execute function public.pm_task_after();

drop trigger if exists pm_commitment_before on public.pm_commitment;
create trigger pm_commitment_before before update on public.pm_commitment
    for each row execute function public.pm_commitment_before();

drop trigger if exists pm_deliverable_before on public.pm_deliverable;
create trigger pm_deliverable_before before insert or update on public.pm_deliverable
    for each row execute function public.pm_deliverable_before();

-- =============================================================================
-- The one door: pm_apply_changeset
-- =============================================================================
--
-- p_ops is a JSON array of operations:
--   {"op":"create",  "entity":"task", "id":"<uuid, optional>", "fields":{...}}
--   {"op":"update",  "entity":"task", "id":"<uuid>", "fields":{...}, "base_version": 3}
--   {"op":"delete",  "entity":"task", "id":"<uuid>"}            (soft delete, to Trash)
--   {"op":"restore", "entity":"task", "id":"<uuid>"}
-- Runs as the caller, so row-level security applies to every statement.
-- Fields beginning with "_" are instructions, not columns: _reason and
-- _requested_by annotate a commitment renegotiation.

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
        else null end;
end $$;

create or replace function public.pm_clean_fields(p_table text, p_fields jsonb, p_allow_id boolean)
returns jsonb language sql stable as $$
    select coalesce(jsonb_object_agg(f.key, f.value), '{}'::jsonb)
    from jsonb_each(coalesce(p_fields, '{}'::jsonb)) f
    join information_schema.columns c
      on c.table_schema = 'public' and c.table_name = p_table and c.column_name = f.key
    where c.is_generated = 'NEVER'
      and f.key not in ('owner','created_at','updated_at','row_version')
      and (p_allow_id or f.key <> 'id')
$$;

create or replace function public.pm_apply_changeset(
    p_ops    jsonb,
    p_actor  text default 'user',
    p_source text default 'app',
    p_label  text default null,
    p_ai_call uuid default null
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
    v_cs      uuid := gen_random_uuid();
    v_op      jsonb;
    v_kind    text;
    v_entity  text;
    v_table   text;
    v_id      uuid;
    v_fields  jsonb;
    v_old     jsonb;
    v_new     jsonb;
    v_cols    text;
    v_inverse jsonb := '[]'::jsonb;
    v_results jsonb := '[]'::jsonb;
begin
    if auth.uid() is null then
        raise exception 'not signed in' using errcode = '28000';
    end if;
    if p_actor not in ('user','ai','import','rule') then
        raise exception 'unknown actor %', p_actor using errcode = '22023';
    end if;
    if jsonb_typeof(p_ops) <> 'array' then
        raise exception 'ops must be an array' using errcode = '22023';
    end if;

    perform set_config('pm.actor', p_actor, true);
    perform set_config('pm.changeset', v_cs::text, true);
    insert into pm_changeset (id, source, actor, label, ops, ai_call_id)
    values (v_cs, p_source, p_actor, p_label, p_ops, p_ai_call);

    for v_op in select value from jsonb_array_elements(p_ops) loop
        v_kind   := v_op ->> 'op';
        v_entity := v_op ->> 'entity';
        v_table  := pm_entity_table(v_entity);
        if v_table is null then
            raise exception 'unknown entity %', v_entity using errcode = '22023';
        end if;
        perform set_config('pm.reason', coalesce(v_op -> 'fields' ->> '_reason', ''), true);
        perform set_config('pm.requested_by', coalesce(v_op -> 'fields' ->> '_requested_by', ''), true);

        if v_kind = 'create' then
            v_fields := pm_clean_fields(v_table, v_op -> 'fields', true);
            v_id := coalesce((v_op ->> 'id')::uuid, (v_fields ->> 'id')::uuid, gen_random_uuid());
            v_fields := v_fields || jsonb_build_object('id', v_id);
            select string_agg(format('%I', k), ', ') into v_cols from jsonb_object_keys(v_fields) k;
            execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning to_jsonb(%I.*)',
                           v_table, v_cols, v_cols, v_table, v_table)
               using v_fields into v_new;
            v_inverse := jsonb_build_array(jsonb_build_object('op','delete','entity',v_entity,'id',v_id,
                                           'base_version', (v_new ->> 'row_version')::int)) || v_inverse;

        elsif v_kind in ('update','delete','restore') then
            v_id := (v_op ->> 'id')::uuid;
            execute format('select to_jsonb(t.*) from public.%I t where t.id = $1 for update', v_table)
               using v_id into v_old;
            if v_old is null then
                raise exception '% % not found', v_entity, v_id using errcode = 'P0002';
            end if;
            if v_op ? 'base_version' and (v_old ->> 'row_version')::int <> (v_op ->> 'base_version')::int then
                raise exception 'changed elsewhere: % % is at version %, not %', v_entity, v_id,
                    v_old ->> 'row_version', v_op ->> 'base_version' using errcode = 'PM409';
            end if;
            v_fields := case v_kind
                when 'delete'  then jsonb_build_object('deleted_at', now())
                when 'restore' then jsonb_build_object('deleted_at', null)
                else pm_clean_fields(v_table, v_op -> 'fields', false) end;
            -- only what actually changes
            select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_fields
            from jsonb_each(v_fields) where value is distinct from coalesce(v_old -> key, 'null'::jsonb);
            if v_fields = '{}'::jsonb then
                v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'entity', v_entity, 'changed', false));
                continue;
            end if;
            select string_agg(format('%I', k), ', ') into v_cols from jsonb_object_keys(v_fields) k;
            execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $2 returning to_jsonb(%I.*)',
                           v_table, v_cols, v_cols, v_table, v_table)
               using v_fields, v_id into v_new;
            v_inverse := jsonb_build_array(jsonb_build_object(
                'op', 'update', 'entity', v_entity, 'id', v_id,
                'fields', (select jsonb_object_agg(k, coalesce(v_old -> k, 'null'::jsonb)) from jsonb_object_keys(v_fields) k),
                'base_version', (v_new ->> 'row_version')::int)) || v_inverse;
        else
            raise exception 'unknown op %', v_kind using errcode = '22023';
        end if;
        v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'entity', v_entity, 'changed', true,
                                                                       'row_version', (v_new ->> 'row_version')::int));
    end loop;

    update pm_changeset set inverse = v_inverse, applied_at = now() where id = v_cs;
    perform set_config('pm.actor', '', true);
    perform set_config('pm.changeset', '', true);
    return jsonb_build_object('changeset_id', v_cs, 'results', v_results);
end $$;

-- Undo a change set in one step. Refuses when an item changed after the set.
create or replace function public.pm_undo_changeset(p_id uuid)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
    v_cs  pm_changeset;
    v_res jsonb;
    v_ops jsonb;
begin
    select * into v_cs from pm_changeset where id = p_id for update;
    if v_cs.id is null then raise exception 'change set not found' using errcode = 'P0002'; end if;
    if v_cs.undone_at is not null then raise exception 'already undone' using errcode = 'PM409'; end if;
    -- the inverse holds the old values of every update, a restore for every
    -- delete, and a delete (to Trash) for every create, newest first
    v_ops := v_cs.inverse;
    v_res := pm_apply_changeset(v_ops, 'user', 'undo', 'Undo: ' || coalesce(v_cs.label, 'change'));
    update pm_changeset set undone_at = now() where id = p_id;
    return v_res;
end $$;

-- A drag on a board, backlog or sprint: status, rank and sprint in one write.
create or replace function public.pm_move_item(
    p_item uuid, p_status uuid default null, p_rank text default null,
    p_sprint uuid default null, p_set_sprint boolean default false, p_space uuid default null
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_fields jsonb := '{}'::jsonb;
begin
    if p_space is not null then v_fields := v_fields || jsonb_build_object('space_id', p_space); end if;
    if p_status is not null then v_fields := v_fields || jsonb_build_object('status_id', p_status); end if;
    if p_rank is not null then v_fields := v_fields || jsonb_build_object('rank', p_rank); end if;
    if p_set_sprint then v_fields := v_fields || jsonb_build_object('sprint_id', p_sprint); end if;
    return pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',p_item,'fields',v_fields)),
                              'user', 'drag', 'Move');
end $$;

-- First run: profile and the four personal spaces (FR-SPC-3).
create or replace function public.pm_bootstrap()
returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_new boolean := false;
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    insert into pm_profile (owner) values (auth.uid()) on conflict (owner) do nothing;
    if found then
        v_new := true;
        perform pm_apply_changeset(jsonb_build_array(
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Home','kind','personal','methodology','custom','rank','a1','colour','#0ea5e9','icon','home')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Money','kind','personal','methodology','custom','rank','a2','colour','#22c55e','icon','wallet')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Health','kind','personal','methodology','custom','rank','a3','colour','#ef4444','icon','heart')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Family','kind','personal','methodology','custom','rank','a4','colour','#f59e0b','icon','users'))
        ), 'rule', 'bootstrap', 'Personal spaces');
    end if;
    return jsonb_build_object('created', v_new);
end $$;

-- Trash purge: rows deleted more than 30 days ago (BR-7).
create or replace function public.pm_purge_trash()
returns int language plpgsql security definer set search_path = public as $$
declare t text; n int := 0; c int;
begin
    foreach t in array array['pm_task','pm_commitment','pm_deliverable','pm_raid_item','pm_decision','pm_note',
                             'pm_status_update','pm_inbox_item','pm_person','pm_project_person','pm_link',
                             'pm_sprint','pm_phase','pm_saved_view','pm_report_template','pm_review','pm_workflow_status','pm_space'] loop
        execute format('delete from public.%I where deleted_at < now() - interval ''30 days''', t);
        get diagnostics c = row_count;
        n := n + c;
    end loop;
    insert into pm_job_run (job, ended_at, rows) values ('purge_trash', now(), n);
    return n;
end $$;

-- Nightly burndown points for active sprints.
create or replace function public.pm_snapshot_sprints()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
    insert into pm_sprint_snapshot (owner, sprint_id, day, remaining_points, done_points)
    select s.owner, s.id, (now() at time zone coalesce(p.time_zone, 'Asia/Kolkata'))::date,
           coalesce(sum(t.story_points) filter (where t.category not in ('done','dropped')), 0),
           coalesce(sum(t.story_points) filter (where t.category = 'done'), 0)
    from pm_sprint s
    left join pm_profile p on p.owner = s.owner
    left join pm_task t on t.sprint_id = s.id and t.deleted_at is null
    where s.status = 'active' and s.deleted_at is null
    group by s.owner, s.id, p.time_zone
    on conflict (sprint_id, day) do update
        set remaining_points = excluded.remaining_points, done_points = excluded.done_points;
    get diagnostics n = row_count;
    insert into pm_job_run (job, ended_at, rows) values ('snapshot_sprints', now(), n);
    return n;
end $$;

revoke execute on function public.pm_purge_trash() from public, anon, authenticated;
revoke execute on function public.pm_snapshot_sprints() from public, anon, authenticated;
grant execute on function public.pm_apply_changeset(jsonb, text, text, text, uuid) to authenticated;
grant execute on function public.pm_undo_changeset(uuid) to authenticated;
grant execute on function public.pm_move_item(uuid, uuid, text, uuid, boolean, uuid) to authenticated;
grant execute on function public.pm_bootstrap() to authenticated;
grant usage, select on sequence public.pm_history_id_seq to authenticated;
