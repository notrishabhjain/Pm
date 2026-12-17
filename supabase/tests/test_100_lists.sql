-- Lists you can tell apart: the phone's "not decided yet" mark, and Later.
\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f2') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f2"}', false);
select pm_bootstrap();
\o

-- the phone captures two tasks and holds them "not decided yet"
insert into public.tasks (id, title, priority, status, tags, source_type, inbox, created_at, updated_at)
values ('tm-l1', 'Send the revised quote to Priya', 'HIGH', 'ACTIVE', '{}', 'NOTIFICATION', true, now(), now()),
       ('tm-l2', 'Review the vendor contract', 'MEDIUM', 'ACTIVE', '{}', 'NOTIFICATION', true, now(), now()),
       ('tm-l3', 'Pay the electricity bill', 'MEDIUM', 'ACTIVE', '{}', 'NOTIFICATION', false, now(), now());
do $$ begin
  assert (select tm_inbox from pm_task where title = 'Send the revised quote to Priya'), 'undecided on the phone is to confirm here';
  assert (select tm_inbox from pm_task where title = 'Review the vendor contract'), 'second one too';
  assert not (select tm_inbox from pm_task where title = 'Pay the electricity bill'), 'a decided task is not';
end $$;

-- editing the wording is not a decision
update pm_task set title = 'Send the revised quote to Priya today' where title = 'Send the revised quote to Priya';
do $$ begin
  assert (select tm_inbox from pm_task where title = 'Send the revised quote to Priya today'), 'a title edit does not confirm';
  assert (select inbox from public.tasks where id = 'tm-l1'), 'the phone still lists it';
end $$;

-- the AI filling in details is not a decision either
update pm_task set work_kind = 'deliverable', kind_source = 'ai', ai_enriched_at = now() where title = 'Send the revised quote to Priya today';
do $$ begin assert (select tm_inbox from pm_task where title = 'Send the revised quote to Priya today'), 'AI details do not confirm'; end $$;

-- deciding it here (Today) clears the mark here and on the phone
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"tm_inbox":false,"focus_on":"%s"}}]',
   (select id from pm_task where title = 'Send the revised quote to Priya today'), current_date)::jsonb);
do $$ begin
  assert not (select tm_inbox from pm_task where title = 'Send the revised quote to Priya today'), 'confirmed here';
  assert not (select inbox from public.tasks where id = 'tm-l1'), 'and on the phone';
end $$;

-- changing the priority of the other one also decides it
update pm_task set priority = 'P0' where title = 'Review the vendor contract';
do $$ begin
  assert not (select tm_inbox from pm_task where title = 'Review the vendor contract'), 'prioritising confirms';
  assert not (select inbox from public.tasks where id = 'tm-l2'), 'the phone agrees';
end $$;

-- Later chosen on the phone shows here as Later
insert into public.tasks (id, title, priority, status, tags, source_type, inbox, created_at, updated_at)
values ('tm-l4', 'Look at the travel policy', 'LOW', 'ACTIVE', '{}', 'NOTIFICATION', true, now(), now());
update public.tasks set inbox = false, updated_at = now() + interval '3 seconds' where id = 'tm-l4';
do $$ begin
  assert not (select tm_inbox from pm_task where title = 'Look at the travel policy'), 'decided on the phone';
  assert (select later_at from pm_task where title = 'Look at the travel policy') is not null, 'Later on the phone is Later here';
end $$;

-- Today on the phone is not Later
insert into public.tasks (id, title, priority, status, tags, source_type, inbox, created_at, updated_at)
values ('tm-l5', 'Call the CA', 'HIGH', 'ACTIVE', '{}', 'NOTIFICATION', true, now(), now());
update public.tasks set inbox = false, planned_for = current_date, updated_at = now() + interval '3 seconds' where id = 'tm-l5';
do $$ begin
  assert (select later_at from pm_task where title = 'Call the CA') is null, 'planned for today is not Later';
end $$;

-- Later set here, then planned: Later goes away
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"later_at":"%s"}}]',
   (select id from pm_task where title = 'Pay the electricity bill'), now())::jsonb);
do $$ begin assert (select later_at from pm_task where title = 'Pay the electricity bill') is not null, 'marked for later'; end $$;
update pm_task set focus_on = current_date where title = 'Pay the electricity bill';
do $$ begin assert (select later_at from pm_task where title = 'Pay the electricity bill') is null, 'planning takes it off Later'; end $$;

-- a task that was never undecided is not pushed an inbox value it should not have
do $$ begin
  assert not (select inbox from public.tasks where id = 'tm-l3'), 'untouched';
end $$;
