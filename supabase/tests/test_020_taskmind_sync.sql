-- Two-way sync with TaskMind, simulating the phone's pushes, tombstones and
-- queue draining exactly as SyncEngine / SyncPull do them.
\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c3'), ('00000000-0000-0000-0000-0000000000d4') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3"}', false);
select pm_bootstrap();

-- FR-SYN-1: a task captured on the phone arrives, unfiled, with its evidence
insert into public.tasks (id, title, notes, priority, status, tags, source_type, source_label, evidence, created_at, updated_at, area, planned_for)
values ('tm-1', 'Call the bank', 'about the loan', 'HIGH', 'ACTIVE', '{}', 'WHATSAPP', 'WhatsApp: Ravi', 'pls call the bank tmrw', now(), now(), 'Money', current_date);
do $$
declare t pm_task;
begin
  select p.* into t from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1';
  assert t.id is not null, 'mirrored';
  assert t.space_id is null and t.priority = 'P1' and t.evidence = 'pls call the bank tmrw' and t.source_type = 'taskmind', 'fields';
  assert t.area = 'Money' and t.planned_for = current_date, 'area and Today date';
  assert (select state from pm_tm_link where tm_task_id = 'tm-1') = 'linked', 'linked';
  assert (select count(*) from public.web_new_tasks) = 0, 'a mirrored task is not echoed back as new';
end $$;

-- repeated pushes create no duplicates, and an unchanged push changes nothing
update public.tasks set updated_at = now() where id = 'tm-1';
update public.tasks set updated_at = now() where id = 'tm-1';
do $$ begin
  assert (select count(*) from pm_task where source_type = 'taskmind') = 1, 'no duplicates';
  assert (select count(*) from pm_history h join pm_tm_link l on l.pm_task_id = h.entity_id where l.tm_task_id = 'tm-1') = 1, 'no empty history';
end $$;

-- FR-SYN-4 inbound: phone edits the due date and title
update public.tasks set title = 'Call the bank re loan', due_at = '2026-12-20T05:30:00Z', updated_at = now() where id = 'tm-1';
do $$ begin
  assert (select title = 'Call the bank re loan' and due_at = '2026-12-20T05:30:00Z' from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1'), 'inbound edit';
  assert (select actor from pm_history h join pm_tm_link l on l.pm_task_id = h.entity_id where l.tm_task_id = 'tm-1' order by h.id desc limit 1) = 'taskmind', 'history says TaskMind';
end $$;

-- FR-SYN-3/4 outbound: Done here completes it there as a web edit
do $$
declare v_id uuid; v_before timestamptz;
begin
  select pm_task_id into v_id from pm_tm_link where tm_task_id = 'tm-1';
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,'fields',jsonb_build_object('category','done','due_at','2026-12-21T05:30:00Z'))));
  assert (select status = 'COMPLETED' and due_at = '2026-12-21T05:30:00Z' and web_updated_at is not null from public.tasks where id = 'tm-1'), 'outbound edit';
  assert (select count(*) from pm_sync_log where tm_task_id = 'tm-1' and direction = 'in' and outcome = 'applied') = 1, 'our own write was not mirrored back';
end $$;

-- the phone applies the web edit and pushes back the same values later: no change, no conflict
update public.tasks set updated_at = now() where id = 'tm-1';
do $$ begin
  assert (select count(*) from pm_sync_log where outcome = 'conflict') = 0, 'no conflict on echo';
end $$;

-- Waiting here adds the waiting-on tag there, keeping the phone's other tags; reopening clears it
do $$
declare v_id uuid;
begin
  update public.tasks set tags = '{finance}', status = 'COMPLETED', updated_at = now() where id = 'tm-1';
  select pm_task_id into v_id from pm_tm_link where tm_task_id = 'tm-1';
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,'fields',jsonb_build_object('category','waiting'))));
  assert (select status = 'ACTIVE' and tags = '{finance,waiting-on}' from public.tasks where id = 'tm-1'), 'waiting tag added';
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,'fields',jsonb_build_object('category','dropped'))));
  assert (select status = 'ARCHIVED' and tags = '{finance}' from public.tasks where id = 'tm-1'), 'archived, tag removed';
end $$;

-- reverse direction for each status
update public.tasks set status = 'ACTIVE', tags = '{finance,waiting-on}', updated_at = now() + interval '1 second' where id = 'tm-1';
do $$ begin
  assert (select category from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1') = 'waiting', 'waiting from tag';
  assert (select tags from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1') = '{finance}', 'tag not duplicated as a PM tag';
end $$;
update public.tasks set status = 'COMPLETED', tags = '{finance}', updated_at = now() + interval '2 second' where id = 'tm-1';
do $$ begin
  assert (select category from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1') = 'done', 'done';
end $$;

-- FR-SYN-5: both sides edit; the later edit wins and the loser is logged
do $$
declare v_id uuid;
begin
  select pm_task_id into v_id from pm_tm_link where tm_task_id = 'tm-1';
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,'fields',jsonb_build_object('title','Edited here'))));
end $$;
-- the phone's edit happened earlier (its updatedAt is older), it only reaches us now
update public.tasks set title = 'Edited on phone', updated_at = now() - interval '1 hour', web_updated_at = now() - interval '2 hour' where id = 'tm-1';
do $$ begin
  assert (select title from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1') = 'Edited here', 'later edit (here) kept';
  assert (select lost_value ->> 'title' from pm_sync_log where outcome = 'conflict' order by id desc limit 1) = 'Edited on phone', 'loser logged';
  assert (select count(*) from pm_history where action = 'conflict_lost') = 1, 'loser in history';
end $$;
-- a later phone edit wins
update public.tasks set title = 'Phone wins', updated_at = now() + interval '1 minute' where id = 'tm-1';
do $$ begin
  assert (select title from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1') = 'Phone wins', 'later phone edit applied';
end $$;

-- FR-SYN-6: PM-only fields survive any number of phone edits
do $$
declare v_id uuid; v_space uuid;
begin
  select pm_task_id into v_id from pm_tm_link where tm_task_id = 'tm-1';
  select id into v_space from pm_space where name = 'Money';
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,'fields',jsonb_build_object('space_id',v_space,'story_points',5,'item_type','story'))));
  update public.tasks set notes = 'n1', updated_at = now() + interval '2 minute' where id = 'tm-1';
  update public.tasks set notes = 'n2', updated_at = now() + interval '3 minute' where id = 'tm-1';
  assert (select space_id = v_space and story_points = 5 and item_type = 'story' and notes = 'n2' from pm_task where id = v_id), 'PM-only fields untouched';
end $$;

-- FR-SYN-2: a task created here is queued for the phone under our id
do $$
declare v_space uuid;
begin
  select id into v_space from pm_space where name = 'Home';
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','create','entity','task','id','60000000-0000-0000-0000-000000000001','fields',jsonb_build_object('title','Fix the tap','space_id',v_space,'priority','P0','due_at','2026-12-17T04:30:00Z'))));
  assert (select title = 'Fix the tap' and priority = 'URGENT' and due_at = '2026-12-17T04:30:00Z' from public.web_new_tasks where id = '60000000-0000-0000-0000-000000000001'), 'queued';
  assert (select state from pm_tm_link where pm_task_id = '60000000-0000-0000-0000-000000000001') = 'pending', 'pending link';
  -- edited and moved to Waiting while still in the queue
  perform pm_apply_changeset('[{"op":"update","entity":"task","id":"60000000-0000-0000-0000-000000000001","fields":{"title":"Fix the kitchen tap","category":"waiting"}}]');
  assert (select title from public.web_new_tasks where id = '60000000-0000-0000-0000-000000000001') = 'Fix the kitchen tap', 'queue row kept current';
end $$;
-- the phone drains the queue: creates its own task (new id), deletes the queue row, pushes
delete from public.web_new_tasks where id = '60000000-0000-0000-0000-000000000001';
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at)
values ('tm-2', 'Fix the kitchen tap', 'URGENT', 'ACTIVE', '{}', 'MANUAL', now(), now());
do $$ begin
  assert (select tm_task_id from pm_tm_link where pm_task_id = '60000000-0000-0000-0000-000000000001') = 'tm-2', 'linked by title until web_origin_id exists';
  assert (select count(*) from pm_task where title = 'Fix the kitchen tap') = 1, 'no duplicate here';
  assert (select tags from public.tasks where id = 'tm-2') = '{waiting-on}', 'state set while queued was sent on link';
end $$;

-- a space set to PM only sends nothing
do $$ begin
  perform pm_apply_changeset('[{"op":"create","entity":"space","id":"70000000-0000-0000-0000-000000000001","fields":{"name":"Secret","tm_sync":false}},
                               {"op":"create","entity":"task","fields":{"title":"PM only task","space_id":"70000000-0000-0000-0000-000000000001"}}]');
  assert (select count(*) from public.web_new_tasks where title = 'PM only task') = 0, 'not queued';
end $$;

-- with TaskMind's planned web_origin_id column the link is exact
reset role;
alter table public.tasks add column if not exists web_origin_id text;
set role authenticated;
do $$ begin
  perform pm_apply_changeset('[{"op":"create","entity":"task","id":"60000000-0000-0000-0000-000000000002","fields":{"title":"Same title"}},
                               {"op":"create","entity":"task","id":"60000000-0000-0000-0000-000000000003","fields":{"title":"Same title"}}]');
end $$;
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at, web_origin_id)
values ('tm-3', 'Same title', 'MEDIUM', 'ACTIVE', '{}', 'MANUAL', now(), now(), '60000000-0000-0000-0000-000000000003');
do $$ begin
  assert (select tm_task_id from pm_tm_link where pm_task_id = '60000000-0000-0000-0000-000000000003') = 'tm-3', 'exact link by origin id';
  assert (select tm_task_id from pm_tm_link where pm_task_id = '60000000-0000-0000-0000-000000000002') is null, 'the other stays pending';
end $$;

-- deleted on the phone: pushed as DELETED, then the row removed
update public.tasks set status = 'DELETED', updated_at = now() + interval '10 minute' where id = 'tm-3';
delete from public.tasks where id = 'tm-3';
do $$ begin
  assert (select deleted_at is not null from pm_task where id = '60000000-0000-0000-0000-000000000003'), 'moved to Trash';
  assert (select state from pm_tm_link where pm_task_id = '60000000-0000-0000-0000-000000000003') = 'unlinked', 'unlinked';
end $$;

-- FR-SYN-10: "Erase everything" removes rows without DELETED: tasks here stay
delete from public.tasks where id = 'tm-2';
do $$ begin
  assert (select deleted_at is null from pm_task where id = '60000000-0000-0000-0000-000000000001'), 'kept';
  assert (select state from pm_tm_link where pm_task_id = '60000000-0000-0000-0000-000000000001') = 'unlinked', 'marked unlinked';
end $$;

-- FR-SYN-8: pause stops both ways; resume catches up, later edit winning
select pm_tm_set_paused(true);
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at)
values ('tm-4', 'Made while paused', 'LOW', 'ACTIVE', '{}', 'MANUAL', now(), now());
update public.tasks set notes = 'paused phone edit', updated_at = now() + interval '20 minute' where id = 'tm-1';
do $$ begin
  assert (select count(*) from pm_tm_link where tm_task_id = 'tm-4') = 0, 'nothing in while paused';
  perform pm_apply_changeset('[{"op":"create","entity":"task","id":"60000000-0000-0000-0000-000000000009","fields":{"title":"Here while paused"}}]');
  assert (select count(*) from public.web_new_tasks where id = '60000000-0000-0000-0000-000000000009') = 0, 'nothing out while paused';
end $$;
select pm_tm_set_paused(false);
do $$ begin
  assert (select count(*) from pm_tm_link where tm_task_id = 'tm-4') = 1, 'caught up in';
  assert (select count(*) from public.web_new_tasks where id = '60000000-0000-0000-0000-000000000009') = 1, 'caught up out';
  assert (select notes from pm_task p join pm_tm_link l on l.pm_task_id = p.id where l.tm_task_id = 'tm-1') = 'paused phone edit', 'edit applied on resume';
end $$;

-- FR-SYN-7: matters map to projects; a new matter raises one Inbox prompt
insert into public.matters (id, name, updated_at) values ('m-1', 'Website relaunch', now());
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at, matter_id)
values ('tm-5', 'Brief the agency', 'MEDIUM', 'ACTIVE', '{}', 'MANUAL', now(), now(), 'm-1'),
       ('tm-6', 'Review mockups', 'MEDIUM', 'ACTIVE', '{}', 'MANUAL', now(), now(), 'm-1');
do $$
declare n int;
begin
  assert (select count(*) from pm_inbox_item where source_ref = 'matter:m-1') = 1, 'one prompt';
  assert (select tm_label from pm_tm_mapping where kind = 'matter' and tm_value = 'm-1') = 'Website relaunch', 'listed for mapping';
  perform pm_apply_changeset('[{"op":"create","entity":"space","id":"70000000-0000-0000-0000-000000000002","fields":{"name":"Website"}}]');
  n := pm_tm_set_mapping('matter', 'm-1', '70000000-0000-0000-0000-000000000002');
  assert n = 2, 'both filed';
  assert (select count(*) from public.web_new_tasks where title in ('Brief the agency','Review mockups')) = 0, 'filing is not echoed';
end $$;

-- re-sync and unlink
do $$
declare v_id uuid;
begin
  select pm_task_id into v_id from pm_tm_link where tm_task_id = 'tm-5';
  assert pm_tm_resync(v_id) in ('same','applied'), 'resync';
  perform pm_tm_unlink(v_id);
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','update','entity','task','id',v_id,'fields',jsonb_build_object('title','Only here now'))));
  assert (select title from public.tasks where id = 'tm-5') = 'Brief the agency', 'unlinked: not sent';
  assert exists (select 1 from pm_task where id = v_id), 'neither copy deleted';
end $$;

-- an error inside our trigger never blocks the phone's push
reset role;
alter table public.pm_tm_link add constraint test_break check (tm_task_id <> 'tm-boom');
set role authenticated;
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at)
values ('tm-boom', 'boom', 'MEDIUM', 'ACTIVE', '{}', 'MANUAL', now(), now());
do $$ begin
  assert exists (select 1 from public.tasks where id = 'tm-boom'), 'push succeeded';
  assert exists (select 1 from pm_sync_log where tm_task_id = 'tm-boom' and outcome = 'error'), 'error logged';
end $$;
reset role;
alter table public.pm_tm_link drop constraint test_break;

-- someone who never opened this app: TaskMind behaves exactly as before
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d4"}', false);
set role authenticated;
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at)
values ('tm-other', 'Not a PM user', 'MEDIUM', 'ACTIVE', '{}', 'MANUAL', now(), now());
do $$ begin
  assert (select count(*) from pm_task) = 0, 'nothing created';
  assert (select count(*) from pm_sync_log) = 0, 'nothing logged';
end $$;
