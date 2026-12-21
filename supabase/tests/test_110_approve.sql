-- A maybe approved here is a task here at once, and the phone's copy links to it.
\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f3') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f3"}', false);
select pm_bootstrap();
\o

insert into public.review_items (id, owner, title, notes, priority, evidence, source_type, source_label, occurred_at, state, created_at)
values ('rv-ap1', '00000000-0000-0000-0000-0000000000f3', 'Send Asha the signed SOW', 'She needs it before the Friday review',
        'HIGH', 'please send the signed SOW', 'NOTIFICATION', 'Asha (WhatsApp)', now(), 'PENDING', now()),
       ('rv-ap2', '00000000-0000-0000-0000-0000000000f3', 'Book the team offsite venue', null,
        'MEDIUM', null, 'CALL', 'Call with Ravi', now(), 'PENDING', now());

-- approving makes the task here straight away, on the list, not queued back out
select pm_tm_approve('rv-ap1') is not null as approved \gset
do $$
declare t pm_task;
begin
  select * into t from pm_task where title = 'Send Asha the signed SOW';
  assert t.id is not null, 'the task exists here at once';
  assert not t.tm_inbox and t.category = 'todo' and t.priority = 'P1', 'decided, open, high';
  assert t.notes = 'She needs it before the Friday review', 'notes carried';
  assert (select web_decision from public.review_items where id = 'rv-ap1') = 'APPROVED', 'the phone is told';
  assert (select web_origin_id from public.review_items where id = 'rv-ap1') = t.id::text, 'with the id to link to';
  assert not exists (select 1 from public.web_new_tasks where id = t.id::text), 'not queued as a second new task';
  assert (select state from pm_tm_link where pm_task_id = t.id) = 'pending', 'waiting for the phone copy';
  assert not exists (select 1 from jsonb_array_elements(pm_tm_maybes()) e where e ->> 'id' = 'rv-ap1'), 'no longer a maybe';
end $$;

-- approving twice does nothing the second time
do $$ begin assert pm_tm_approve('rv-ap1') is null, 'already decided'; end $$;

-- the phone applies the decision and sends its copy with the origin id: linked, not duplicated
insert into public.tasks (id, title, priority, status, tags, source_type, web_origin_id, created_at, updated_at)
values ('tm-ap1', 'Send Asha the signed SOW.', 'HIGH', 'ACTIVE', '{}', 'REVIEW',
        (select web_origin_id from public.review_items where id = 'rv-ap1'), now(), now());
do $$ begin
  assert (select count(*) from pm_task where title ilike 'Send Asha the signed SOW%') = 1, 'one task, not two';
  assert (select state from pm_tm_link where tm_task_id = 'tm-ap1') = 'linked', 'linked to the phone copy';
end $$;

-- an older phone that sends no origin is matched by title
select pm_tm_approve('rv-ap2', 'Book the offsite venue') is not null as approved2 \gset
insert into public.tasks (id, title, priority, status, tags, source_type, created_at, updated_at)
values ('tm-ap2', 'Book the offsite venue', 'MEDIUM', 'ACTIVE', '{}', 'REVIEW', now(), now());
do $$ begin
  assert (select count(*) from pm_task where title = 'Book the offsite venue') = 1, 'matched by title, one task';
  assert (select state from pm_tm_link where tm_task_id = 'tm-ap2') = 'linked', 'linked';
end $$;

-- Today holds more than five now
do $$ begin
  assert (select focus_size from pm_profile limit 1) >= 10, 'a bigger default';
end $$;
update pm_profile set focus_size = 25;
do $$ begin assert (select focus_size from pm_profile limit 1) = 25, 'up to 30 allowed'; end $$;
