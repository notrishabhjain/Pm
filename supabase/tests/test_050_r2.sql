\o /dev/null
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c1'), ('00000000-0000-0000-0000-0000000000d2') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1"}', false);
select pm_bootstrap();

-- a project, a person, a deliverable and three tasks through the one door
select pm_apply_changeset('[
  {"op":"create","entity":"space","id":"00000000-0000-0000-0000-00000000c001","fields":{"name":"Launch","kind":"project","methodology":"kanban"}},
  {"op":"create","entity":"person","id":"00000000-0000-0000-0000-00000000c002","fields":{"name":"Asha"}},
  {"op":"create","entity":"deliverable","id":"00000000-0000-0000-0000-00000000c003","fields":{"space_id":"00000000-0000-0000-0000-00000000c001","name":"PRD"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-00000000c0a1","fields":{"title":"A"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-00000000c0b2","fields":{"title":"B"}},
  {"op":"create","entity":"task","id":"00000000-0000-0000-0000-00000000c0c3","fields":{"title":"C"}}
]'::jsonb);

-- FR-TSK-7: A blocks B blocks C; C blocks A is a circle and is refused
do $$
begin
  perform pm_apply_changeset('[
    {"op":"create","entity":"link","fields":{"from_type":"task","from_id":"00000000-0000-0000-0000-00000000c0a1","to_type":"task","to_id":"00000000-0000-0000-0000-00000000c0b2","kind":"blocks"}},
    {"op":"create","entity":"link","fields":{"from_type":"task","from_id":"00000000-0000-0000-0000-00000000c0b2","to_type":"task","to_id":"00000000-0000-0000-0000-00000000c0c3","kind":"blocks"}}
  ]'::jsonb);
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"link","fields":{"from_type":"task","from_id":"00000000-0000-0000-0000-00000000c0c3","to_type":"task","to_id":"00000000-0000-0000-0000-00000000c0a1","kind":"blocks"}}]'::jsonb);
    assert false, 'cycle should be refused';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"link","fields":{"from_type":"task","from_id":"00000000-0000-0000-0000-00000000c0a1","to_type":"task","to_id":"00000000-0000-0000-0000-00000000c0a1","kind":"blocks"}}]'::jsonb);
    assert false, 'self block should be refused';
  exception when sqlstate '22023' then null;
  end;
  -- "relates" links may go both ways
  perform pm_apply_changeset('[{"op":"create","entity":"link","fields":{"from_type":"task","from_id":"00000000-0000-0000-0000-00000000c0c3","to_type":"task","to_id":"00000000-0000-0000-0000-00000000c0a1","kind":"relates"}}]'::jsonb);
end $$;

-- FR-DLV-6: a review-by date creates a promise owed by the reviewer; approving keeps it
do $$
declare v_c uuid;
begin
  perform pm_apply_changeset('[{"op":"create","entity":"deliverable_review","id":"00000000-0000-0000-0000-00000000c004",
    "fields":{"deliverable_id":"00000000-0000-0000-0000-00000000c003","person_id":"00000000-0000-0000-0000-00000000c002","review_by":"2030-01-10"}}]'::jsonb);
  select commitment_id into v_c from pm_deliverable_review where id = '00000000-0000-0000-0000-00000000c004';
  assert v_c is not null, 'commitment created';
  assert (select direction = 'owed' and person_id = '00000000-0000-0000-0000-00000000c002' and what = 'Review: PRD' and status = 'open'
          from pm_commitment where id = v_c), 'owed by the reviewer';
  perform pm_apply_changeset('[{"op":"update","entity":"deliverable_review","id":"00000000-0000-0000-0000-00000000c004","fields":{"review_by":"2030-01-12"}}]'::jsonb);
  assert (select slip_count = 1 from pm_commitment where id = v_c), 'moving review-by moves the promise';
  perform pm_apply_changeset('[{"op":"update","entity":"deliverable_review","id":"00000000-0000-0000-0000-00000000c004","fields":{"status":"approved"}}]'::jsonb);
  assert (select status = 'kept' from pm_commitment where id = v_c), 'approval keeps the promise';
  assert (select decided_on is not null from pm_deliverable_review where id = '00000000-0000-0000-0000-00000000c004'), 'decided date stamped';
end $$;

-- FR-DLV-7: the newest version shows on the deliverable
do $$ begin
  perform pm_apply_changeset('[
    {"op":"create","entity":"deliverable_version","fields":{"deliverable_id":"00000000-0000-0000-0000-00000000c003","version":2,"note":"after review"}},
    {"op":"create","entity":"deliverable_version","fields":{"deliverable_id":"00000000-0000-0000-0000-00000000c003","version":3,"link":"https://example.com/v3"}}
  ]'::jsonb);
  assert (select version = 3 from pm_deliverable where id = '00000000-0000-0000-0000-00000000c003'), 'version follows the log';
end $$;

-- FR-SRC-3 custom fields and values; FR-PRI-5 weekly plan; one plan per week and project
do $$ begin
  perform pm_apply_changeset('[
    {"op":"create","entity":"custom_field","id":"00000000-0000-0000-0000-00000000c005","fields":{"space_id":"00000000-0000-0000-0000-00000000c001","name":"Team","kind":"select","options":["Web","App"]}},
    {"op":"update","entity":"task","id":"00000000-0000-0000-0000-00000000c0a1","fields":{"custom":{"00000000-0000-0000-0000-00000000c005":"Web"}}},
    {"op":"create","entity":"weekly_plan","fields":{"week_start":"2030-01-07","space_id":"00000000-0000-0000-0000-00000000c001","outcomes":[{"text":"PRD signed off","done":false}]}}
  ]'::jsonb);
  assert (select custom ->> '00000000-0000-0000-0000-00000000c005' = 'Web' from pm_task where id = '00000000-0000-0000-0000-00000000c0a1'), 'custom value';
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"weekly_plan","fields":{"week_start":"2030-01-07","space_id":"00000000-0000-0000-0000-00000000c001"}}]'::jsonb);
    assert false, 'second plan for the same week should be refused';
  exception when unique_violation then null;
  end;
end $$;

-- FR-DAT-5: an attachment path must sit in the owner's folder
do $$ begin
  perform pm_apply_changeset('[{"op":"create","entity":"attachment","fields":{"entity_type":"task","entity_id":"00000000-0000-0000-0000-00000000c0a1",
    "name":"spec.pdf","size_bytes":1200,"path":"00000000-0000-0000-0000-0000000000c1/task/x/spec.pdf"}}]'::jsonb);
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"attachment","fields":{"entity_type":"task","entity_id":"00000000-0000-0000-0000-00000000c0a1",
      "name":"x","size_bytes":1,"path":"00000000-0000-0000-0000-0000000000d2/x"}}]'::jsonb);
    assert false, 'foreign folder should be refused';
  exception when others then null;
  end;
  begin
    perform pm_apply_changeset('[{"op":"create","entity":"attachment","fields":{"entity_type":"task","entity_id":"00000000-0000-0000-0000-00000000c0a1",
      "name":"big","size_bytes":30000000,"path":"00000000-0000-0000-0000-0000000000c1/big"}}]'::jsonb);
    assert false, 'over 25 MB should be refused';
  exception when check_violation then null;
  end;
end $$;

-- FR-PLN-5: a weekly routine ten days late makes one checklist for the latest occurrence
do $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform pm_apply_changeset(jsonb_build_array(jsonb_build_object('op','create','entity','routine','id','00000000-0000-0000-0000-00000000c006',
    'fields', jsonb_build_object('name','Status pack','rule','WEEKLY','next_on', v_today - 10,'space_id','00000000-0000-0000-0000-00000000c001',
      'items', '[{"title":"Collect updates","offset_days":0},{"title":"Send pack","offset_days":1,"priority":"P1"}]'::jsonb))));
  assert pm_run_my_routines() = 2, 'two tasks';
  assert pm_run_my_routines() = 0, 'not twice';
  assert (select next_on = v_today + 4 and last_run_on = v_today - 3 from pm_routine where id = '00000000-0000-0000-0000-00000000c006'), 'advanced past today';
  assert (select count(*) = 2 from pm_task where routine_id = '00000000-0000-0000-0000-00000000c006' and source_type = 'routine'
          and space_id = '00000000-0000-0000-0000-00000000c001' and status_id is not null), 'tasks in the project with a status';
  assert (select (due_at at time zone 'Asia/Kolkata')::date = v_today - 2 and priority = 'P1' from pm_task where title = 'Send pack'), 'offset and priority';
end $$;

-- FR-SYN-9: TaskMind maybes, decided here for the phone to carry out
reset role;
insert into public.review_items (id, owner, title, priority, source_type, occurred_at, state, created_at, evidence, confidence)
values ('rv-1', '00000000-0000-0000-0000-0000000000c1', 'Send invoice', 'HIGH', 'WHATSAPP', now(), 'PENDING', now(), 'can you send the invoice', 0.8),
       ('rv-2', '00000000-0000-0000-0000-0000000000c1', 'Old one', 'LOW', 'SMS', now(), 'ACCEPTED', now(), null, null),
       ('rv-3', '00000000-0000-0000-0000-0000000000d2', 'Theirs', 'LOW', 'SMS', now(), 'PENDING', now(), null, null)
on conflict do nothing;
set role authenticated;
do $$ begin
  assert jsonb_array_length(pm_tm_maybes()) = 1, 'only my pending maybes';
  assert (pm_tm_maybes() -> 0 ->> 'evidence') = 'can you send the invoice', 'evidence shown';
  assert pm_tm_decide('rv-1', 'APPROVED'), 'decided';
  assert not pm_tm_decide('rv-1', 'REJECTED'), 'a decision is made once';
  assert not pm_tm_decide('rv-3', 'REJECTED'), 'not someone else''s';
  assert jsonb_array_length(pm_tm_maybes()) = 0, 'leaves the list';
end $$;
reset role;
do $$ begin
  assert (select web_decision = 'APPROVED' from review_items where id = 'rv-1'), 'recorded for the phone';
  assert (select web_decision is null from review_items where id = 'rv-3'), 'other owner untouched';
end $$;

-- FR-NTF-2: a morning brief with something to say fires once; an empty one never
do $$
declare v_local timestamp := now() at time zone 'Asia/Kolkata';
begin
  update pm_profile set briefs = jsonb_build_object(
      'morning', jsonb_build_object('on', true, 'at', to_char(v_local - interval '5 minutes', 'HH24:MI')),
      'evening', jsonb_build_object('on', false), 'weekly', jsonb_build_object('on', false))
  where owner in ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d2');
  insert into pm_profile (owner, briefs) values ('00000000-0000-0000-0000-0000000000d2',
      jsonb_build_object('morning', jsonb_build_object('on', true, 'at', to_char(v_local - interval '5 minutes', 'HH24:MI')),
                         'evening', jsonb_build_object('on', false), 'weekly', jsonb_build_object('on', false)))
  on conflict (owner) do nothing;
  update pm_task set due_at = now() where id = '00000000-0000-0000-0000-00000000c0b2';
  perform pm_collect_briefs();
  perform pm_collect_briefs();
  assert (select count(*) = 1 from pm_notification where owner = '00000000-0000-0000-0000-0000000000c1' and kind = 'brief_morning'), 'one brief';
  assert (select body like '%due today%' from pm_notification where owner = '00000000-0000-0000-0000-0000000000c1' and kind = 'brief_morning'), 'says what is due';
  assert not exists (select 1 from pm_notification where owner = '00000000-0000-0000-0000-0000000000d2' and kind = 'brief_morning'), 'nothing to say, nothing sent';
end $$;

-- FR-MTG-4: prep 30 minutes before, "anything agreed?" after, unless a note exists
do $$
declare v_src uuid;
begin
  insert into pm_calendar_source (owner, name, ics_url) values ('00000000-0000-0000-0000-0000000000c1', 'Work', 'https://example.com/a.ics') returning id into v_src;
  insert into pm_calendar_event (owner, source_id, uid, title, starts_at, ends_at) values
    ('00000000-0000-0000-0000-0000000000c1', v_src, 'e1', 'Steerco', now() + interval '10 minutes', now() + interval '70 minutes'),
    ('00000000-0000-0000-0000-0000000000c1', v_src, 'e2', 'Design sync', now() - interval '90 minutes', now() - interval '30 minutes'),
    ('00000000-0000-0000-0000-0000000000c1', v_src, 'e3', 'Noted 1:1', now() - interval '90 minutes', now() - interval '30 minutes');
  insert into pm_note (owner, title, kind, calendar_event_id)
  select '00000000-0000-0000-0000-0000000000c1', 'Noted', 'meeting', id from pm_calendar_event where uid = 'e3';
  perform pm_collect_briefs();
  assert exists (select 1 from pm_notification where kind = 'meeting_prep' and title = 'Prep: Steerco' and url like '/prep?event=%'), 'prep prompt';
  assert exists (select 1 from pm_notification where kind = 'meeting_agreed' and title like '%Design sync'), 'agreed prompt';
  assert not exists (select 1 from pm_notification where kind = 'meeting_agreed' and title like '%Noted 1:1'), 'not when a note exists';
end $$;

-- another user sees none of it
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2"}', false);
do $$ begin
  assert (select count(*) from pm_routine) = 0, 'routines private';
  assert (select count(*) from pm_deliverable_review) = 0, 'reviews private';
  assert (select count(*) from pm_attachment) = 0, 'attachments private';
  assert (select count(*) from pm_calendar_event) = 0, 'events private';
  assert (select count(*) from pm_custom_field) = 0, 'fields private';
end $$;

-- the scheduled jobs are not callable by users
do $$ begin
  begin perform pm_run_routines(null); assert false, 'pm_run_routines should be refused';
  exception when insufficient_privilege then null; end;
  begin perform pm_collect_briefs(); assert false, 'pm_collect_briefs should be refused';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
