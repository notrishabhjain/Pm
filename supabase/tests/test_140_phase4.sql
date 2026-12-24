-- Phase 4: people and promises fill themselves in from the phone's tasks.
\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f6'), ('00000000-0000-0000-0000-0000000000f7') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f6"}', false);
select pm_bootstrap();
reset role;

-- names ---------------------------------------------------------------------
do $$ declare r record; begin
  assert pm_name_key('Sharma Ji') = 'sharma' and pm_name_key(' Mr. Sharma  sir ') = 'sharma' and pm_name_key('!!') is null, 'one name';
  select * into r from pm_tm_who('Sharma Ji in Project Alpha - WhatsApp'); assert r.person = 'Sharma Ji' and r.grp = 'Project Alpha', 'group';
  select * into r from pm_tm_who('Call with Amit - Sales - 14:32'); assert r.person = 'Amit - Sales' and r.grp is null, format('call: %s', r.person);
  select * into r from pm_tm_who('RAHUL - WhatsApp'); assert r.person = 'RAHUL', 'saved in capitals';
  select * into r from pm_tm_who('Priya Shah - Gmail'); assert r.person = 'Priya Shah', 'mail from a person';
  assert (select bool_and((pm_tm_who(l)).person is null) from unnest(array[
    '+91 98765 43210 - WhatsApp', 'HDFCBK - Messages', 'VM-AIRTEL - Messages', 'HDFC Bank - WhatsApp', 'Zomato - Gmail', 'x@y.com - Email',
    'No-Reply Desk - Email', 'Unknown - WhatsApp', 'Voice note', 'Imported transcript', '', null]) l), 'not people';
end $$;

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f6"}', false);
\o
-- people --------------------------------------------------------------------
insert into public.people (id, name, phone, updated_at) values ('p1', 'Priya Sharma', '+919876543210', now());
insert into public.tasks (id, title, priority, status, tags, source_type, source_label, evidence, inbox, due_at, created_at, updated_at) values
 ('ph1', 'Priya to send the revised quote', 'MEDIUM', 'ACTIVE', '{waiting-on}', 'NOTIFICATION', 'Priya Sharma - WhatsApp', 'I will send it Friday', true, now() + interval '2 days', now(), now()),
 ('ph2', 'Send the deck to Amit', 'HIGH', 'ACTIVE', '{promised}', 'CALL', 'Call with Amit - 14:32', 'I will send you the deck', false, now() + interval '1 day', now(), now()),
 ('ph3', 'Rahul to share the logs', 'MEDIUM', 'ACTIVE', '{waiting-on}', 'NOTIFICATION', 'Amit in SRE - WhatsApp', null, false, null, now(), now()),
 ('ph4', 'Pay the card bill', 'MEDIUM', 'ACTIVE', '{}', 'NOTIFICATION', 'HDFC Bank - Messages', null, false, null, now(), now());
do $$ begin
  assert not exists (select 1 from pm_person where name = 'Priya Sharma'), 'nobody is added for a task not yet kept';
  assert not exists (select 1 from pm_commitment where what like 'Priya%'), 'nor a promise';
  assert (select count(*) from pm_person) = 1, 'only Amit so far';
  assert (select waiting_person_id from pm_task where title like 'Rahul%') is null, 'Rahul is not known, and it is not Amit''s';
end $$;
-- kept: the person appears with the number, and so does the promise
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"tm_inbox":false}}]', (select id from pm_task where title like 'Priya%'))::jsonb) \g /dev/null
do $$ declare p pm_person; c pm_commitment; t pm_task; begin
  select * into p from pm_person where name = 'Priya Sharma';
  assert p.phone = '+919876543210', 'with the number';
  select * into t from pm_task where title like 'Priya%';
  assert t.waiting_person_id = p.id and t.from_person_id = p.id, 'waiting on Priya';
  select * into c from pm_commitment where source_ref = t.id::text;
  assert c.direction = 'owed' and c.person_id = p.id and c.source_type = 'task' and c.due_at = t.due_at and c.source_quote = 'I will send it Friday', 'owed by Priya';
  assert exists (select 1 from pm_link where from_id = c.id and to_id = t.id and kind = 'delivers'), 'linked';
  select * into c from pm_commitment where what = 'Send the deck to Amit';
  assert c.direction = 'owe' and c.person_id = (select id from pm_person where name = 'Amit'), 'owed to Amit';
  assert not exists (select 1 from pm_commitment where what like 'Pay%'), 'a plain task is not a promise';
end $$;

-- the same person under another spelling, a rename kept, a typed number kept
update pm_person set name = 'Priya S (Acme)' where name = 'Priya Sharma';
insert into public.tasks (id, title, priority, status, source_type, source_label, inbox, created_at, updated_at)
values ('ph5', 'Review the contract', 'MEDIUM', 'ACTIVE', 'CALL', 'Call with Priya Sharma Ji - 10:00', false, now(), now());
update public.people set phone = '+919999999999', updated_at = now() where id = 'p1';
do $$ begin
  assert (select count(*) from pm_person where name ilike 'priya%') = 1, 'not added twice';
  assert (select from_person_id from pm_task where title = 'Review the contract') = (select id from pm_person where name = 'Priya S (Acme)'), 'found by the phone''s name';
  assert (select phone from pm_person where name = 'Priya S (Acme)') = '+919999999999', 'a new number from the phone follows';
end $$;
update pm_person set phone = '12345' where name = 'Priya S (Acme)';
update public.people set phone = '+918888888888', updated_at = now() where id = 'p1';
do $$ begin assert (select phone from pm_person where name = 'Priya S (Acme)') = '12345', 'a number you typed stays'; end $$;

-- promise follows task ------------------------------------------------------
update public.tasks set status = 'COMPLETED', completed_at = now(), updated_at = now() + interval '1 second' where id = 'ph1';
do $$ begin assert (select status from pm_commitment where what like 'Priya%') = 'kept', 'done on the phone: kept'; end $$;
update public.tasks set status = 'ACTIVE', completed_at = null, updated_at = now() + interval '2 seconds' where id = 'ph1';
do $$ begin assert (select status from pm_commitment where what like 'Priya%') = 'open', 'reopened'; end $$;
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"category":"todo"}}]', (select id from pm_task where title like 'Priya%'))::jsonb) \g /dev/null
do $$ begin
  assert (select status from pm_commitment where what like 'Priya%') = 'cancelled', 'yours after all: no longer owed to you';
  assert (select waiting_person_id from pm_task where title like 'Priya%') is null, 'and it waits on nobody';
  assert (select category from pm_task where title like 'Priya%') = 'todo', 'the task itself stays';
end $$;
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"category":"waiting"}}]', (select id from pm_task where title like 'Priya%'))::jsonb) \g /dev/null
do $$ begin assert (select status from pm_commitment where what like 'Priya%') = 'open', 'waiting again: owed again, the same promise'; end $$;

-- task follows promise, and the phone hears of it ---------------------------
select pm_apply_changeset(format('[{"op":"update","entity":"commitment","id":"%s","fields":{"due_at":"2030-01-05T18:29:00Z"}}]', (select id from pm_commitment where what like 'Send the deck%'))::jsonb) \g /dev/null
do $$ begin
  assert (select due_at from public.tasks where id = 'ph2') = '2030-01-05T18:29:00Z', 'a new date reaches the phone';
  assert (select slip_count from pm_commitment where what like 'Send the deck%') = 1, 'and counts as moved';
end $$;
select pm_apply_changeset(format('[{"op":"update","entity":"commitment","id":"%s","fields":{"status":"kept"}}]', (select id from pm_commitment where what like 'Send the deck%'))::jsonb) \g /dev/null
do $$ begin
  assert (select category from pm_task where title like 'Send the deck%') = 'done', 'kept here: the task is done';
  assert (select status from public.tasks where id = 'ph2') = 'COMPLETED', 'on the phone too';
end $$;
select pm_apply_changeset(format('[{"op":"update","entity":"commitment","id":"%s","fields":{"status":"open"}}]', (select id from pm_commitment where what like 'Send the deck%'))::jsonb) \g /dev/null
do $$ begin assert (select category from pm_task where title like 'Send the deck%') = 'todo', 'and back'; end $$;

-- a promise removed stays removed; the task stays
select pm_apply_changeset(format('[{"op":"delete","entity":"commitment","id":"%s"}]', (select id from pm_commitment where what like 'Send the deck%'))::jsonb) \g /dev/null
update public.tasks set title = 'Send the new deck to Amit', updated_at = now() + interval '5 seconds' where id = 'ph2';
do $$ begin
  assert (select count(*) from pm_commitment where deleted_at is null and direction = 'owe') = 0, 'not made again';
  assert (select deleted_at from pm_task where title = 'Send the new deck to Amit') is null, 'the task is untouched';
end $$;

-- one linked by hand is not doubled, and is kept with its task
select pm_apply_changeset('[{"op":"create","entity":"commitment","id":"00000000-0000-4000-8000-00000000c001","fields":{"direction":"owed","what":"Signed NDA"}},
  {"op":"create","entity":"task","id":"00000000-0000-4000-8000-00000000a001","fields":{"title":"Get the NDA back"}},
  {"op":"create","entity":"link","fields":{"from_type":"commitment","from_id":"00000000-0000-4000-8000-00000000c001","to_type":"task","to_id":"00000000-0000-4000-8000-00000000a001","kind":"delivers"}}]'::jsonb) \g /dev/null
update pm_task set waiting_person_id = (select id from pm_person where name = 'Amit'), category = 'waiting' where id = '00000000-0000-4000-8000-00000000a001';
update pm_task set category = 'done' where id = '00000000-0000-4000-8000-00000000a001';
do $$ begin
  assert not exists (select 1 from pm_commitment where source_ref = '00000000-0000-4000-8000-00000000a001'), 'no second promise';
  assert (select status from pm_commitment where id = '00000000-0000-4000-8000-00000000c001') = 'kept', 'kept';
end $$;

-- looks done: "not done" removes the mark on the phone; done answers it
update public.tasks set tags = tags || '{maybe-done}', updated_at = now() + interval '6 seconds' where id in ('ph4', 'ph5');
do $$ begin assert (select 'maybe-done' = any (tags) from pm_task where title = 'Pay the card bill'), 'arrives'; end $$;
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"tags":[]}},{"op":"update","entity":"task","id":"%s","fields":{"category":"done"}}]',
  (select id from pm_task where title = 'Pay the card bill'), (select id from pm_task where title = 'Review the contract'))::jsonb) \g /dev/null
do $$ begin
  assert (select not 'maybe-done' = any (tags) from public.tasks where id = 'ph4'), 'not done: cleared on the phone';
  assert (select status = 'COMPLETED' and not 'maybe-done' = any (tags) from public.tasks where id = 'ph5'), 'done: closed and cleared';
end $$;

-- a maybe keeps whose promise it is -----------------------------------------
insert into public.review_items (id, title, priority, source_type, source_label, state, tags, occurred_at, created_at)
values ('rv1', 'Priya to confirm the date', 'MEDIUM', 'NOTIFICATION', 'Priya Sharma - WhatsApp', 'PENDING', '{waiting-on}', now(), now());
select pm_tm_approve('rv1') \g /dev/null
do $$ begin
  assert (select category from pm_task where title = 'Priya to confirm the date') = 'waiting', 'waiting at once';
  assert (select direction from pm_commitment where what = 'Priya to confirm the date') = 'owed', 'and owed to you';
end $$;

-- two entries made one ------------------------------------------------------
insert into pm_person (name, email) values ('Priya', 'p@example.com');
insert into pm_commitment (direction, what, person_id) select 'owe', 'Lunch', id from pm_person where name = 'Priya';
select pm_person_merge((select id from pm_person where name = 'Priya S (Acme)'), (select id from pm_person where name = 'Priya'));
do $$ declare p pm_person; begin
  select * into p from pm_person where name = 'Priya S (Acme)';
  assert p.email = 'p@example.com' and p.phone = '12345' and tm_names @> '{priya,priya sharma}' from pm_person where id = p.id, 'nothing is lost';
  assert (select person_id from pm_commitment where what = 'Lunch') = p.id, 'the promise moved';
end $$;
insert into public.tasks (id, title, priority, status, source_type, source_label, inbox, created_at, updated_at)
values ('ph6', 'Book a room', 'LOW', 'ACTIVE', 'NOTIFICATION', 'Priya - WhatsApp', false, now(), now());
do $$ begin assert (select from_person_id from pm_task where title = 'Book a room') = (select id from pm_person where name = 'Priya S (Acme)'), 'the old name leads to the one kept'; end $$;

-- a person you deleted is not brought back
select pm_apply_changeset(format('[{"op":"delete","entity":"person","id":"%s"}]', (select id from pm_person where name = 'Amit'))::jsonb) \g /dev/null
insert into public.tasks (id, title, priority, status, source_type, source_label, inbox, created_at, updated_at)
values ('ph7', 'Call Amit back', 'LOW', 'ACTIVE', 'CALL', 'Call with Amit - 18:00', false, now(), now());
do $$ begin assert (select count(*) from pm_person where name = 'Amit' and deleted_at is null) = 0, 'stays deleted'; end $$;

-- nobody else's people
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f7"}', false) \g /dev/null
do $$ begin
  assert (select count(*) from pm_person) = 0 and (select count(*) from public.people) = 0, 'kept apart';
  begin
    perform pm_person_merge((select id from pm_person limit 1), null); assert false, 'refused';
  exception when invalid_parameter_value then null; end;
  begin
    perform pm_tm_person_for('00000000-0000-0000-0000-0000000000f6', 'Eve'); assert false, 'a helper cannot be called';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- what was there before the update is filled in too, and running it again changes nothing
alter table pm_task disable trigger user;
insert into pm_task (id, owner, title, category, source_type, source_label) values
 ('00000000-0000-4000-8000-00000000a0a1', '00000000-0000-0000-0000-0000000000f6', 'Meera to share the plan', 'waiting', 'taskmind', 'Meera Nair - WhatsApp');
alter table pm_task enable trigger user;
\set QUIET on
\o /dev/null
\ir ../migrations/20261225001600_pm_phase4.sql
select count(*) as n from pm_commitment \gset
\ir ../migrations/20261225001600_pm_phase4.sql
\o
select set_config('t.n', :'n', false) \g /dev/null
do $$ declare t pm_task; begin
  select * into t from pm_task where id = '00000000-0000-4000-8000-00000000a0a1';
  assert t.waiting_person_id = (select id from pm_person where name = 'Meera Nair'), 'Meera is there';
  assert (select count(*) from pm_commitment where source_ref = t.id::text) = 1, 'and the promise, once';
  assert (select count(*) from pm_commitment) = current_setting('t.n')::int, 'nothing doubled';
end $$;
