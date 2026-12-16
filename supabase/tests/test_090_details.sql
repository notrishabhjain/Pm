-- Details release: the sharper classifier, and a type set by the AI.
-- An earlier test re-runs the clarity migration, which restores the old classifier; this one's own migration goes last.
\i supabase/migrations/20261219001000_pm_details.sql
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000fa', 'details@example.com') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000fa"}', false);
select pm_bootstrap();

do $$
declare
  c text[][] := array[
    -- follow-ups
    ['Awaiting legal sign-off on the MSA',        'followup'],
    ['Yet to hear back from procurement',         'followup'],
    ['Asha se puchna about the invoice',          'followup'],
    ['Escalate to Vikram on the delayed PO',      'followup'],
    -- promises
    ['Ravi kar dega testing by Monday',           'commitment'],
    ['I will submit the claim by Friday',         'commitment'],
    ['Report bhej dunga kal tak',                 'commitment'],
    -- hand-overs
    ['Write the RCA for the outage',              'deliverable'],
    ['Draft one-pager on autopay',                'deliverable'],
    ['Prepare test plan for the migration',       'deliverable'],
    ['Create the onboarding checklist',           'deliverable'],
    -- conversations about a document stay tasks
    ['Discuss the deck with Asha',                'task'],
    ['Confirm the release plan with QA',          'task'],
    ['Ask finance about the summary',             'task'],
    -- and the old behaviour still holds
    ['Review settlement report with finance',     'task'],
    ['Send the deck to Asha',                     'deliverable'],
    ['Pay electricity bill',                      'task']];
  i int;
begin
  for i in 1 .. array_length(c, 1) loop
    assert pm_classify_task(c[i][1], null, 'todo', null) = c[i][2],
      format('"%s" should be %s, got %s', c[i][1], c[i][2], pm_classify_task(c[i][1], null, 'todo', null));
  end loop;
end $$;

-- a type set by the AI sticks through edits to the title, until it is reset
\o /dev/null
select pm_apply_changeset('[{"op":"create","entity":"task","id":"30000000-0000-0000-0000-0000000000f1","fields":{"title":"Vendor invoice"}}]');
select pm_apply_changeset('[{"op":"update","entity":"task","id":"30000000-0000-0000-0000-0000000000f1","fields":{"work_kind":"followup","kind_source":"ai","ai_enriched_at":"2026-12-19T10:00:00Z","notes":"Chase the vendor for the invoice."}}]');
\o
do $$ begin
  assert (select work_kind = 'followup' and kind_source = 'ai' and ai_enriched_at is not null from pm_task where id = '30000000-0000-0000-0000-0000000000f1'), 'AI label saved';
end $$;
\o /dev/null
select pm_apply_changeset('[{"op":"update","entity":"task","id":"30000000-0000-0000-0000-0000000000f1","fields":{"title":"Vendor invoice March"}}]');
\o
do $$ begin
  assert (select work_kind = 'followup' and kind_source = 'ai' from pm_task where id = '30000000-0000-0000-0000-0000000000f1'), 'AI label survives a title edit';
end $$;
\o /dev/null
select pm_apply_changeset('[{"op":"update","entity":"task","id":"30000000-0000-0000-0000-0000000000f1","fields":{"kind_source":"auto"}}]');
\o
do $$ begin
  assert (select kind_source = 'auto' and work_kind = 'task' from pm_task where id = '30000000-0000-0000-0000-0000000000f1'), 'back to automatic';
  begin
    update pm_task set kind_source = 'robot' where id = '30000000-0000-0000-0000-0000000000f1';
    assert false, 'kind_source is checked';
  exception when check_violation then null;
  end;
end $$;
