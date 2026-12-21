-- "Your day" is one list on the phone and here.
--
-- TaskMind plans a task for a day with planned_for, which syncs both ways.
-- PM's Today used its own focus_on, which never reached the phone, so a task
-- planned on the phone was missing from PM's Today and the other way round.
-- The app now treats either mark as "on the day" (the later of the two when
-- both are set) and sets both when you plan here. The morning and evening
-- briefs count the same way.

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
                  + (select count(*) from pm_commitment c, today where c.owner = p_owner and c.deleted_at is null
                     and c.direction = 'owed' and c.status in ('open','at_risk','renegotiated') and (c.due_at at time zone p_tz)::date <= today.d),
        'owe',      (select count(*) from pm_commitment c, today where c.owner = p_owner and c.deleted_at is null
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
revoke execute on function public.pm_brief_counts(uuid, text) from public, anon, authenticated;
