\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000e5'), ('00000000-0000-0000-0000-0000000000f6') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e5"}', false);
select pm_bootstrap();

-- FR-AUT-5: saving a key needs a fresh password sign-in
do $$ begin
  perform pm_ai_save_key('anthropic', null, 'claude-sonnet-5-5', 'sk-ant-test-1234567890abcd');
  raise exception 'expected reauth';
exception when sqlstate 'PM401' then null;
end $$;
select set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-0000000000e5','amr',json_build_array(json_build_object('method','password','timestamp',extract(epoch from now())::bigint)))::text, false);
do $$
declare r jsonb;
begin
  r := pm_ai_save_key('anthropic', null, 'claude-sonnet-5-5', 'sk-ant-test-1234567890abcd');
  assert r ->> 'key_last4' = 'abcd', 'last four only';
  assert (select key_last4 from pm_ai_provider) = 'abcd', 'provider row';
  -- model change without a new key keeps the key
  perform pm_ai_save_key('anthropic', null, 'claude-opus-5-5', null);
  assert (select model = 'claude-opus-5-5' and key_last4 = 'abcd' from pm_ai_provider), 'kept key';
  begin
    perform pm_ai_save_key('openai_compatible', 'http://insecure', 'gpt', 'abcdefgh12345');
    raise exception 'expected https refusal';
  exception when sqlstate '22023' then null;
  end;
end $$;
-- the browser cannot read the key
do $$ begin
  perform pm_ai_get_key(auth.uid());
  raise exception 'browser read the key';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from vault.decrypted_secrets;
  raise exception 'browser read vault';
exception when insufficient_privilege then null;
end $$;
reset role;
set role service_role;
do $$ begin
  assert pm_ai_get_key('00000000-0000-0000-0000-0000000000e5') = 'sk-ant-test-1234567890abcd', 'function reads the key';
end $$;
reset role;
set role authenticated;
select pm_ai_delete_key();
do $$ begin
  assert (select count(*) from pm_ai_provider) = 0, 'removed';
end $$;
reset role;
do $$ begin assert (select count(*) from vault.secrets where name like 'pm_ai_00000000-0000-0000-0000-0000000000e5%') = 0, 'vault row removed'; end $$;

-- reminders fire once
set role authenticated;
select pm_apply_changeset(jsonb_build_array(
  jsonb_build_object('op','create','entity','task','fields',jsonb_build_object('title','Pay rent','reminder_at', now() - interval '1 minute')),
  jsonb_build_object('op','create','entity','commitment','fields',jsonb_build_object('direction','owe','what','Send notes','due_at', now() + interval '30 minutes'))));
reset role;
select pm_collect_reminders();
select pm_collect_reminders();
set role authenticated;
do $$ begin
  assert (select count(*) from pm_notification where kind = 'task_reminder') = 1, 'one task reminder';
  assert (select count(*) from pm_notification where kind = 'commitment_due') = 1, 'one commitment reminder';
end $$;

-- search finds partial words and other item types, only my own
do $$ begin
  assert (select count(*) from pm_search('rent')) >= 1, 'task found';
  assert (select entity from pm_search('notes') limit 1) = 'commitment', 'commitment found';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f6"}', false);
do $$ begin
  assert (select count(*) from pm_search('rent')) = 0, 'not another user';
end $$;

-- jobs run as the scheduler
reset role;
select pm_purge_trash();
select pm_snapshot_sprints();
