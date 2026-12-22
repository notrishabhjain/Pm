-- Sync that loses nothing: field-level merge, tags, due times, drops, repeats, permissions.
\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000131') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000131"}', false);
select pm_bootstrap();
insert into public.tasks (id, title, notes, priority, status, tags, source_type, created_at, updated_at, web_seen_at)
values ('m1', 'Send the deck', null, 'MEDIUM', 'ACTIVE', '{client}', 'NOTIFICATION', now(), now(), now());
\o

-- tags: one added here reaches the phone, and survives the phone's next edit
update pm_task set tags = tags || '{board}'::text[] where title = 'Send the deck';
do $$ begin
  assert (select tags from public.tasks where id = 'm1') = '{client,board}', 'a tag added here reaches the phone';
  assert (select web_changes -> 'tags' -> 'was' from public.tasks where id = 'm1') = '["client"]', 'with what the phone had before';
end $$;
-- the phone, which has read nothing since, renames the task and adds a tag of its own
update public.tasks set title = 'Send the final deck', tags = '{client,urgent-client}', updated_at = now(), web_seen_at = now() - interval '1 hour' where id = 'm1';
do $$ declare t pm_task; begin
  select * into t from pm_task where title = 'Send the final deck';
  assert t.id is not null, 'the phone''s title came over';
  assert 'board' = any(t.tags), 'the tag added here is still here';
  assert 'board' = any((select tags from public.tasks where id = 'm1')::text[]), 'and still waiting on the server for the phone';
end $$;
-- it reads the edit, merges, and pushes: nothing left waiting, both sets of tags on both sides
update public.tasks set tags = '{client,board,urgent-client}', updated_at = now(), web_seen_at = now() + interval '1 second' where id = 'm1';
do $$ declare t pm_task; begin
  select * into t from pm_task where title = 'Send the final deck';
  assert t.tags @> '{client,board,urgent-client}' and cardinality(t.tags) = 3, 'merged: ' || t.tags::text;
  assert (select web_changes from public.tasks where id = 'm1') = '{}', 'nothing left for the phone';
end $$;
update public.tasks set tags = '{board,urgent-client}', updated_at = now() where id = 'm1';
do $$ begin
  assert not ('client' = any((select tags from pm_task where title = 'Send the final deck')::text[])), 'a tag removed on the phone goes here too';
end $$;

-- a due date set here and a title typed on the phone, before either heard of the other
update pm_task set due_at = '2027-01-10T12:30:00Z', due_has_time = true where title = 'Send the final deck';
update public.tasks set title = 'Send the deck to the board', due_at = null, updated_at = now() + interval '1 minute', web_seen_at = now() - interval '1 hour' where id = 'm1';
do $$ declare t pm_task; r public.tasks; begin
  select * into t from pm_task where title = 'Send the deck to the board';
  select * into r from public.tasks where id = 'm1';
  assert t.due_at = '2027-01-10T12:30:00Z', 'the due date set here is kept here';
  assert r.due_at = '2027-01-10T12:30:00Z' and r.web_changes ? 'due_at', 'and on the server, for the phone to read';
  assert r.title = 'Send the deck to the board', 'with the phone''s title';
end $$;

-- a phone from before 1.48 sends whole rows and no web_seen_at: as it always was
update public.tasks set web_seen_at = null, title = 'Old phone', updated_at = now() + interval '2 minutes' where id = 'm1';
do $$ begin
  assert (select count(*) from pm_task where title = 'Old phone') = 1, 'old phones still sync';
  assert (select web_changes from public.tasks where id = 'm1') = '{}', 'and hold nothing back';
end $$;

-- a time added on the phone to a date-only task is a time here
update public.tasks set due_at = '2027-01-10T18:30:00Z', updated_at = now() + interval '3 minutes', web_seen_at = now() + interval '1 hour' where id = 'm1';
do $$ begin assert not (select due_has_time from pm_task where title = 'Old phone'), 'midnight in India is a date only'; end $$;
update public.tasks set due_at = '2027-01-10T09:30:00Z', updated_at = now() + interval '4 minutes' where id = 'm1';
do $$ begin assert (select due_has_time from pm_task where title = 'Old phone'), '3 pm is a time'; end $$;

-- dropped on the phone: Trash here; put back there: back here, with its new title
update public.tasks set status = 'DELETED', updated_at = now() + interval '5 minutes' where id = 'm1';
delete from public.tasks where id = 'm1';
do $$ begin
  assert (select deleted_at is not null from pm_task where title = 'Old phone'), 'dropped in both';
end $$;
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at, web_seen_at)
values ('m1', 'Back again', 'HIGH', 'ACTIVE', '{}', 'NOTIFICATION', now(), now() + interval '6 minutes', now());
do $$ declare t pm_task; begin
  select * into t from pm_task where title = 'Back again';
  assert t.id is not null and t.deleted_at is null and t.priority = 'P1', 'put back in both';
  assert (select state from pm_tm_link where tm_task_id = 'm1') = 'linked', 'and linked again';
end $$;
-- finished, then cleared off the phone: it stays in the record here
update public.tasks set status = 'COMPLETED', updated_at = now() + interval '7 minutes' where id = 'm1';
update public.tasks set status = 'DELETED', updated_at = now() + interval '8 minutes' where id = 'm1';
delete from public.tasks where id = 'm1';
do $$ begin assert (select deleted_at is null and category = 'done' from pm_task where title = 'Back again'), 'finished work is kept'; end $$;
-- "Erase everything" on the phone removes rows without dropping them: kept here
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at) values ('m2', 'Kept', 'LOW', 'ACTIVE', '{}', 'MANUAL', now(), now());
delete from public.tasks where id = 'm2';
do $$ begin assert (select deleted_at is null from pm_task where title = 'Kept'), 'erasing the phone does not erase this app'; end $$;

-- a repeating task made here, finished here while still queued: the next one is made, and queued instead
select pm_apply_changeset('[{"op":"create","entity":"task","id":"13000000-0000-0000-0000-000000000001","fields":{"title":"Weekly report","due_at":"2026-12-14T12:30:00Z","recurrence_rule":"WEEKLY"}}]') is not null;
update pm_task set category = 'done' where id = '13000000-0000-0000-0000-000000000001';
do $$ declare n uuid; begin
  select recurrence_spawned_id into n from pm_task where id = '13000000-0000-0000-0000-000000000001';
  assert n is not null, 'the next one is made';
  assert (select count(*) from public.web_new_tasks where id = '13000000-0000-0000-0000-000000000001') = 0, 'the finished one is not sent';
  assert (select count(*) from public.web_new_tasks where id = n::text) = 1, 'the next one is';
  -- the phone takes it, and finishes it there
  delete from public.web_new_tasks where id = n::text;
  insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at, web_origin_id, web_seen_at)
  values ('w1', 'Weekly report', 'MEDIUM', 'ACTIVE', '{}', 'MANUAL', now(), now(), n::text, now());
  assert (select state from pm_tm_link where pm_task_id = n) = 'linked', 'linked by its own id, not the finished one';
  update public.tasks set status = 'COMPLETED', updated_at = now() + interval '1 minute' where id = 'w1';
  assert (select category from pm_task where id = n) = 'done', 'done here too';
  assert (select count(*) from public.web_new_tasks q join pm_task t on t.id::text = q.id where t.title = 'Weekly report' and t.category = 'todo') = 1, 'and the one after that is on its way';
end $$;
-- one that repeats on the phone is left to the phone
insert into public.tasks (id, title, priority, status, tags, source_type, recurrence_rule, created_at, updated_at) values ('w2', 'Water plants', 'LOW', 'ACTIVE', '{}', 'MANUAL', 'DAILY', now(), now());
update pm_task set recurrence_rule = 'DAILY', due_at = now(), category = 'done' where title = 'Water plants';
do $$ begin assert (select count(*) from pm_task where title = 'Water plants') = 1, 'not made twice'; end $$;

-- a task finished before the phone took it, then reopened, is queued again
select pm_apply_changeset('[{"op":"create","entity":"task","id":"13000000-0000-0000-0000-000000000002","fields":{"title":"Reopen me"}}]') is not null;
update pm_task set category = 'done' where id = '13000000-0000-0000-0000-000000000002';
update pm_task set category = 'todo' where id = '13000000-0000-0000-0000-000000000002';
do $$ begin assert (select count(*) from public.web_new_tasks where id = '13000000-0000-0000-0000-000000000002') = 1, 'queued again'; end $$;

-- nothing of this app's can be called without signing in, and the sync's helpers by nobody
reset role;
do $$ declare v text; begin
  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.proname like 'pm\_%' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute');
  assert v is null, 'open to anyone: ' || v;
  assert not has_function_privilege('authenticated', 'pm_tm_log(uuid,text,uuid,text,text,text,jsonb)', 'execute');
  assert not has_function_privilege('authenticated', 'pm_tm_space_for(uuid,jsonb)', 'execute');
  assert has_function_privilege('authenticated', 'pm_tm_maybes()', 'execute');
end $$;
