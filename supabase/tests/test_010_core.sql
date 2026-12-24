-- Core: bootstrap, one door, history, undo, conflicts, recurrence,
-- commitments, sprints and row-level security.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b2') on conflict do nothing;

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);

select pm_bootstrap();
select pm_bootstrap();  -- twice is harmless
do $$ begin
  assert (select count(*) from pm_space where kind = 'personal' and domain = 'personal') = 4, 'four personal areas';
  assert (select count(*) from pm_space where kind = 'personal' and domain = 'work') = 3, 'three work areas';
  assert (select count(*) from pm_workflow_status) = 42, 'six statuses per starter area';
end $$;

\o /dev/null
-- a scrum project through the one door
select pm_apply_changeset('[{"op":"create","entity":"space","id":"10000000-0000-0000-0000-000000000001","fields":{"name":"Payments","methodology":"scrum","tm_sync":false}}]');
do $$ begin
  assert (select count(*) from pm_workflow_status where space_id = '10000000-0000-0000-0000-000000000001') = 7, 'scrum has 7 statuses';
  assert (select string_agg(name, ',' order by position) from pm_workflow_status where space_id = '10000000-0000-0000-0000-000000000001')
         = 'To do,In progress,In review,Blocked,Waiting,Done,Dropped', 'scrum workflow order';
end $$;

-- a task gets the first To do status
select pm_apply_changeset('[{"op":"create","entity":"task","id":"20000000-0000-0000-0000-000000000001","fields":{"title":"Write API spec","space_id":"10000000-0000-0000-0000-000000000001","priority":"P1","story_points":3}}]');
do $$
declare t pm_task;
begin
  select * into t from pm_task where id = '20000000-0000-0000-0000-000000000001';
  assert t.category = 'todo' and t.status_id is not null, 'default status';
  assert t.owner = auth.uid(), 'owner defaults to the signed-in user';
  assert (select count(*) from pm_history where entity_id = t.id and action = 'create') = 1, 'history create';
end $$;

-- drag to In review: category doing, started_at stamped, one history row
do $$
declare v_status uuid; t pm_task;
begin
  select id into v_status from pm_workflow_status where space_id = '10000000-0000-0000-0000-000000000001' and name = 'In review';
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id','20000000-0000-0000-0000-000000000001',
    'fields', jsonb_build_object('status_id', v_status, 'rank', 'a5'))), 'user', 'drag', 'Move');
  select * into t from pm_task where id = '20000000-0000-0000-0000-000000000001';
  assert t.category = 'doing' and t.started_at is not null and t.rank = 'a5', 'moved';
  assert (select actor from pm_history where entity_id = t.id order by id desc limit 1) = 'user', 'actor';
end $$;

-- stale base_version is refused (no silent overwrite)
do $$
begin
  perform pm_apply_changeset('[{"op":"update","entity":"task","id":"20000000-0000-0000-0000-000000000001","base_version":1,"fields":{"title":"stale"}}]');
  raise exception 'expected a conflict';
exception when sqlstate 'PM409' then null;
end $$;

-- delete then undo restores; AI changes are marked as AI
do $$
declare r jsonb; cs uuid;
begin
  r := pm_apply_changeset('[{"op":"delete","entity":"task","id":"20000000-0000-0000-0000-000000000001"}]');
  assert (select deleted_at is not null from pm_task where id = '20000000-0000-0000-0000-000000000001'), 'in trash';
  perform pm_undo_changeset((r ->> 'changeset_id')::uuid);
  assert (select deleted_at is null from pm_task where id = '20000000-0000-0000-0000-000000000001'), 'restored';

  r := pm_apply_changeset('[{"op":"update","entity":"task","id":"20000000-0000-0000-0000-000000000001","fields":{"priority":"P0","title":"Write API spec v2"}}]', 'ai', 'command_bar', 'AI: raise');
  cs := (r ->> 'changeset_id')::uuid;
  assert (select actor from pm_history where changeset_id = cs limit 1) = 'ai', 'history marks AI';
  perform pm_undo_changeset(cs);
  assert (select priority = 'P1' and title = 'Write API spec' from pm_task where id = '20000000-0000-0000-0000-000000000001'), 'AI set undone in one step';
end $$;

-- undo refuses when the item changed after the set
do $$
declare r jsonb;
begin
  r := pm_apply_changeset('[{"op":"update","entity":"task","id":"20000000-0000-0000-0000-000000000001","fields":{"notes":"a"}}]');
  perform pm_apply_changeset('[{"op":"update","entity":"task","id":"20000000-0000-0000-0000-000000000001","fields":{"notes":"b"}}]');
  begin
    perform pm_undo_changeset((r ->> 'changeset_id')::uuid);
    raise exception 'expected refusal';
  exception when sqlstate 'PM409' then null;
  end;
end $$;

-- unknown columns and protected columns are ignored; unknown entities refused
do $$
begin
  perform pm_apply_changeset('[{"op":"update","entity":"task","id":"20000000-0000-0000-0000-000000000001","fields":{"owner":"00000000-0000-0000-0000-0000000000b2","nonsense":1}}]');
  assert (select owner from pm_task where id = '20000000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-0000000000a1', 'owner unchanged';
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"users","fields":{}}]');
    raise exception 'expected refusal';
  exception when sqlstate '22023' then null;
  end;
end $$;

-- recurrence: completing spawns the next once; reopening removes the copy
do $$
declare r jsonb; t pm_task; n pm_task; v_done uuid;
begin
  perform pm_apply_changeset('[{"op":"create","entity":"task","id":"20000000-0000-0000-0000-000000000002","fields":{"title":"Weekly report","space_id":"10000000-0000-0000-0000-000000000001","due_at":"2026-12-14T12:30:00Z","recurrence_rule":"WEEKLY"}}]');
  select id into v_done from pm_workflow_status where space_id = '10000000-0000-0000-0000-000000000001' and category = 'done';
  r := pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id','20000000-0000-0000-0000-000000000002','fields',jsonb_build_object('status_id',v_done))));
  select * into t from pm_task where id = '20000000-0000-0000-0000-000000000002';
  assert t.category = 'done' and t.done_at is not null and t.recurrence_spawned_id is not null, 'done + spawned';
  select * into n from pm_task where id = t.recurrence_spawned_id;
  assert n.due_at = '2026-12-21T12:30:00Z' and n.category = 'todo' and n.recurrence_rule = 'WEEKLY', 'next occurrence a week later';
  -- completing again (no reopen) does not spawn twice
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id','20000000-0000-0000-0000-000000000002','fields',jsonb_build_object('status_id',v_done))));
  assert (select count(*) from pm_task where title like 'Weekly report%' and deleted_at is null) = 2, 'still two';
  -- undo the completion: the untouched copy goes
  perform pm_undo_changeset((r ->> 'changeset_id')::uuid);
  assert (select count(*) from pm_task where title like 'Weekly report%' and deleted_at is null) = 1, 'copy removed on reopen';
end $$;

do $$ begin
  assert pm_next_due('DAILY', '2026-01-31T04:00:00Z', null) = '2026-02-01T04:00:00Z', 'daily';
  assert pm_next_due('MONTHLY', '2026-01-31T04:00:00Z', null) = '2026-02-28T04:00:00Z', 'monthly clamps';
  assert pm_next_due('CUSTOM:3d', '2026-01-01T04:00:00Z', null) = '2026-01-04T04:00:00Z', 'custom days';
  assert pm_next_due('CUSTOM:2w', '2026-01-01T04:00:00Z', null) = '2026-01-15T04:00:00Z', 'custom weeks';
  assert pm_next_due('AFTER:5d', '2026-01-01T04:00:00Z', '2026-01-10T15:00:00Z') = '2026-01-15T04:00:00Z', 'after completion keeps time of day';
  assert pm_next_due('junk', now(), now()) is null, 'junk rule';
end $$;

-- sub-tasks: at most three levels
do $$
begin
  perform pm_apply_changeset('[
    {"op":"create","entity":"task","id":"30000000-0000-0000-0000-000000000001","fields":{"title":"Epic","item_type":"epic"}},
    {"op":"create","entity":"task","id":"30000000-0000-0000-0000-000000000002","fields":{"title":"Story","item_type":"story","parent_task_id":"30000000-0000-0000-0000-000000000001"}},
    {"op":"create","entity":"task","id":"30000000-0000-0000-0000-000000000003","fields":{"title":"Task","parent_task_id":"30000000-0000-0000-0000-000000000002"}},
    {"op":"create","entity":"task","id":"30000000-0000-0000-0000-000000000004","fields":{"title":"Sub","item_type":"subtask","parent_task_id":"30000000-0000-0000-0000-000000000003"}}]');
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"task","fields":{"title":"Too deep","parent_task_id":"30000000-0000-0000-0000-000000000004"}}]');
    raise exception 'expected depth refusal';
  exception when sqlstate '22023' then null;
  end;
end $$;

-- commitments: renegotiating records the change and counts the slip
do $$
declare c pm_commitment;
begin
  perform pm_apply_changeset('[{"op":"create","entity":"person","id":"40000000-0000-0000-0000-000000000001","fields":{"name":"Asha","importance":"key"}},
    {"op":"create","entity":"commitment","id":"50000000-0000-0000-0000-000000000001","fields":{"direction":"owe","what":"Send the deck","person_id":"40000000-0000-0000-0000-000000000001","due_at":"2026-12-16T12:30:00Z"}}]');
  perform pm_apply_changeset('[{"op":"update","entity":"commitment","id":"50000000-0000-0000-0000-000000000001","fields":{"due_at":"2026-12-18T12:30:00Z","_reason":"waiting for numbers","_requested_by":"me"}}]');
  select * into c from pm_commitment where id = '50000000-0000-0000-0000-000000000001';
  assert c.slip_count = 1 and c.status = 'renegotiated', 'slip counted';
  assert (select reason from pm_commitment_change where commitment_id = c.id) = 'waiting for numbers', 'reason recorded';
  perform pm_apply_changeset('[{"op":"update","entity":"commitment","id":"50000000-0000-0000-0000-000000000001","fields":{"status":"kept"}}]');
  assert (select closed_at is not null from pm_commitment where id = c.id), 'closed';
end $$;

-- sprints: one active per project
do $$
begin
  perform pm_apply_changeset('[{"op":"create","entity":"sprint","fields":{"name":"S1","space_id":"10000000-0000-0000-0000-000000000001","status":"active"}}]');
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"sprint","fields":{"name":"S2","space_id":"10000000-0000-0000-0000-000000000001","status":"active"}}]');
    raise exception 'expected unique violation';
  exception when unique_violation then null;
  end;
end $$;

-- deliverables stamp delivery
do $$
declare d uuid := gen_random_uuid();
begin
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','create','entity','deliverable','id',d,'fields',jsonb_build_object('name','PRD','space_id','10000000-0000-0000-0000-000000000001'))));
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','deliverable','id',d,'fields',jsonb_build_object('status','accepted'))));
  assert (select delivered_at is not null and accepted_at is not null from pm_deliverable where id = d), 'stamped';
end $$;

-- ===== second user: sees nothing, changes nothing =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2"}', false);
do $$ begin
  assert (select count(*) from pm_task) = 0, 'B sees no tasks';
  assert (select count(*) from pm_space) = 0, 'B sees no spaces';
  assert (select count(*) from pm_history) = 0, 'B sees no history';
  assert (select count(*) from pm_changeset) = 0, 'B sees no change sets';
end $$;
do $$ begin
  perform pm_apply_changeset('[{"op":"update","entity":"task","id":"20000000-0000-0000-0000-000000000001","fields":{"title":"hacked"}}]');
  raise exception 'expected not found';
exception when sqlstate 'P0002' then null;
end $$;
do $$ begin
  perform pm_bootstrap();
  perform pm_apply_changeset('[{"op":"create","entity":"task","fields":{"title":"x","space_id":"10000000-0000-0000-0000-000000000001"}}]');
  raise exception 'expected refusal';
exception when sqlstate '42501' then null;
end $$;
do $$ begin
  update pm_task set title = 'hacked' where id = '20000000-0000-0000-0000-000000000001';
  assert not found, 'direct update blocked by RLS';
end $$;

-- anon sees nothing and cannot call the door
reset role;
set role anon;
do $$ begin
  perform 1 from pm_task;
  raise exception 'anon read allowed';
exception when insufficient_privilege then null;
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', false);
set role authenticated;
do $$ begin
  assert (select title from pm_task where id = '20000000-0000-0000-0000-000000000001') = 'Write API spec', 'A unchanged';
end $$;
