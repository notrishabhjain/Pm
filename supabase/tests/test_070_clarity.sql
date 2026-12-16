-- Clarity release: task labels, work and personal areas, discarded maybes.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000ea', 'clarity@example.com'),
                                         ('00000000-0000-0000-0000-0000000000eb', 'clarity2@example.com') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ea"}', false);
select pm_bootstrap();

-- the classifier, one phrase at a time
do $$
declare
  c text[][] := array[
    ['Follow up with Asha on the invoice',        'followup'],
    ['Chase vendor for the quote',                'followup'],
    ['Ping Vikram about the release',             'followup'],
    ['Remind me to pay the electricity bill',     'task'],
    ['Remind Asha about Friday',                  'followup'],
    ['I promised Asha the reconciliation by Monday', 'commitment'],
    ['Asha will send the numbers by Friday',      'commitment'],
    ['Asha ne bola deck Friday tak bhej degi',    'commitment'],
    ['Finalise UPI autopay spec',                 'deliverable'],
    ['Write release notes',                       'deliverable'],
    ['Prepare status report for steering committee', 'deliverable'],
    ['Autopay PRD',                               'deliverable'],
    ['Review settlement report with finance',     'task'],
    ['Fix footer links',                          'task'],
    ['Pay electricity bill',                      'task'],
    ['Call CA about advance tax',                 'task'],
    ['Send the deck to Asha',                     'deliverable'],
    ['Book dentist appointment',                  'task']];
  i int;
begin
  for i in 1 .. array_length(c, 1) loop
    assert pm_classify_task(c[i][1], null, 'todo', null) = c[i][2],
      format('"%s" should be %s, got %s', c[i][1], c[i][2], pm_classify_task(c[i][1], null, 'todo', null));
  end loop;
  -- the notes count, and waiting on someone is a follow-up whatever the title says
  assert pm_classify_task('Reconciliation', 'I promised Asha this', 'todo', null) = 'commitment', 'notes count';
  assert pm_classify_task('Autopay PRD', null, 'waiting', null) = 'followup', 'waiting is a follow-up';
end $$;

-- tasks are labelled as they arrive and as their words change
\o /dev/null
select pm_apply_changeset('[
  {"op":"create","entity":"task","id":"30000000-0000-0000-0000-0000000000a1","fields":{"title":"Send the deck to Asha"}},
  {"op":"create","entity":"task","id":"30000000-0000-0000-0000-0000000000a2","fields":{"title":"Buy milk"}}
]');
\o
do $$ begin
  assert (select work_kind from pm_task where id = '30000000-0000-0000-0000-0000000000a1') = 'deliverable', 'labelled on insert';
  assert (select work_kind from pm_task where id = '30000000-0000-0000-0000-0000000000a2') = 'task', 'plain task';
  assert (select kind_source from pm_task where id = '30000000-0000-0000-0000-0000000000a2') = 'auto', 'auto by default';
end $$;
\o /dev/null
select pm_apply_changeset('[{"op":"update","entity":"task","id":"30000000-0000-0000-0000-0000000000a2","fields":{"title":"Follow up with the milkman"}}]');
\o
do $$ begin
  assert (select work_kind from pm_task where id = '30000000-0000-0000-0000-0000000000a2') = 'followup', 'relabelled when the title changes';
end $$;

-- an override sticks, and resetting it brings the automatic label back
\o /dev/null
select pm_apply_changeset('[{"op":"update","entity":"task","id":"30000000-0000-0000-0000-0000000000a2","fields":{"work_kind":"commitment","kind_source":"user"}}]');
select pm_apply_changeset('[{"op":"update","entity":"task","id":"30000000-0000-0000-0000-0000000000a2","fields":{"title":"Chase the milkman again"}}]');
\o
do $$ begin
  assert (select work_kind = 'commitment' and kind_source = 'user' from pm_task where id = '30000000-0000-0000-0000-0000000000a2'), 'override sticks';
end $$;
\o /dev/null
select pm_apply_changeset('[{"op":"update","entity":"task","id":"30000000-0000-0000-0000-0000000000a2","fields":{"kind_source":"auto"}}]');
\o
do $$ begin
  assert (select work_kind = 'followup' from pm_task where id = '30000000-0000-0000-0000-0000000000a2'), 'reset to automatic';
end $$;

-- a task that arrives from the phone is labelled too
reset role;
do $$
declare r text;
begin
  perform set_config('pm.sync_dir', 'in', true);
  insert into pm_task (owner, title, category, source_type)
  values ('00000000-0000-0000-0000-0000000000ea', 'Chase finance for the PO', 'todo', 'taskmind');
  perform set_config('pm.sync_dir', '', true);
  assert (select work_kind from pm_task where title = 'Chase finance for the PO') = 'followup', 'synced task labelled';
end $$;

-- work and personal areas
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ea"}', false);
do $$ begin
  assert (select string_agg(name, ',' order by name) from pm_space where kind = 'personal' and domain = 'work')
         = 'Product & strategy,Stakeholders,Team & people', 'work areas';
  assert (select string_agg(name, ',' order by name) from pm_space where kind = 'personal' and domain = 'personal')
         = 'Family,Health,Home,Money', 'personal areas';
  begin
    insert into pm_space (name, domain) values ('x', 'neither');
    assert false, 'domain is checked';
  exception when check_violation then null;
  end;
end $$;

-- a person who started earlier gets the work areas once, however often this runs
reset role;
insert into pm_profile (owner) values ('00000000-0000-0000-0000-0000000000eb');
insert into pm_space (owner, name, kind, methodology, rank) values ('00000000-0000-0000-0000-0000000000eb', 'Home', 'personal', 'custom', 'a1');
\i supabase/migrations/20261217000800_pm_clarity.sql
\i supabase/migrations/20261217000800_pm_clarity.sql
do $$ begin
  assert (select domain from pm_space where owner = '00000000-0000-0000-0000-0000000000eb' and name = 'Home') = 'personal', 'old Home stays personal';
  assert (select count(*) from pm_space where owner = '00000000-0000-0000-0000-0000000000eb' and domain = 'work') = 3, 'three work areas, once';
  assert (select count(*) from pm_workflow_status where owner = '00000000-0000-0000-0000-0000000000eb') = 24, 'they have their workflow';
end $$;

-- discarded maybes: turned down here, or dismissed on the phone; not pending, not other people's
insert into public.review_items (id, owner, title, priority, source_type, occurred_at, state, created_at)
values ('dx-1', '00000000-0000-0000-0000-0000000000ea', 'Maybe: send invoice', 'MEDIUM', 'NOTIFICATION', now(), 'DISMISSED', now()),
       ('dx-2', '00000000-0000-0000-0000-0000000000ea', 'Maybe: call plumber', 'MEDIUM', 'NOTIFICATION', now(), 'PENDING', now()),
       ('dx-3', '00000000-0000-0000-0000-0000000000ea', 'Maybe: book table', 'MEDIUM', 'NOTIFICATION', now(), 'PENDING', now()),
       ('dx-4', '00000000-0000-0000-0000-0000000000eb', 'Not yours', 'MEDIUM', 'NOTIFICATION', now(), 'DISMISSED', now());
update public.review_items set web_decision = 'REJECTED', web_decided_at = now() where id = 'dx-3';
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ea"}', false);
do $$
declare v jsonb := pm_tm_discarded();
begin
  assert jsonb_array_length(v) = 2, 'two discarded';
  assert (select bool_and(e ->> 'id' in ('dx-1', 'dx-3')) from jsonb_array_elements(v) e), 'the right two';
  assert (select count(*) from jsonb_array_elements(pm_tm_maybes())) = 1, 'one still pending';
end $$;
