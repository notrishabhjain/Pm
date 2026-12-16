-- =============================================================================
-- PM Workspace - fuller task details and a sharper classifier
-- =============================================================================
--
-- 1. kind_source may now be 'ai': the type was set by the AI when it filled in
--    the task's details. It sticks like a choice of your own until you set the
--    type again or switch back to automatic, so an edit to the title does not
--    undo it.
-- 2. ai_enriched_at: when the AI last filled in a task's details, so it is not
--    asked about the same task twice and the screens can say so.
-- 3. pm_classify_task: more of the ways people actually write follow-ups,
--    promises and hand-overs, in English and Hinglish.
--
-- Safe to run twice.
-- =============================================================================

alter table public.pm_task add column if not exists ai_enriched_at timestamptz;

alter table public.pm_task drop constraint if exists pm_task_kind_source_check;
alter table public.pm_task add constraint pm_task_kind_source_check check (kind_source in ('auto', 'ai', 'user'));

-- Decide the label from the words. Order matters: a chase is a follow-up even
-- if it names a document; a promise beats a document it mentions.
create or replace function public.pm_classify_task(p_title text, p_notes text, p_category text, p_waiting uuid)
returns text language plpgsql immutable as $$
declare
    t text := lower(coalesce(p_title, ''));
    a text := lower(coalesce(p_title, '') || ' ' || coalesce(p_notes, ''));
begin
    -- follow-up: waiting on someone, or the words say to chase
    if p_category = 'waiting' or p_waiting is not null then return 'followup'; end if;
    if t ~ '^\s*(follow[ -]?up|chase|ping|nudge|remind(?! me\y)|check in with|check with|circle back|touch base|get back to|revert to|call back|reach out|waiting (on|for)|awaiting|escalate to|status (check|update) (from|with)|any update (from|on))\y'
       or t ~ '\y(follow[ -]?ups?|chase up|chasing|awaiting|yet to (hear|receive|get)|no (response|reply|update) from|pending (from|with))\y'
       or t ~ '\y(follow ?up karna|yaad dila(na|o)|\w+ se (puchna|poochna|pata karna))\y' then
        return 'followup';
    end if;

    -- commitment: a promise made or received, in English or Hinglish
    if a ~ '\y(promised|promise to|committed to|commitment|i owe|owes me|i will (send|share|revert|get back|confirm|deliver|provide|submit|finish|complete)|i''ll (send|share|revert|get back|confirm|deliver|provide|submit|finish|complete)|assured|agreed to|gave (my|a) word|told \w+ (i|we) (would|will))\y'
       or a ~ '\y\w+ (will|shall) (send|share|revert|confirm|provide|come back|get back|deliver|submit)\y'
       or a ~ '\y(bola|bol diya|kaha|degi|dega|denge|bhej degi|bhej dega|bhejegi|bhejega|promise kiya|wada kiya|kar dunga|kar dungi|bhej dunga|bhej dungi|de dunga|de dungi|karke dunga|karke dungi|kar dega|kar degi|kar denge|karke dega|karke degi)\y' then
        return 'commitment';
    end if;

    -- deliverable: a thing you hand over. Titles that start with an action on
    -- someone else's work, or a conversation about it, are plain tasks.
    if t !~ '^\s*(review|read|approve|check|go through|look at|test|fix|call|pay|book|buy|schedule|attend|meet|reply|respond|discuss|talk to|ask|confirm|decide|align|sync with|catch up)\y' then
        if t ~ '\y(brd|prd|frs|srs|spec|specs|specification|roadmap|proposal|deck|ppt|pptx|presentation|rfp|sow|charter|business case|runbook|playbook|whitepaper|release notes|status pack|go-?live|sign-?off|milestone|mvp|one-?pager|rca|post-?mortem|design doc|hld|lld|sop|test plan|release plan|user stories|case study|approach note)\y' then
            return 'deliverable';
        end if;
        if t ~ '\y(report|document|doc|docs|dashboard|demo|launch|release|slides|prototype|mock-?ups?|wireframes?|minutes|user manual|training material|brief|summary|handbook|faq|newsletter|architecture|api doc|status update|checklist|template|(project|rollout|cutover|test|release|launch|migration) plan)\y'
           and t ~ '\y(prepare|prep|draft|write|create|build|send|submit|deliver|publish|ship|finali[sz]e|complete|present|share|design|produce|compile|put together|make)\y' then
            return 'deliverable';
        end if;
    end if;

    return 'task';
end $$;

-- Re-label the tasks that are still automatic. Row triggers are off so nothing
-- is stamped as edited and nothing is sent to the phone.
alter table public.pm_task disable trigger user;
update public.pm_task
set work_kind = public.pm_classify_task(title, notes, category, waiting_person_id)
where kind_source = 'auto'
  and work_kind is distinct from public.pm_classify_task(title, notes, category, waiting_person_id);
alter table public.pm_task enable trigger user;
