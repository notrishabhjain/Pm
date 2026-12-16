/**
 * A task's heading, the way TaskMind writes one: the ask itself, not the chat around it.
 *
 *   "Hi Rishabh, can you please send me the revised quote by Friday??"  ->  "Send me the revised quote by Friday"
 *   "Asha ne bola deck Friday tak bhej degi"                            ->  kept (a promise, already a heading)
 *
 * The same rules the phone applies on its first read of a message (greetings, the "can you
 * please" front, trailing noise, a sensible length), as plain functions with no AI, so the
 * two apps word a task the same way. The full original is never thrown away: callers put it
 * in the description when the heading was shortened.
 */

export const MAX_TITLE = 80;

const LEADING_NOISE = /^(?:hi+|hello|hey+|dear|yo|ok(?:ay)?|so|and|bhai|bro|sir|madam|ma'?am|ji|boss|team|guys|all|everyone|folks|haan|han|ha|theek hai|thik hai|acha|accha|achha|@\S+)(?:[\s,:;!.\-]+|$)/i;

const LEADING_MODAL = /^(?:please|pls|plz+|kindly|can you|could you|would you|will you|can u|could u|would u|will u|can't you|cant you|i need you to|need you to|i want you to|want you to|make sure (?:you |to )?|don't forget to|dont forget to|do not forget to|remember to|request you to|just|also)(?![\p{L}\p{N}])[\s,]*/iu;

/** Punctuation and "please" left hanging on the end. */
const TRAILING = /[\s,;:.!?-]*(?:(?<![\p{L}])(?:please|pls|plz))?[^\p{L}\p{M}\p{N})\]]*$/iu;

const SPACES = /\s+/g;

/** "Rishabh, " or "Rishabh bhai: " in front of a request: someone being addressed, not part of the task. */
const ADDRESSED = /^@?\p{Lu}[\p{L}']{1,20}(?:\s+(?:bhai|ji|sir|bro|da|ma'?am|madam))?\s*[,:;]\s+(?=(?:please|pls|plz|kindly|can you|could you|would you|will you|can u|could u|need you to|make sure|don't forget|dont forget|remember to)\b)/iu;

/** Takes greetings, names, and request words off the front, as many as there are. */
export function stripFront(text: string, names: string[] = []): string {
  const own = names.map((n) => n.trim()).filter((n) => n.length >= 2);
  const ownName = own.length
    ? new RegExp(`^@?(?:${own.sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:\\s+(?:bhai|ji|sir|bro|da|ma'?am|madam))?[\\s,:;!.\\-]+`, "i")
    : null;
  let out = text.trim();
  for (;;) {
    const before = out;
    out = out.replace(LEADING_NOISE, "");
    if (ownName) out = out.replace(ownName, "");
    out = out.replace(ADDRESSED, "").replace(LEADING_MODAL, "").trim();
    if (out === before) return out;
  }
}

function clip(title: string, max: number): string {
  if (title.length <= max) return title;
  const cut = title.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > 20 ? cut.slice(0, at) : cut).replace(/[\s,;:-]+$/, "")}…`;
}

/** The first line only: a pasted paragraph is a description, not a heading. */
function firstLineOf(text: string): string {
  return text.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
}

export interface Tidy { title: string; changed: boolean }

/**
 * The tidy heading for [raw], or the same words when they are already one.
 * Short, clear headings are never touched; the rules only fire on chatty ones.
 */
export function tidyTitle(raw: string, max = MAX_TITLE, names: string[] = []): Tidy {
  const original = (raw ?? "").trim();
  if (!original) return { title: original, changed: false };
  let t = firstLineOf(original).replace(SPACES, " ");
  t = stripFront(t, names);
  // the sentence that does the asking: "Thanks for the deck, please also share the excel"
  const m = /^(.*?[,;:]\s*)(?:please|pls|plz|kindly|can you|could you)\b/i.exec(t);
  if (m && m[1].length > 0 && /(thank|thanks|thx|sorry|hi|hello)\b/i.test(m[1])) t = stripFront(t.slice(m[1].length), names);
  t = t.replace(TRAILING, "").trim();
  if (t.length < 3) return { title: original, changed: false };
  t = t.charAt(0).toUpperCase() + t.slice(1);
  t = clip(t, max);
  return { title: t, changed: t !== original };
}

/** Whether a heading is worth offering a tidy version of: chatty, shouted, or too long. */
export function needsTidy(title: string, names: string[] = []): boolean {
  const t = (title ?? "").trim();
  if (!t) return false;
  if (t.length > MAX_TITLE) return true;
  if (/[!?]{2,}/.test(t)) return true;
  const r = tidyTitle(t, MAX_TITLE, names);
  return r.changed && stripFront(t, names) !== t;
}
