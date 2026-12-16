-- =============================================================================
-- PM Workspace - clarity release
--   * every task is labelled task / commitment / deliverable / follow-up from
--     its words, by the database, so tasks that arrive from the phone are
--     labelled too (you can override the label; an override sticks)
--   * every space is Work or Personal, and Work areas exist next to projects
--   * TaskMind "maybes" you turned down can be listed (Discarded screen)
--
-- Safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Work or Personal
-- -----------------------------------------------------------------------------
alter table public.pm_space add column if not exists domain text not null default 'work';
do $$ begin
    if not exists (select 1 from pg_constraint where conname = 'pm_space_domain_check') then
        alter table public.pm_space add constraint pm_space_domain_check check (domain in ('work', 'personal'));
    end if;
end $$;

-- the four areas made before this release are personal; projects stay work
update public.pm_space set domain = 'personal'
where kind = 'personal' and domain = 'work' and name in ('Home', 'Money', 'Health', 'Family');

-- -----------------------------------------------------------------------------
-- The label on a task
-- -----------------------------------------------------------------------------
alter table public.pm_task add column if not exists work_kind text not null default 'task';
alter table public.pm_task add column if not exists kind_source text not null default 'auto';
do $$ begin
    if not exists (select 1 from pg_constraint where conname = 'pm_task_work_kind_check') then
        alter table public.pm_task add constraint pm_task_work_kind_check check (work_kind in ('task', 'commitment', 'deliverable', 'followup'));
    end if;
    if not exists (select 1 from pg_constraint where conname = 'pm_task_kind_source_check') then
        alter table public.pm_task add constraint pm_task_kind_source_check check (kind_source in ('auto', 'user'));
    end if;
end $$;
create index if not exists pm_task_kind_idx on public.pm_task (owner, work_kind) where deleted_at is null;

-- Decide the label from the words. Order matters: a chase is a follow-up even
-- if it names a document; a promise beats a document it mentions.
create or replace function public.pm_classify_task(p_title text, p_notes text, p_category text, p_waiting uuid)
returns text language plpgsql immutable as $$
declare
    t text := lower(coalesce(p_title, ''));
    a text := lower(coalesce(p_title, '') || ' ' || coalesce(p_notes, ''));
begin
    -- follow-up: waiting on someone, or the title says to chase
    if p_category = 'waiting' or p_waiting is not null then return 'followup'; end if;
    if t ~ '^\s*(follow[ -]?up|chase|ping|nudge|remind(?! me\y)|check in with|check with|circle back|touch base|get back to|revert to|call back|reach out|waiting (on|for)|status (check|update) (from|with))\y'
       or t ~ '\y(follow[ -]?ups?|chase up|chasing)\y' then
        return 'followup';
    end if;

    -- commitment: a promise made or received, in English or Hinglish
    if a ~ '\y(promised|promise to|committed to|commitment|i owe|owes me|i will (send|share|revert|get back|confirm|deliver|provide)|i''ll (send|share|revert|get back|confirm|deliver|provide)|assured|agreed to|gave (my|a) word|told \w+ (i|we) (would|will))\y'
       or a ~ '\y\w+ (will|shall) (send|share|revert|confirm|provide|come back|get back|deliver)\y'
       or a ~ '\y(bola|bol diya|kaha|degi|dega|denge|bhej degi|bhej dega|bhejegi|bhejega|promise kiya|wada kiya)\y' then
        return 'commitment';
    end if;

    -- deliverable: a thing you hand over. Titles that start with an action on
    -- someone else's work (review, read, approve ...) are plain tasks.
    if t !~ '^\s*(review|read|approve|check|go through|look at|test|fix|call|pay|book|buy|schedule|attend|meet|reply|respond)\y' then
        if t ~ '\y(brd|prd|frs|srs|spec|specs|specification|roadmap|proposal|deck|ppt|pptx|presentation|rfp|sow|charter|business case|runbook|playbook|whitepaper|release notes|status pack|go-?live|sign-?off|milestone|mvp)\y' then
            return 'deliverable';
        end if;
        if t ~ '\y(report|document|doc|docs|dashboard|demo|launch|release|slides|prototype|mock-?ups?|wireframes?|minutes|user manual|training material|(project|rollout|cutover|test|release|launch|migration) plan)\y'
           and t ~ '\y(prepare|prep|draft|write|create|build|send|submit|deliver|publish|ship|finali[sz]e|complete|present|share|design|produce|compile|put together|make)\y' then
            return 'deliverable';
        end if;
    end if;

    return 'task';
end $$;

create or replace function public.pm_task_kind_before()
returns trigger language plpgsql as $$
begin
    if new.kind_source = 'auto' and (
        tg_op = 'INSERT'
        or old.kind_source <> 'auto'
        or new.title is distinct from old.title
        or new.notes is distinct from old.notes
        or new.category is distinct from old.category
        or new.waiting_person_id is distinct from old.waiting_person_id) then
        new.work_kind := pm_classify_task(new.title, new.notes, new.category, new.waiting_person_id);
    end if;
    return new;
end $$;

drop trigger if exists pm_task_kind_before on public.pm_task;
create trigger pm_task_kind_before before insert or update on public.pm_task
    for each row execute function public.pm_task_kind_before();

-- Label the tasks that exist. Row triggers are off so nothing is stamped as
-- edited and nothing is sent to the phone.
alter table public.pm_task disable trigger user;
update public.pm_task
set work_kind = public.pm_classify_task(title, notes, category, waiting_person_id)
where kind_source = 'auto'
  and work_kind is distinct from public.pm_classify_task(title, notes, category, waiting_person_id);
alter table public.pm_task enable trigger user;

-- -----------------------------------------------------------------------------
-- First run: profile, personal areas and work areas
-- -----------------------------------------------------------------------------
create or replace function public.pm_bootstrap()
returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_new boolean := false;
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    insert into pm_profile (owner) values (auth.uid()) on conflict (owner) do nothing;
    if found then
        v_new := true;
        perform pm_apply_changeset(jsonb_build_array(
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Product & strategy','kind','personal','domain','work','methodology','custom','rank','a0','colour','#6366f1','icon','briefcase')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Team & people','kind','personal','domain','work','methodology','custom','rank','a0b','colour','#8b5cf6','icon','users')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Stakeholders','kind','personal','domain','work','methodology','custom','rank','a0c','colour','#06b6d4','icon','handshake')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Home','kind','personal','domain','personal','methodology','custom','rank','a1','colour','#0ea5e9','icon','home')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Money','kind','personal','domain','personal','methodology','custom','rank','a2','colour','#22c55e','icon','wallet')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Health','kind','personal','domain','personal','methodology','custom','rank','a3','colour','#ef4444','icon','heart')),
            jsonb_build_object('op','create','entity','space','fields',jsonb_build_object('name','Family','kind','personal','domain','personal','methodology','custom','rank','a4','colour','#f59e0b','icon','users'))
        ), 'rule', 'bootstrap', 'Starter areas');
    end if;
    return jsonb_build_object('created', v_new);
end $$;

-- People who started before this release get the same three work areas, once.
do $$
declare r record;
begin
    perform set_config('pm.actor', 'rule', true);
    for r in
        select p.owner from public.pm_profile p
        where not exists (select 1 from public.pm_space s
                          where s.owner = p.owner and s.kind = 'personal' and s.domain = 'work' and s.deleted_at is null)
    loop
        insert into public.pm_space (owner, name, kind, domain, methodology, rank, colour, icon) values
            (r.owner, 'Product & strategy', 'personal', 'work', 'custom', 'a0',  '#6366f1', 'briefcase'),
            (r.owner, 'Team & people',      'personal', 'work', 'custom', 'a0b', '#8b5cf6', 'users'),
            (r.owner, 'Stakeholders',       'personal', 'work', 'custom', 'a0c', '#06b6d4', 'handshake');
    end loop;
    perform set_config('pm.actor', '', true);
end $$;

-- -----------------------------------------------------------------------------
-- TaskMind maybes that were turned down (here, or on the phone)
-- -----------------------------------------------------------------------------
create or replace function public.pm_tm_discarded()
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare v jsonb;
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if to_regclass('public.review_items') is null
       or not exists (select 1 from information_schema.columns where table_schema = 'public'
                      and table_name = 'review_items' and column_name = 'web_decision') then
        return '[]'::jsonb;
    end if;
    execute $q$
        select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
            select r.synced_at as at, jsonb_build_object(
                   'id', r.id, 'title', r.title, 'notes', r.notes, 'due_at', r.due_at, 'priority', r.priority,
                   'evidence', r.evidence, 'confidence', r.confidence, 'reasoning', r.reasoning,
                   'source_type', r.source_type, 'source_label', r.source_label, 'occurred_at', r.occurred_at) as j
            from public.review_items r
            where r.owner = auth.uid()
              and (upper(r.state) = 'DISMISSED' or upper(coalesce(r.web_decision, '')) = 'REJECTED')
            order by r.synced_at desc
            limit 100
        ) x
    $q$ into v;
    return v;
end $$;

revoke execute on function public.pm_tm_discarded() from public, anon;
grant execute on function public.pm_tm_discarded() to authenticated;
