-- "Your day" is the same list on the phone and here.
\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f4') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f4"}', false);
select pm_bootstrap();
\o

-- planned for today on the phone: on the day here
insert into public.tasks (id, title, priority, status, tags, source_type, inbox, planned_for, created_at, updated_at)
values ('tm-d1', 'Send the board deck to Meera', 'HIGH', 'ACTIVE', '{}', 'NOTIFICATION', false, current_date, now(), now()),
       ('tm-d2', 'Renew the car insurance', 'MEDIUM', 'ACTIVE', '{}', 'NOTIFICATION', false, null, now(), now());
do $$ begin
  assert (select planned_for from pm_task where title = 'Send the board deck to Meera') = current_date, 'the phone''s day arrives';
end $$;

-- planned here (both marks, as the app does): the phone gets the day
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"planned_for":"%s","focus_on":"%s","focus_rank":"m"}}]',
   (select id from pm_task where title = 'Renew the car insurance'), current_date, current_date)::jsonb);
do $$ begin
  assert (select planned_for from public.tasks where id = 'tm-d2') = current_date, 'the phone has it on its day';
end $$;

-- the brief counts both, once each
reset role;
do $$ declare c jsonb := pm_brief_counts('00000000-0000-0000-0000-0000000000f4', current_setting('TimeZone')); begin
  assert (c ->> 'focus')::int = 2, format('two on the day, got %s', c ->> 'focus');
end $$;

-- taken off the day here: off on the phone too
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f4"}', false);
select pm_apply_changeset(format('[{"op":"update","entity":"task","id":"%s","fields":{"planned_for":null,"focus_on":null,"focus_rank":null}}]',
   (select id from pm_task where title = 'Renew the car insurance'))::jsonb) \gset
do $$ begin
  assert (select planned_for from public.tasks where id = 'tm-d2') is null, 'unplanned on the phone';
end $$;
reset role;
