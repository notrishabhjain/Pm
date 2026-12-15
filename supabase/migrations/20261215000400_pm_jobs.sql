-- =============================================================================
-- PM Workspace - reminders, search, realtime and schedules
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Reminders (FR-NTF-1): turn due reminders into notifications, once each.
-- The unique index on (owner, kind, entity_id, fire_at) means running this
-- twice, or from two schedulers at once, never fires anything twice.
-- -----------------------------------------------------------------------------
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
revoke execute on function public.pm_collect_reminders() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Global search (FR-SRC-1): one call across every item type. Trigram
-- similarity covers partial words and Devanagari (NFR-PERF-3).
-- -----------------------------------------------------------------------------
create index if not exists pm_commitment_what_trgm on public.pm_commitment using gin (what gin_trgm_ops);
create index if not exists pm_deliverable_name_trgm on public.pm_deliverable using gin (name gin_trgm_ops);
create index if not exists pm_note_title_trgm on public.pm_note using gin (title gin_trgm_ops);
create index if not exists pm_note_body_trgm on public.pm_note using gin (body gin_trgm_ops);
create index if not exists pm_person_name_trgm on public.pm_person using gin (name gin_trgm_ops);

create or replace function public.pm_search(p_q text, p_limit int default 40)
returns table (entity text, id uuid, title text, snippet text, space_id uuid, score real)
language sql stable security invoker set search_path = public, extensions as $$
    with q as (select lower(trim(p_q)) as s)
    select * from (
        select 'task'::text, t.id, t.title, left(coalesce(t.notes, ''), 140), t.space_id,
               greatest(similarity(lower(t.title), q.s), case when lower(t.title) like '%' || q.s || '%' then 0.6 else 0 end
                        , case when lower(coalesce(t.notes,'')) like '%' || q.s || '%' then 0.35 else 0 end)::real
        from pm_task t, q where t.deleted_at is null and (lower(t.title) like '%' || q.s || '%' or lower(coalesce(t.notes,'')) like '%' || q.s || '%' or t.title % q.s)
        union all
        select 'commitment', c.id, c.what, coalesce(c.source_quote, ''), c.space_id,
               greatest(similarity(lower(c.what), q.s), case when lower(c.what) like '%' || q.s || '%' then 0.6 else 0 end)::real
        from pm_commitment c, q where c.deleted_at is null and (lower(c.what) like '%' || q.s || '%' or c.what % q.s)
        union all
        select 'deliverable', d.id, d.name, left(coalesce(d.acceptance, ''), 140), d.space_id,
               greatest(similarity(lower(d.name), q.s), case when lower(d.name) like '%' || q.s || '%' then 0.6 else 0 end)::real
        from pm_deliverable d, q where d.deleted_at is null and (lower(d.name) like '%' || q.s || '%' or d.name % q.s)
        union all
        select 'person', p.id, p.name, coalesce(p.organisation, '') || ' ' || coalesce(p.role, ''), null::uuid,
               greatest(similarity(lower(p.name), q.s), case when lower(p.name) like '%' || q.s || '%' then 0.7 else 0 end)::real
        from pm_person p, q where p.deleted_at is null and (lower(p.name) like '%' || q.s || '%' or p.name % q.s)
        union all
        select 'note', n.id, n.title, left(n.body, 140), n.space_id,
               greatest(similarity(lower(n.title), q.s), case when lower(n.title) like '%' || q.s || '%' then 0.6
                        when lower(n.body) like '%' || q.s || '%' then 0.4 else 0 end)::real
        from pm_note n, q where n.deleted_at is null and (lower(n.title) like '%' || q.s || '%' or lower(n.body) like '%' || q.s || '%')
        union all
        select 'decision', d.id, d.title, left(coalesce(d.context, ''), 140), d.space_id,
               case when lower(d.title) like '%' || q.s || '%' then 0.6 else similarity(lower(d.title), q.s) end::real
        from pm_decision d, q where d.deleted_at is null and (lower(d.title) like '%' || q.s || '%' or lower(coalesce(d.context,'')) like '%' || q.s || '%')
        union all
        select 'raid', r.id, r.title, left(coalesce(r.description, ''), 140), r.space_id,
               case when lower(r.title) like '%' || q.s || '%' then 0.6 else similarity(lower(r.title), q.s) end::real
        from pm_raid_item r, q where r.deleted_at is null and (lower(r.title) like '%' || q.s || '%' or lower(coalesce(r.description,'')) like '%' || q.s || '%')
        union all
        select 'space', s.id, s.name, coalesce(s.goal, ''), s.id,
               case when lower(s.name) like '%' || q.s || '%' then 0.8 else similarity(lower(s.name), q.s) end::real
        from pm_space s, q where s.deleted_at is null and lower(s.name) like '%' || q.s || '%'
    ) r(entity, id, title, snippet, space_id, score)
    where length((select s from q)) > 0
    order by score desc, title
    limit greatest(1, least(p_limit, 200))
$$;
grant execute on function public.pm_search(text, int) to authenticated;

-- -----------------------------------------------------------------------------
-- Realtime: the browser refreshes when the phone or another tab changes data
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        foreach t in array array['pm_task','pm_space','pm_commitment','pm_deliverable','pm_inbox_item','pm_notification',
                                 'pm_sprint','pm_workflow_status','pm_raid_item','pm_decision','pm_note','pm_status_update',
                                 'pm_person','pm_sync_log'] loop
            if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
                execute format('alter publication supabase_realtime add table public.%I', t);
            end if;
        end loop;
    end if;
end $$;

-- -----------------------------------------------------------------------------
-- Schedules, when pg_cron is available (enable it under Database, Extensions)
-- -----------------------------------------------------------------------------
do $$
begin
    if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
        begin
            create extension if not exists pg_cron;
        exception when others then
            raise notice 'pg_cron not enabled: %', sqlerrm;
        end;
    end if;
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        perform cron.schedule('pm-collect-reminders', '* * * * *', 'select public.pm_collect_reminders()');
        perform cron.schedule('pm-purge-trash', '30 21 * * *', 'select public.pm_purge_trash()');          -- 03:00 IST
        perform cron.schedule('pm-snapshot-sprints', '25 18 * * *', 'select public.pm_snapshot_sprints()'); -- 23:55 IST
    end if;
end $$;
