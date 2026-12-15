-- =============================================================================
-- PM Workspace - AI key storage (FR-AI-1, FR-AI-7, FR-AUT-5)
-- =============================================================================
--
-- The key is written once into Supabase Vault and never read back by the
-- browser: pm_ai_provider keeps only its last four characters. Only the `ai`
-- Edge Function, running with the service role, can read the key, through
-- pm_ai_get_key(). Saving or removing a key needs a password sign-in within
-- the last ten minutes, checked here on the server from the session's JWT.
-- =============================================================================

-- A password (or TOTP) sign-in within the last ten minutes.
create or replace function public.pm_recent_auth(p_seconds int default 600)
returns boolean language sql stable as $$
    select exists (
        select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
        where a ->> 'method' in ('password','totp','mfa/totp')
          and (a ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - p_seconds)
$$;

create or replace function public.pm_ai_save_key(
    p_kind text, p_base_url text, p_model text, p_key text, p_is_backup boolean default false
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_uid    uuid := auth.uid();
    v_row    pm_ai_provider;
    v_secret uuid;
    v_name   text;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if not pm_recent_auth() then
        raise exception 'enter your password again to change the AI key' using errcode = 'PM401';
    end if;
    if p_kind not in ('openai_compatible','anthropic') then raise exception 'unknown provider' using errcode = '22023'; end if;
    if coalesce(length(trim(p_model)), 0) = 0 then raise exception 'model is required' using errcode = '22023'; end if;
    if p_kind = 'openai_compatible' and (p_base_url is null or p_base_url !~ '^https://[^\s/]+') then
        raise exception 'base URL must start with https://' using errcode = '22023';
    end if;
    select * into v_row from pm_ai_provider where owner = v_uid and is_backup = coalesce(p_is_backup, false);

    if p_key is not null and length(trim(p_key)) > 0 then
        if length(p_key) < 8 or length(p_key) > 500 or p_key ~ '\s' then
            raise exception 'that does not look like an API key' using errcode = '22023';
        end if;
        v_name := 'pm_ai_' || v_uid::text || case when p_is_backup then '_backup' else '_primary' end;
        if v_row.vault_secret_id is not null then
            perform vault.update_secret(v_row.vault_secret_id, p_key);
            v_secret := v_row.vault_secret_id;
        else
            select id into v_secret from vault.secrets where name = v_name;
            if v_secret is not null then
                perform vault.update_secret(v_secret, p_key);
            else
                v_secret := vault.create_secret(p_key, v_name, 'PM Workspace AI key');
            end if;
        end if;
    elsif v_row.id is null then
        raise exception 'an API key is required' using errcode = '22023';
    else
        v_secret := v_row.vault_secret_id;
    end if;

    insert into pm_ai_provider (owner, kind, base_url, model, vault_secret_id, key_last4, is_backup)
    values (v_uid, p_kind, nullif(trim(p_base_url), ''), trim(p_model), v_secret,
            case when p_key is not null and length(trim(p_key)) > 0 then right(p_key, 4) else v_row.key_last4 end,
            coalesce(p_is_backup, false))
    on conflict (owner, is_backup) do update
        set kind = excluded.kind, base_url = excluded.base_url, model = excluded.model,
            vault_secret_id = excluded.vault_secret_id, key_last4 = excluded.key_last4, updated_at = now();
    return jsonb_build_object('saved', true, 'key_last4',
        (select key_last4 from pm_ai_provider where owner = v_uid and is_backup = coalesce(p_is_backup, false)));
end $$;

-- Removing the key stops all AI at once.
create or replace function public.pm_ai_delete_key(p_is_backup boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_secret uuid;
begin
    if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if not pm_recent_auth() then
        raise exception 'enter your password again to remove the AI key' using errcode = 'PM401';
    end if;
    delete from pm_ai_provider where owner = v_uid and is_backup = coalesce(p_is_backup, false)
    returning vault_secret_id into v_secret;
    if v_secret is not null then delete from vault.secrets where id = v_secret; end if;
end $$;

-- Service role only: the ai Edge Function reads the key here.
create or replace function public.pm_ai_get_key(p_owner uuid, p_is_backup boolean default false)
returns text language sql stable security definer set search_path = public as $$
    select d.decrypted_secret
    from pm_ai_provider p join vault.decrypted_secrets d on d.id = p.vault_secret_id
    where p.owner = p_owner and p.is_backup = coalesce(p_is_backup, false)
$$;

create or replace function public.pm_ai_usage_today(p_owner uuid default auth.uid())
returns jsonb language sql stable security definer set search_path = public as $$
    select jsonb_build_object(
        'tokens', coalesce(sum(l.tokens_in + l.tokens_out), 0),
        'calls', count(*),
        'cap', coalesce((select ai_daily_cap_tokens from pm_profile where owner = p_owner), 200000))
    from pm_ai_call_log l
    left join pm_profile p on p.owner = l.owner
    where l.owner = p_owner
      and p_owner = coalesce(auth.uid(), p_owner)
      and (l.at at time zone coalesce(p.time_zone, 'Asia/Kolkata'))::date
          = (now() at time zone coalesce(p.time_zone, 'Asia/Kolkata'))::date
$$;

-- Keep the last 100 calls (FR-AI-7); older rows keep only their token counts.
create or replace function public.pm_ai_trim_log(p_owner uuid)
returns void language sql security definer set search_path = public as $$
    update pm_ai_call_log set text_sent = null, raw_reply = null
    where owner = p_owner and text_sent is not null
      and id not in (select id from pm_ai_call_log where owner = p_owner order by at desc limit 100)
$$;

revoke execute on function public.pm_ai_get_key(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.pm_ai_trim_log(uuid) from public, anon, authenticated;
grant execute on function public.pm_ai_get_key(uuid, boolean) to service_role;
grant execute on function public.pm_ai_trim_log(uuid) to service_role;
grant execute on function public.pm_ai_save_key(text, text, text, text, boolean) to authenticated;
grant execute on function public.pm_ai_delete_key(boolean) to authenticated;
grant execute on function public.pm_ai_usage_today(uuid) to authenticated, service_role;
grant execute on function public.pm_recent_auth(int) to authenticated;
