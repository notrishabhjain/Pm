-- Small RPCs the web app needs beyond the one door.

-- Per-feature AI switches and prompt overrides (FR-AI-9). A setting, not an
-- item, so it does not go through pm_apply_changeset; written here so the
-- browser never inserts into a table directly.
create or replace function public.pm_ai_set_feature(p_feature text, p_enabled boolean, p_prompt text default null)
returns void language sql security invoker set search_path = public as $$
    insert into pm_ai_setting (owner, feature, enabled, prompt_override, updated_at)
    values (auth.uid(), p_feature, p_enabled, nullif(trim(coalesce(p_prompt, '')), ''), now())
    on conflict (owner, feature) do update
       set enabled = excluded.enabled, prompt_override = excluded.prompt_override, updated_at = now();
$$;

-- Mark notifications read (one, or all when p_id is null).
create or replace function public.pm_notifications_read(p_id uuid default null)
returns int language sql security invoker set search_path = public as $$
    with u as (
        update pm_notification set read_at = now()
         where owner = auth.uid() and read_at is null and (p_id is null or id = p_id)
        returning 1)
    select count(*)::int from u;
$$;

revoke execute on function public.pm_ai_set_feature(text, boolean, text) from public, anon;
revoke execute on function public.pm_notifications_read(uuid) from public, anon;
grant execute on function public.pm_ai_set_feature(text, boolean, text) to authenticated;
grant execute on function public.pm_notifications_read(uuid) to authenticated;
