\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a7'), ('00000000-0000-0000-0000-0000000000b8') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a7"}', false);
select pm_bootstrap();

-- per-feature AI switches: insert, then update in place
do $$ begin
  perform pm_ai_set_feature('plan_day', false, null);
  perform pm_ai_set_feature('plan_day', true, '  Keep it short  ');
  assert (select count(*) from pm_ai_setting where feature = 'plan_day') = 1, 'one row per feature';
  assert (select enabled and prompt_override = 'Keep it short' from pm_ai_setting where feature = 'plan_day'), 'updated and trimmed';
  perform pm_ai_set_feature('plan_day', true, '   ');
  assert (select prompt_override is null from pm_ai_setting where feature = 'plan_day'), 'blank override clears';
end $$;

-- notifications: mark one, then all; never another person's
reset role;
insert into pm_notification (owner, kind, title, entity_id, fire_at) values
  ('00000000-0000-0000-0000-0000000000a7', 'task_due', 'one', gen_random_uuid(), now()),
  ('00000000-0000-0000-0000-0000000000a7', 'task_due', 'two', gen_random_uuid(), now()),
  ('00000000-0000-0000-0000-0000000000b8', 'task_due', 'theirs', gen_random_uuid(), now());
set role authenticated;
do $$
declare v uuid;
begin
  select id into v from pm_notification where title = 'one';
  assert pm_notifications_read(v) = 1, 'one marked';
  assert pm_notifications_read(null) = 1, 'the rest marked';
  assert pm_notifications_read(null) = 0, 'nothing left';
end $$;
reset role;
do $$ begin
  assert (select read_at is null from pm_notification where title = 'theirs'), 'other owner untouched';
end $$;

-- anon cannot call them
set role anon;
do $$ begin
  perform pm_ai_set_feature('x', true, null);
  raise exception 'anon called pm_ai_set_feature';
exception when insufficient_privilege then null;
end $$;
reset role;
\o
