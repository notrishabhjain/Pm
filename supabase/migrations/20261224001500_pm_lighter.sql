-- Integrations nobody used are gone from the app: email-in, Slack, link
-- previews (Jira, Linear, GitHub) and calendar feeds. This removes the
-- database functions behind them, so nothing outside can call them any more.
--
-- Their tables stay, with whatever is in them. Dropping a table cannot be
-- undone, and an empty one costs nothing. The one exception is pm_external_ref,
-- which no version of the app ever used: it goes only if it is empty.

drop function if exists public.pm_inbound_add(text, text, text, text, text, text);
drop function if exists public.pm_inbound_owner(text);
drop function if exists public.pm_rotate_inbound_token();
drop function if exists public.pm_save_link_preview(uuid, text, text, text, text, text, boolean, text);
drop function if exists public.pm_integration_secret(uuid, text);
drop function if exists public.pm_set_integration(text, text, jsonb);
drop function if exists public.pm_clear_integration(text);

-- Drags go through pm_apply_changeset; only a test still called this.
drop function if exists public.pm_move_item(uuid, uuid, text, uuid, boolean, uuid);

do $$
begin
    if to_regclass('public.pm_external_ref') is not null then
        if not exists (select 1 from public.pm_external_ref) then
            drop table public.pm_external_ref;
        end if;
    end if;
end $$;

-- The schedule that woke the calendar function. It may belong to another
-- database role, in which case it is left alone: it calls a function that no
-- longer exists, which does nothing.
do $$
declare j record;
begin
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        for j in select jobid from cron.job where command like '%/functions/v1/calendar%' loop
            begin
                perform cron.unschedule(j.jobid);
            exception when others then
                raise notice 'calendar schedule % left in place: %', j.jobid, sqlerrm;
            end;
        end loop;
    end if;
exception when others then
    raise notice 'schedules not checked: %', sqlerrm;
end $$;
