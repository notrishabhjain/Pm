-- Instant two-way sync: tasks made and completed on either side reach the
-- other, and the status and "Sync now" functions tell the truth.
\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1"}', false);
select pm_bootstrap();
\o

-- a task made in PM is queued for the phone at once
select pm_apply_changeset('[{"op":"create","entity":"task","id":"f1000000-0000-0000-0000-000000000001","fields":{"title":"Send the board deck","priority":"P1"}}]'::jsonb);
do $$ begin
  assert (select count(*) from public.web_new_tasks where id = 'f1000000-0000-0000-0000-000000000001') = 1, 'queued for the phone';
  assert (pm_tm_sync_status() ->> 'waiting')::int = 1, 'one change waiting for the phone';
end $$;

-- the phone drains the queue: creates the task, tells the server where it came from, clears the row
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at, web_origin_id)
values ('tm-f1', 'Send the board deck', 'HIGH', 'ACTIVE', '{}', 'MANUAL', now(), now(), 'f1000000-0000-0000-0000-000000000001');
delete from public.web_new_tasks where id = 'f1000000-0000-0000-0000-000000000001';
do $$ begin
  assert (select state from pm_tm_link where pm_task_id = 'f1000000-0000-0000-0000-000000000001') = 'linked', 'linked by origin';
  assert (select count(*) from pm_task where title = 'Send the board deck') = 1, 'no duplicate on the PM side';
  assert (pm_tm_sync_status() ->> 'waiting')::int = 0, 'nothing waiting once the phone has it';
end $$;

-- completing it in PM completes it on the phone, and is waiting until the phone applies it
select pm_apply_changeset('[{"op":"update","entity":"task","id":"f1000000-0000-0000-0000-000000000001","fields":{"category":"done"}}]'::jsonb);
do $$ begin
  assert (select status from public.tasks where id = 'tm-f1') = 'COMPLETED', 'completed on the phone side';
  assert (pm_tm_sync_status() ->> 'waiting')::int = 1, 'the completion is waiting for the phone';
end $$;
-- the phone applies it (its own copy is stamped later than the edit) and pushes
update public.tasks set updated_at = now() + interval '2 seconds' where id = 'tm-f1';
do $$ begin
  assert (pm_tm_sync_status() ->> 'waiting')::int = 0, 'applied by the phone';
  assert (select category from pm_task where id = 'f1000000-0000-0000-0000-000000000001') = 'done', 'still done here';
end $$;

-- the other way: reopened on the phone, then completed on the phone
update public.tasks set status = 'ACTIVE', updated_at = now() + interval '4 seconds' where id = 'tm-f1';
do $$ begin
  assert (select category from pm_task where id = 'f1000000-0000-0000-0000-000000000001') <> 'done', 'reopened on the phone shows here';
end $$;
update public.tasks set status = 'COMPLETED', updated_at = now() + interval '6 seconds' where id = 'tm-f1';
do $$ begin
  assert (select category from pm_task where id = 'f1000000-0000-0000-0000-000000000001') = 'done', 'completed on the phone shows here';
end $$;

-- Sync now brings a diverged copy level: an edit that never travelled (made
-- while the outbound trigger was skipped) is sent, and nothing else changes
select set_config('pm.sync_dir', 'out', false);
update public.tasks set updated_at = now() - interval '1 minute', web_updated_at = null where id = 'tm-f1';
select set_config('pm.sync_dir', 'in', false);
update pm_task set title = 'Send the board deck today' where id = 'f1000000-0000-0000-0000-000000000001';
select set_config('pm.sync_dir', '', false);
do $$
declare r jsonb;
begin
  assert (select title from public.tasks where id = 'tm-f1') = 'Send the board deck', 'precondition: the phone copy is behind';
  r := pm_tm_sync_now();
  assert (r ->> 'sent')::int = 1, 'one edit sent';
  assert (select title from public.tasks where id = 'tm-f1') = 'Send the board deck today', 'phone copy brought level';
  assert pm_tm_sync_now() ->> 'sent' = '0', 'a second run changes nothing';
  assert (r ->> 'connected')::boolean, 'connected';
end $$;

-- status reads the phone's pulse from its matters
\o /dev/null
select set_config('pm.sync_dir', '', false);
\o
do $$ begin
  assert (pm_tm_sync_status() -> 'last_phone_sync') = 'null'::jsonb, 'no pulse before the phone has synced';
end $$;
