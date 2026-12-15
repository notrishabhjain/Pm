/** FR-MTG-3: headings plus an action section; inserted, never replacing what is there. */
export const MEETING_TEMPLATES: Record<string, { agenda: string; body: string }> = {
  "1:1": {
    agenda: "- How are things?\n- Progress since last time\n- Blockers\n- Growth and feedback",
    body: "## Updates\n- \n\n## Blockers\n- \n\n## Feedback\n- \n\n## Actions\n- ",
  },
  "Stand-up": {
    agenda: "- Done since last\n- Doing today\n- Blocked",
    body: "## Done\n- \n\n## Doing\n- \n\n## Blocked\n- \n\n## Actions\n- ",
  },
  "Steering committee": {
    agenda: "- Status and health\n- Milestones and deliverables\n- Top risks and issues\n- Decisions needed",
    body: "## Status\n- \n\n## Risks and issues\n- \n\n## Decisions\n- Decided: \n\n## Actions\n- ",
  },
  Retro: {
    agenda: "- What went well\n- What didn't\n- What we'll try next",
    body: "## Went well\n- \n\n## Didn't go well\n- \n\n## Try next\n- \n\n## Actions\n- ",
  },
};
