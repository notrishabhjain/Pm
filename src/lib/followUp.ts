import { DEFAULT_TZ, formatDue, toZoned, todayIn, addDays } from "./dates";
import type { Commitment, Task } from "./types";

/**
 * FR-CMT-6: follow-up messages, ready to send. The app never sends one: it
 * opens WhatsApp or mail with the words filled in, and you press send.
 */
export type Tone = "friendly" | "firm";
export type Lang = "en" | "hi";

export interface FollowUpInput {
  /** The task or promise, as its title says it */
  what: string;
  due_at: string | null;
  direction: "owe" | "owed";
  /** Their name, or null when it is not known */
  person: string | null;
}

/** The mark the phone puts on a task when a chat says it is finished */
export const LOOKS_DONE = "maybe-done";

const HINGLISH = /(?<![a-z])(hai|hain|tha|thi|kar|karna|karunga|karungi|dunga|dungi|denge|bhej|bhejna|kal|aaj|parso|abhi|haan|nahi|nhi|bhai|ji|kya|kab|mein|main|hum|aap|tum|wala|wali|dena|lena|bata|batana)(?![a-z])/gi;

/** Whether their own words were Hinglish, so the message can answer in kind. The phone uses the same words. */
export const looksHinglish = (text: string | null | undefined): boolean => ((text ?? "").match(HINGLISH)?.length ?? 0) >= 2;

const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** What the title asks for: something to do ("send the quote"), or a subject ("the quote"). */
export function ask(what: string, person: string | null): { verb: string | null; topic: string } {
  const t = what.trim().replace(/[.!?\s]+$/, "");
  const first = person?.trim().split(/\s+/)[0] ?? "";
  const m = /^(\S+) to (.+)$/.exec(t);
  if (m && first && m[1].toLowerCase() === first.toLowerCase()) return { verb: lower(m[2]), topic: m[2] };
  const chase = /^(?:follow[ -]?up|chase|check|remind|waiting)\b.*?\b(?:on|about|for|regarding)\s+(.+)$/i.exec(t);
  // "Waiting on Priya: the quote"
  const colon = /^waiting(?: on [^:]+)?:\s*(.+)$/i.exec(t);
  return { verb: null, topic: colon?.[1] ?? chase?.[1] ?? t };
}

export function followUpText(x: FollowUpInput, tone: Tone, lang: Lang, tz: string = DEFAULT_TZ, now = new Date()): string {
  const first = x.person?.trim().split(/\s+/)[0] || null;
  const hi = first ? `Hi ${first}, ` : "Hi, ";
  const due = x.due_at ? formatDue(x.due_at, false, tz, now) : null;
  const dueDay = x.due_at ? toZoned(x.due_at, tz).date : null;
  const late = dueDay != null && dueDay < todayIn(tz, now);

  if (x.direction === "owe") {
    // to the person it is for: "Send the deck to Amit" reads as "send the deck to you"
    const t = lower(x.what.trim().replace(/[.!?\s]+$/, ""));
    const mine = first ? t.replace(new RegExp(`\\b(to|with|for) ${first.replace(/[^\p{L}\p{N}]/gu, "\\$&")}\\b.*$`, "iu"), "$1 you") : t;
    if (lang === "hi") return `${hi}ek update: "${mine}" mere list pe hai${late ? `, ${due} tak hona tha, thoda late ho gaya` : due ? `, ${due} ka plan hai` : ""}. Hote hi batata hoon.`;
    return `${hi}a quick update on what I owe you: "${mine}"${late ? `. It was due ${due} and is running late, sorry about that` : due ? `. It is planned for ${due}` : " is still on my list"}. I'll message you as soon as it's done.`;
  }

  const { verb, topic } = ask(x.what, x.person);
  if (lang === "hi") {
    const was = due ? (late ? ` ${due} tak hona tha.` : ` ${due} tak chahiye.`) : "";
    return tone === "friendly" ? `${hi}"${verb ?? topic}" ka kya update hai?${was} Thanks!`
      : `${hi}"${verb ?? topic}" abhi pending hai.${was} Please aaj kar dijiye, ya nayi date bata dijiye.`;
  }
  const was = due ? (late ? ` It was due ${due}.` : ` It is due ${due}.`) : "";
  if (tone === "friendly") {
    return verb ? `${hi}just checking in: were you able to ${verb}?${was} Let me know if anything is blocking it.`
      : `${hi}just following up on this: ${topic}.${was} Any update?`;
  }
  return verb ? `${hi}could you please ${verb} today?${was} If the date has to move, tell me the new one so I can plan around it.`
    : `${hi}I still need this: ${topic}.${was} Can you confirm when I'll have it?`;
}

/** A number WhatsApp's link takes: digits with the country code. Ten digits are an Indian mobile. */
export function whatsappNumber(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10) return `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

/** Opens the chat with the words filled in; without a number WhatsApp asks who to send it to. */
export const whatsappLink = (phone: string | null | undefined, text: string): string =>
  `https://wa.me/${whatsappNumber(phone) ?? ""}?text=${encodeURIComponent(text)}`;

/** Days a person is left alone after a follow-up, the same as on the phone */
const QUIET_DAYS = 3;

/** A task with somebody else that is late, or whose chase day has come, and was not chased in the last few days. */
export function needsFollowUp(t: Pick<Task, "category" | "due_at" | "chase_on" | "tm_inbox" | "deleted_at">, nudgedAt: string | null | undefined, tz: string, now = new Date()): boolean {
  if (t.category !== "waiting" || t.tm_inbox || t.deleted_at) return false;
  const today = todayIn(tz, now);
  if (nudgedAt && toZoned(nudgedAt, tz).date > addDays(today, -QUIET_DAYS)) return false;
  return (!!t.chase_on && t.chase_on <= today) || (!!t.due_at && toZoned(t.due_at, tz).date < today);
}

/** The promise that follows a task: made by the app, or linked to it by hand. */
export function promiseOf(taskId: string, commitments: Commitment[], links: { from_id: string; to_id: string; kind: string }[]): Commitment | null {
  return commitments.find((c) => c.source_type === "task" && c.source_ref === taskId && !c.deleted_at)
    ?? commitments.find((c) => !c.deleted_at && links.some((l) => l.kind === "delivers" && l.from_id === c.id && l.to_id === taskId)) ?? null;
}

/** Tasks a chat, call or mail says are finished, waiting for your yes. */
export function looksDone<T extends Pick<Task, "tags" | "category" | "tm_inbox" | "deleted_at">>(tasks: T[]): T[] {
  return tasks.filter((t) => t.tags.includes(LOOKS_DONE) && !t.tm_inbox && !t.deleted_at && t.category !== "done" && t.category !== "dropped");
}

/** The words behind it: the last line the phone wrote, "[Sun 25 Oct] Priya: "sent it" - maybe done?" */
export function looksDoneQuote(notes: string | null | undefined): string | null {
  const line = (notes ?? "").split(/\r?\n/).filter((l) => /maybe done\?\s*$/i.test(l)).at(-1);
  return line ? line.replace(/\s*-\s*maybe done\?\s*$/i, "").replace(/^\[([^\]]+)\]\s*/, "$1 · ").trim() : null;
}
