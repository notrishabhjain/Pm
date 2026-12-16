-- Release 3: Shape Up, OKRs, report drafts, inbound capture, API tokens,
-- webhooks and TaskMind matters written from here.
\o /dev/null
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e7', 'me@example.com'),
                                         ('00000000-0000-0000-0000-0000000000e8', 'other@example.com') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e7"}', false);
select pm_bootstrap();

-- FR-MTH-11: a Shape Up project gets its own workflow; a cycle has a fixed end
select pm_apply_changeset('[
  {"op":"create","entity":"space","id":"00000000-0000-0000-0000-0000000e0001","fields":{"name":"Checkout","kind":"project","methodology":"shapeup"}},
  {"op":"create","entity":"sprint","id":"00000000-0000-0000-0000-0000000e0002","fields":{"space_id":"00000000-0000-0000-0000-0000000e0001","name":"Cycle 1","kind":"cycle","start_on":"2026-12-01","end_on":"2027-01-11"}},
  {"op":"create","entity":"bet","id":"00000000-0000-0000-0000-0000000e0003","fields":{"space_id":"00000000-0000-0000-0000-0000000e0001","cycle_id":"00000000-0000-0000-0000-0000000e0002","title":"One-tap reorder","appetite_weeks":6,"status":"bet"}},
  {"op":"create","entity":"bet","id":"00000000-0000-0000-0000-0000000e0004","fields":{"space_id":"00000000-0000-0000-0000-0000000e0001","cycle_id":"00000000-0000-0000-0000-0000000e0002","title":"Guest checkout","appetite_weeks":2,"status":"shipped"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-0000000e0005","fields":{"title":"Reorder button","space_id":"00000000-0000-0000-0000-0000000e0001","bet_id":"00000000-0000-0000-0000-0000000e0003"}}
]'::jsonb);
do $$
begin
  assert (select string_agg(name, ',' order by position) from pm_workflow_status where space_id = '00000000-0000-0000-0000-0000000e0001')
         = 'To do,Building,Blocked,Done,Cut', 'shape up workflow';
  -- before it starts the end can move
  perform pm_apply_changeset('[{"op":"update","entity":"sprint","id":"00000000-0000-0000-0000-0000000e0002","fields":{"end_on":"2027-01-12"}}]');
  perform pm_apply_changeset('[{"op":"update","entity":"sprint","id":"00000000-0000-0000-0000-0000000e0002","fields":{"status":"active"}}]');
  begin
    perform pm_apply_changeset('[{"op":"update","entity":"sprint","id":"00000000-0000-0000-0000-0000000e0002","fields":{"end_on":"2027-01-26"}}]');
    assert false, 'a started cycle cannot be extended';
  exception when sqlstate '22023' then null;
  end;
  -- the circuit breaker: unshipped bets go back to shaping when the cycle closes
  perform pm_apply_changeset('[{"op":"update","entity":"sprint","id":"00000000-0000-0000-0000-0000000e0002","fields":{"status":"closed"}}]');
  assert (select status = 'shaped' and cycle_id is null and breaker_note like 'Not shipped%' from pm_bet where id = '00000000-0000-0000-0000-0000000e0003'), 'breaker';
  assert (select status = 'shipped' and cycle_id is not null from pm_bet where id = '00000000-0000-0000-0000-0000000e0004'), 'shipped bet stays';
  -- a sprint (not a cycle) may still move
  perform pm_apply_changeset('[{"op":"create","entity":"sprint","id":"00000000-0000-0000-0000-0000000e0006","fields":{"space_id":"00000000-0000-0000-0000-0000000e0001","name":"S","start_on":"2027-01-01","end_on":"2027-01-14","status":"active"}}]');
  perform pm_apply_changeset('[{"op":"update","entity":"sprint","id":"00000000-0000-0000-0000-0000000e0006","fields":{"end_on":"2027-01-21"}}]');
end $$;

-- OKRs: a key result shows progress from its linked tasks, or from a number
select pm_apply_changeset('[
  {"op":"create","entity":"objective","id":"00000000-0000-0000-0000-0000000e0010","fields":{"title":"Faster checkout","period_start":"2027-01-01","period_end":"2027-03-31"}},
  {"op":"create","entity":"key_result","id":"00000000-0000-0000-0000-0000000e0011","fields":{"objective_id":"00000000-0000-0000-0000-0000000e0010","title":"Ship the three fixes"}},
  {"op":"create","entity":"key_result","id":"00000000-0000-0000-0000-0000000e0012","fields":{"objective_id":"00000000-0000-0000-0000-0000000e0010","title":"Median time","measure":"number","start_value":90,"target_value":30,"current_value":60,"unit":"s"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-0000000e0013","fields":{"title":"Fix 1","key_result_id":"00000000-0000-0000-0000-0000000e0011","category":"done"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-0000000e0014","fields":{"title":"Fix 2","key_result_id":"00000000-0000-0000-0000-0000000e0011"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-0000000e0015","fields":{"title":"Fix 3","key_result_id":"00000000-0000-0000-0000-0000000e0011"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-0000000e0016","fields":{"title":"Dropped","key_result_id":"00000000-0000-0000-0000-0000000e0011","category":"dropped"}}
]'::jsonb);
do $$
begin
  assert pm_kr_progress('00000000-0000-0000-0000-0000000e0011') = 0.333, 'one of three (dropped not counted)';
  assert pm_kr_progress('00000000-0000-0000-0000-0000000e0012') = 0.5, 'halfway down from 90 to 30';
end $$;

-- another user cannot point a task at my key result
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e8"}', false);
select pm_bootstrap();
do $$
begin
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"task","fields":{"title":"x","key_result_id":"00000000-0000-0000-0000-0000000e0011"}}]');
    assert false, 'foreign key result refused';
  exception when sqlstate '42501' then null;
  end;
  assert (select count(*) from pm_bet) = 0 and (select count(*) from pm_objective) = 0, 'RLS hides my bets and objectives';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e7"}', false);

-- FR-RPT-12: a schedule due now prepares one draft and one notification, once
select pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','create','entity','report_template',
  'id','00000000-0000-0000-0000-0000000e0020','fields',jsonb_build_object('name','Friday status','sections','["summary"]'::jsonb,
  'schedule',jsonb_build_object('on',true,'freq','weekly','day',extract(dow from now() at time zone 'Asia/Kolkata')::int,'at','00:00','period','this_week')))));
reset role;
select pm_collect_report_drafts();
select pm_collect_report_drafts();
set role authenticated;
do $$
declare v pm_report_draft;
begin
  assert (select count(*) from pm_report_draft) = 1, 'one draft';
  select * into v from pm_report_draft;
  assert v.preset = 'this_week' and v.name = 'Friday status' and v.reviewed_at is null, 'draft fields';
  assert (select url from pm_notification where kind = 'report_draft') = '/reports?draft=' || v.id, 'announced with a link';
  update pm_report_draft set content_md = '# Friday', built_at = now(), reviewed_at = now() where id = v.id;
  assert (select reviewed_at is not null from pm_report_draft where id = v.id), 'reviewed';
  begin
    insert into pm_report_draft (owner, template_id, name, preset, as_of_day) values (auth.uid(), '00000000-0000-0000-0000-0000000e0020', 'x', 'x', '2020-01-01');
    assert false, 'drafts are made by the schedule only';
  exception when insufficient_privilege then null;
  end;
end $$;

-- FR-INT-2: forward-to-inbox only from allowed senders; Slack by token; no duplicates
select pm_rotate_inbound_token();
update pm_profile set inbound_senders = array['Boss@Example.com'] where owner = auth.uid();
reset role;
do $$
declare
  v_tok text := (select inbound_token from pm_profile where owner = '00000000-0000-0000-0000-0000000000e7');
  r jsonb;
begin
  assert length(v_tok) >= 32, 'token';
  r := pm_inbound_add(v_tok, 'email', 'Stranger <x@spam.test>', 'Buy now');
  assert not (r ->> 'ok')::boolean, 'stranger refused';
  r := pm_inbound_add(v_tok, 'email', 'Me <ME@example.com>', 'Fwd: Send the deck', null, 'msg-1');
  assert (r ->> 'ok')::boolean, 'own address accepted: ' || r::text;
  r := pm_inbound_add(v_tok, 'email', 'boss@example.com', 'Budget by Friday', null, 'msg-2');
  assert (r ->> 'ok')::boolean, 'allow-listed sender accepted';
  r := pm_inbound_add(v_tok, 'email', 'boss@example.com', 'Budget by Friday', null, 'msg-2');
  assert (r ->> 'duplicate')::boolean, 'same message once';
  r := pm_inbound_add(v_tok, 'slack', 'U123', 'Can you review the PRD?', 'https://acme.slack.com/archives/C1/p1700000000000100', 'C1:1700000000.000100');
  assert (r ->> 'ok')::boolean, 'slack';
  r := pm_inbound_add('wrong-token-wrong-token-wrong-token', 'email', 'me@example.com', 'x');
  assert not (r ->> 'ok')::boolean, 'unknown address';
  assert (select count(*) from pm_inbox_item where owner = '00000000-0000-0000-0000-0000000000e7' and source in ('email','slack')) = 3, 'three items';
  assert (select source_url from pm_inbox_item where source = 'slack') like 'https://acme.slack.com/%', 'links to the source';
  assert (select count(*) from pm_inbound_log where not accepted) = 1, 'refusal logged';
end $$;
set role authenticated;

-- FR-INT-3: tokens are shown once, stored hashed, scoped, rate-limited and revocable
create temp table tok as select pm_create_api_token('Zapier', array['read','write'], 30) as j;
create temp table tok_ro as select pm_create_api_token('Reader', array['read'], 0) as j;
reset role;
do $$
declare
  v_tok  text := (select j ->> 'token' from tok);
  v_hash text := encode(sha256(convert_to(v_tok, 'UTF8')), 'hex');
  b jsonb;
  r jsonb;
  v_id uuid;
  i int;
begin
  assert v_tok like 'pmw_%' and length(v_tok) = 68, 'token shape';
  assert (select count(*) from pm_api_token where token_hash = v_hash) = 1, 'stored as a hash';
  assert not exists (select 1 from pm_api_token where token_hash = v_tok), 'never in clear';
  assert (select expires_at is null from pm_api_token where name = 'Reader'), 'no expiry when asked';
  b := pm_api_begin(v_hash, 'POST', '/v1/tasks');
  assert b ->> 'owner' = '00000000-0000-0000-0000-0000000000e7' and b -> 'scopes' ? 'write', 'begin';
  perform pm_api_end((b ->> 'call_id')::bigint, 201);
  -- writes go through the one door as the owner, with history
  r := pm_api_apply('00000000-0000-0000-0000-0000000000e7', '[{"op":"create","entity":"task","fields":{"title":"From Zapier"}}]');
  v_id := (r -> 'results' -> 0 ->> 'id')::uuid;
  assert (select owner from pm_task where id = v_id) = '00000000-0000-0000-0000-0000000000e7', 'owned by the token owner';
  assert (select source from pm_changeset where id = (select changeset_id from pm_history where entity_id = v_id limit 1)) = 'api', 'source api';
  -- not someone else's rows, not other entities, not ids
  begin
    perform pm_api_apply('00000000-0000-0000-0000-0000000000e8', jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,'fields',jsonb_build_object('title','hijack'))));
    assert false, 'foreign row refused';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform pm_api_apply('00000000-0000-0000-0000-0000000000e7', '[{"op":"create","entity":"space","fields":{"name":"x"}}]');
    assert false, 'spaces are not writable by API';
  exception when sqlstate '22023' then null;
  end;
  -- rate limit: 120 a minute
  for i in 1..119 loop perform pm_api_begin(v_hash, 'GET', '/v1/tasks'); end loop;
  assert pm_api_begin(v_hash, 'GET', '/v1/tasks') ->> 'error' = 'rate_limited', 'rate limited';
  assert (select count(*) from pm_api_call where status = 429) = 1, 'logged';
end $$;
set role authenticated;
select pm_revoke_api_token((select (j ->> 'id')::uuid from tok));
reset role;
do $$
begin
  assert pm_api_begin(encode(sha256(convert_to((select j ->> 'token' from tok), 'UTF8')), 'hex'), 'GET', '/v1/tasks') ->> 'error' = 'invalid_token', 'revoked';
end $$;
set role authenticated;

-- Webhooks: matching events are queued, signed delivery results recorded, 20 failures switch it off
do $$
declare v_hook uuid; v_n int;
begin
  begin
    perform pm_webhook_save(null, 'Bad', 'http://insecure.test/hook', array['task.*']);
    assert false, 'https only';
  exception when sqlstate '22023' then null;
  end;
  v_hook := pm_webhook_save(null, 'n8n', 'https://hooks.example.com/pm', array['task.completed','inbox.created']);
  assert length(pm_webhook_secret(v_hook)) = 64, 'secret';
  perform pm_apply_changeset('[{"op":"create","entity":"task","id":"00000000-0000-0000-0000-0000000e0030","fields":{"title":"Hooked"}}]');
  assert (select count(*) from pm_webhook_delivery) = 0, 'task.created not subscribed';
  perform pm_apply_changeset('[{"op":"update","entity":"task","id":"00000000-0000-0000-0000-0000000e0030","fields":{"category":"done"}}]');
  assert (select count(*) from pm_webhook_delivery where event = 'task.completed') = 1, 'completed queued';
  assert (select payload -> 'data' ->> 'title' from pm_webhook_delivery where event = 'task.completed') = 'Hooked', 'payload';
  assert (select not (payload -> 'data' ? 'owner') from pm_webhook_delivery where event = 'task.completed'), 'owner left out';
  perform pm_webhook_test(v_hook);
  assert (select count(*) from pm_webhook_delivery where event = 'ping') = 1, 'ping';
end $$;
reset role;
do $$
declare r record; v_hook uuid := (select id from pm_webhook limit 1); i int;
begin
  for r in select * from pm_webhook_claim(10) loop
    perform pm_webhook_result(r.id, case when r.event = 'ping' then 200 else 500 end, case when r.event = 'ping' then null else 'boom' end);
  end loop;
  assert (select state from pm_webhook_delivery where event = 'ping') = 'sent', 'sent';
  assert (select state = 'pending' and next_at > now() and attempts = 1 from pm_webhook_delivery where event = 'task.completed'), 'retry later';
  assert (select count(*) from pm_webhook_claim(10)) = 0, 'not due yet';
  for i in 1..20 loop
    insert into pm_webhook_delivery (owner, webhook_id, event, payload) select owner, id, 'ping', '{}' from pm_webhook where id = v_hook;
  end loop;
  for r in select * from pm_webhook_claim(50) loop perform pm_webhook_result(r.id, 503, 'down'); end loop;
  assert (select not active from pm_webhook where id = v_hook), 'switched off after 20 failures in a row';
end $$;

-- TaskMind: a task moved into a space paired with a matter is filed under it there
set role authenticated;
insert into public.matters (id, name, updated_at) values ('m-e1', 'Checkout', now());
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at)
values ('tm-e1', 'Write the brief', 'MEDIUM', 'ACTIVE', '{}', 'MANUAL', now() - interval '1 hour', now() - interval '1 hour');
do $$
declare v_id uuid := (select pm_task_id from pm_tm_link where tm_task_id = 'tm-e1');
begin
  assert v_id is not null, 'mirrored';
  perform pm_tm_set_mapping('matter', 'm-e1', '00000000-0000-0000-0000-0000000e0001');
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,
          'fields',jsonb_build_object('space_id','00000000-0000-0000-0000-0000000e0001'))));
  assert (select matter_id = 'm-e1' and web_updated_at is not null from public.tasks where id = 'tm-e1'), 'matter written';
  -- moving to a space with no matter leaves the filing alone
  perform pm_apply_changeset('[{"op":"create","entity":"space","id":"00000000-0000-0000-0000-0000000e0040","fields":{"name":"Loose"}}]');
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,
          'fields',jsonb_build_object('space_id','00000000-0000-0000-0000-0000000e0040'))));
  assert (select matter_id from public.tasks where id = 'tm-e1') = 'm-e1', 'never unfiled';
end $$;
