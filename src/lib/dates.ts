/**
 * Dates in the user's time zone (default Asia/Kolkata), and the phrase parser
 * behind quick-add: English (today, tomorrow, fri, next monday, in 3 days,
 * 15 dec, 5pm) and Hinglish / Hindi (aaj, kal, parso, agle hafte, shaam,
 * आज, कल, परसों). A preview always shows the parsed date before saving.
 */

export const DEFAULT_TZ = "Asia/Kolkata";

export interface ZonedParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  weekday: number; // 0 Sunday .. 6 Saturday
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Offset of `tz` from UTC at instant `d`, in minutes (IST: +330). */
export function tzOffsetMinutes(tz: string, d: Date): number {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUtc - (d.getTime() - d.getMilliseconds())) / 60000);
}

export function toZoned(iso: string | Date, tz: string = DEFAULT_TZ): ZonedParts {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const local = new Date(d.getTime() + tzOffsetMinutes(tz, d) * 60000);
  return {
    date: `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
    weekday: local.getUTCDay(),
  };
}

/** A wall-clock date and time in `tz` as an ISO instant. */
export function fromZoned(date: string, time: string | null, tz: string = DEFAULT_TZ): string {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time ?? "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let off = tzOffsetMinutes(tz, new Date(guess));
  let t = guess - off * 60000;
  const off2 = tzOffsetMinutes(tz, new Date(t));
  if (off2 !== off) {
    off = off2;
    t = guess - off * 60000;
  }
  return new Date(t).toISOString();
}

export function todayIn(tz: string = DEFAULT_TZ, now: Date = new Date()): string {
  return toZoned(now, tz).date;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}

export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** Start of the week containing `date` (weekStart 1 = Monday). */
export function startOfWeek(date: string, weekStart = 1): string {
  const wd = weekdayOf(date);
  return addDays(date, -((wd - weekStart + 7) % 7));
}

export function startOfMonth(date: string): string {
  return date.slice(0, 8) + "01";
}

export function endOfMonth(date: string): string {
  return addDays(addMonths(startOfMonth(date), 1), -1);
}

// --------------------------------------------------------------------------
// Phrase parser
// --------------------------------------------------------------------------

export interface ParsedDate {
  date: string;
  time: string | null;
  /** The exact text that was recognised, to strip from a title. */
  matched: string;
  index: number;
}

const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0, ravivar: 0, itwar: 0, "रविवार": 0,
  mon: 1, monday: 1, somvar: 1, somwar: 1, "सोमवार": 1,
  tue: 2, tues: 2, tuesday: 2, mangalvar: 2, mangalwar: 2, "मंगलवार": 2,
  wed: 3, weds: 3, wednesday: 3, budhvar: 3, budhwar: 3, "बुधवार": 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, guruvar: 4, guruwar: 4, "गुरुवार": 4,
  fri: 5, friday: 5, shukravar: 5, shukrawar: 5, "शुक्रवार": 5,
  sat: 6, saturday: 6, shanivar: 6, shaniwar: 6, "शनिवार": 6,
};

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

const PART_OF_DAY: Record<string, string> = {
  morning: "09:00", subah: "09:00", "सुबह": "09:00",
  noon: "12:00", dopahar: "14:00", dopehar: "14:00", afternoon: "14:00", "दोपहर": "14:00",
  evening: "18:00", shaam: "18:00", sham: "18:00", "शाम": "18:00",
  tonight: "21:00", night: "21:00", raat: "21:00", "रात": "21:00",
  eod: "18:00",
};

const WD = Object.keys(WEEKDAYS).sort((a, b) => b.length - a.length).join("|");
const MON = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
const POD = Object.keys(PART_OF_DAY).sort((a, b) => b.length - a.length).join("|");

// A word boundary that also works for Devanagari (where \b does not).
const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";

const TIME_RE = `((?:at|@|by)\\s*)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?(\\s*baje)?`;

interface Rule {
  re: RegExp;
  resolve: (m: RegExpExecArray, today: string, weekStart: number) => { date: string; time?: string | null } | null;
}

function nextWeekday(today: string, wd: number, forceNext: boolean): string {
  const cur = weekdayOf(today);
  let diff = (wd - cur + 7) % 7;
  if (diff === 0) diff = 7; // "fri" on a Friday means next Friday
  if (forceNext && diff < 7) {
    // "next friday": the one in the following week
    const thisWeekEnd = 7 - cur; // days to Sunday
    if (diff <= thisWeekEnd) diff += 7;
  }
  return addDays(today, diff);
}

function parseTimeParts(h: string | undefined, mi: string | undefined, ap: string | undefined, requireMarker: boolean): string | null {
  if (h === undefined) return null;
  let hh = Number(h);
  const mm = mi ? Number(mi) : 0;
  const ampm = ap?.replace(/\./g, "").toLowerCase();
  if (requireMarker && !ampm && !mi) return null;
  if (hh > 23 || mm > 59) return null;
  if (ampm === "pm" && hh < 12) hh += 12;
  if (ampm === "am" && hh === 12) hh = 0;
  if (!ampm && hh >= 1 && hh <= 7 && !mi) hh += 12; // "at 5" means 17:00 in a work context
  return `${pad(hh)}:${pad(mm)}`;
}

function ymd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** A day-month with no year: this year, or next year if it has passed. */
function upcoming(today: string, m: number, d: number): string | null {
  const y = Number(today.slice(0, 4));
  const c = ymd(y, m, d);
  if (!c) return null;
  return c < today ? ymd(y + 1, m, d) : c;
}

const RULES: Rule[] = [
  { re: new RegExp(`${B}(?:day after tomorrow|parso|parson|परसों)${E}`, "iu"), resolve: (_m, t) => ({ date: addDays(t, 2) }) },
  { re: new RegExp(`${B}(?:today|tod|aaj|आज|tonight)${E}`, "iu"), resolve: (m, t) => ({ date: t, time: /tonight/i.test(m[0]) ? "21:00" : undefined }) },
  { re: new RegExp(`${B}(?:tomorrow|tmrw|tmr|tmw|tomo|kal|कल)${E}`, "iu"), resolve: (_m, t) => ({ date: addDays(t, 1) }) },
  { re: new RegExp(`${B}in\\s+(\\d{1,3})\\s*(d|days?|w|weeks?|m|months?|din|hafte)${E}`, "iu"), resolve: (m, t) => {
      const n = Number(m[1]);
      const u = m[2].toLowerCase();
      if (u.startsWith("w") || u === "hafte") return { date: addDays(t, 7 * n) };
      if (u.startsWith("m")) return { date: addMonths(t, n) };
      return { date: addDays(t, n) };
    } },
  { re: new RegExp(`${B}(\\d{1,3})\\s*(din|days?)\\s*(?:mein|me|baad|later)${E}`, "iu"), resolve: (m, t) => ({ date: addDays(t, Number(m[1])) }) },
  { re: new RegExp(`${B}(?:next week|agle hafte|agle week|अगले हफ्ते)${E}`, "iu"), resolve: (_m, t, ws) => ({ date: addDays(startOfWeek(t, ws), 7) }) },
  { re: new RegExp(`${B}(?:next month|agle mahine|अगले महीने)${E}`, "iu"), resolve: (_m, t) => ({ date: addMonths(startOfMonth(t), 1) }) },
  { re: new RegExp(`${B}(?:end of (?:the )?month|eom|month end)${E}`, "iu"), resolve: (_m, t) => ({ date: endOfMonth(t) }) },
  { re: new RegExp(`${B}(?:end of (?:the )?week|eow|week end)${E}`, "iu"), resolve: (_m, t) => ({ date: nextOrThis(t, 5) }) },
  { re: new RegExp(`${B}(next|this|agle|is)?\\s*(?:on\\s+)?(${WD})${E}`, "iu"), resolve: (m, t) => {
      const wd = WEEKDAYS[m[2].toLowerCase()];
      if (wd === undefined) return null;
      const q = (m[1] ?? "").toLowerCase();
      if (q === "this" || q === "is") return { date: nextOrThis(t, wd) };
      return { date: nextWeekday(t, wd, q === "next" || q === "agle") };
    } },
  // ISO date
  { re: /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/u, resolve: (m) => {
      const d = ymd(Number(m[1]), Number(m[2]), Number(m[3]));
      return d ? { date: d } : null;
    } },
  // 15 dec, 15th december, 15 dec 2026
  { re: new RegExp(`${B}(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MON})(?:\\s+(\\d{4}))?${E}`, "iu"), resolve: (m, t) => {
      const mo = MONTHS[m[2].toLowerCase()];
      const d = m[3] ? ymd(Number(m[3]), mo, Number(m[1])) : upcoming(t, mo, Number(m[1]));
      return d ? { date: d } : null;
    } },
  // dec 15, december 15th
  { re: new RegExp(`${B}(${MON})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?${E}`, "iu"), resolve: (m, t) => {
      const mo = MONTHS[m[1].toLowerCase()];
      const d = m[3] ? ymd(Number(m[3]), mo, Number(m[2])) : upcoming(t, mo, Number(m[2]));
      return d ? { date: d } : null;
    } },
  // 15/12 or 15/12/2026 (day first, as in India)
  { re: /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/u, resolve: (m, t) => {
      const day = Number(m[1]);
      const mo = Number(m[2]);
      if (m[3]) {
        const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
        const d = ymd(y, mo, day);
        return d ? { date: d } : null;
      }
      const d = upcoming(t, mo, day);
      return d ? { date: d } : null;
    } },
  // on the 15th
  { re: new RegExp(`${B}(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(st|nd|rd|th)${E}`, "iu"), resolve: (m, t) => {
      const day = Number(m[1]);
      const y = Number(t.slice(0, 4));
      const mo = Number(t.slice(5, 7));
      let d = ymd(y, mo, day);
      if (!d || d < t) d = ymd(mo === 12 ? y + 1 : y, mo === 12 ? 1 : mo + 1, day);
      return d ? { date: d } : null;
    } },
];

function nextOrThis(today: string, wd: number): string {
  const cur = weekdayOf(today);
  return addDays(today, (wd - cur + 7) % 7);
}

const TIME_ONLY = new RegExp(`${B}${TIME_RE}${E}`, "iu");
const POD_RE = new RegExp(`${B}(${POD})${E}`, "iu");

export interface ParseOptions {
  tz?: string;
  now?: Date;
  weekStart?: number;
}

/**
 * Find a date (and optional time) in free text. Returns null when there is
 * none. `matched` covers the date and the time, so a caller can strip both.
 */
export function parseDatePhrase(text: string, opts: ParseOptions = {}): ParsedDate | null {
  const tz = opts.tz ?? DEFAULT_TZ;
  const today = todayIn(tz, opts.now ?? new Date());
  const weekStart = opts.weekStart ?? 1;

  let best: { m: RegExpExecArray; date: string; time?: string | null } | null = null;
  for (const rule of RULES) {
    const m = rule.re.exec(text);
    if (!m) continue;
    const r = rule.resolve(m, today, weekStart);
    if (!r) continue;
    if (!best || m.index < best.m.index) best = { m, date: r.date, time: r.time };
  }

  // time: right after the date, or anywhere when there is no date ("5pm" = today)
  let time: string | null = best?.time ?? null;
  let start = best ? best.m.index : -1;
  let end = best ? best.m.index + best.m[0].length : -1;

  const timeSearchFrom = best ? end : 0;
  const rest = text.slice(timeSearchFrom);
  const tm = TIME_ONLY.exec(rest);
  if (tm) {
    const t = parseTimeParts(tm[2], tm[3], tm[4], !(tm[1] || tm[5]));
    const gap = rest.slice(0, tm.index);
    const adjacent = !best || /^\s*(?:,|at|@|by)?\s*$/i.test(gap);
    if (t && adjacent && !time) {
      time = t;
      const abs = timeSearchFrom + tm.index;
      if (!best) start = abs;
      end = Math.max(end, abs + tm[0].length);
    }
  }
  if (!time) {
    const pm = POD_RE.exec(text);
    if (pm) {
      time = PART_OF_DAY[pm[1].toLowerCase()] ?? null;
      if (time) {
        if (start < 0 || pm.index < start) start = pm.index;
        end = Math.max(end, pm.index + pm[0].length);
      }
    }
  }
  if (!best && !time) return null;

  let date = best ? best.date : today;
  if (!best && time) {
    // a bare time already past today means tomorrow
    const nowParts = toZoned(opts.now ?? new Date(), tz);
    if (time <= nowParts.time) date = addDays(today, 1);
  }
  return { date, time, matched: text.slice(start, end), index: start };
}

/** Remove the recognised phrase (and a dangling "by"/"on"/"due") from a title. */
export function stripPhrase(text: string, parsed: ParsedDate | null): string {
  if (!parsed) return text.trim();
  const before = text.slice(0, parsed.index).replace(/\s*\b(?:by|on|due|before|at|till|until)\s*$/i, "");
  const after = text.slice(parsed.index + parsed.matched.length);
  return (before + " " + after).replace(/\s{2,}/g, " ").trim();
}

// --------------------------------------------------------------------------
// Formatting
// --------------------------------------------------------------------------

export function formatDue(iso: string | null, hasTime: boolean, tz: string = DEFAULT_TZ, now: Date = new Date(), clock24 = false): string {
  if (!iso) return "";
  const z = toZoned(iso, tz);
  const today = todayIn(tz, now);
  const diff = daysBetween(today, z.date);
  let day: string;
  if (diff === 0) day = "Today";
  else if (diff === 1) day = "Tomorrow";
  else if (diff === -1) day = "Yesterday";
  else if (diff > 1 && diff < 7) day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][z.weekday];
  else {
    const [y, m, d] = z.date.split("-").map(Number);
    const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
    day = `${d} ${mon}` + (String(y) !== today.slice(0, 4) ? ` ${y}` : "");
  }
  return hasTime ? `${day}, ${formatTime(z.time, clock24)}` : day;
}

export function formatTime(hhmm: string, clock24 = false): string {
  if (clock24) return hhmm;
  const [h, m] = hhmm.split(":").map(Number);
  const ap = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}${ap}` : `${h12}:${pad(m)}${ap}`;
}

export function formatDate(date: string | null): string {
  if (!date) return "";
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return `${d} ${mon} ${y}`;
}

/** Due date as stored: date-only dues sit at the end of the day in `tz`. */
export function dueToIso(date: string, time: string | null, tz: string = DEFAULT_TZ): { due_at: string; due_has_time: boolean } {
  return { due_at: fromZoned(date, time ?? "23:59", tz), due_has_time: time !== null };
}

export function isOverdue(iso: string | null, hasTime: boolean, tz: string = DEFAULT_TZ, now: Date = new Date()): boolean {
  if (!iso) return false;
  if (hasTime) return new Date(iso).getTime() < now.getTime();
  return toZoned(iso, tz).date < todayIn(tz, now);
}

// --------------------------------------------------------------------------
// Display in the user's own zone (India by default)
// --------------------------------------------------------------------------

let displayTz: string = DEFAULT_TZ;
/** Set once the profile has loaded; every timestamp the app prints follows it. */
export function setDisplayTz(tz: string | null | undefined): void { displayTz = tz || DEFAULT_TZ; }
export function getDisplayTz(): string { return displayTz; }

const fmt = (tz: string, o: Intl.DateTimeFormatOptions) => {
  try { return new Intl.DateTimeFormat("en-IN", { timeZone: tz, ...o }); } catch { return new Intl.DateTimeFormat("en-IN", { timeZone: DEFAULT_TZ, ...o }); }
};

/** "16 Dec, 3:42 pm" in the profile's zone. */
export function fmtStamp(v: string | Date, tz: string = displayTz): string {
  return fmt(tz, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(v));
}
/** "16 Dec 2026" in the profile's zone. */
export function fmtDay(v: string | Date, tz: string = displayTz): string {
  return fmt(tz, { day: "numeric", month: "short", year: "numeric" }).format(new Date(v));
}
/** "3:42 pm" */
export function fmtClock(v: string | Date = new Date(), tz: string = displayTz): string {
  return fmt(tz, { hour: "numeric", minute: "2-digit" }).format(new Date(v));
}
/** "Tuesday, 16 December" */
export function fmtLongDay(v: string | Date = new Date(), tz: string = displayTz): string {
  return fmt(tz, { weekday: "long", day: "numeric", month: "long" }).format(new Date(v));
}
/** Hour of day (0-23) in `tz`. */
export function hourIn(tz: string = displayTz, now: Date = new Date()): number {
  return Number(toZoned(now, tz).time.slice(0, 2));
}

/** "+5:30" style offset now. */
export function offsetLabel(tz: string, now: Date = new Date()): string {
  const m = tzOffsetMinutes(tz, now);
  const sign = m < 0 ? "-" : "+";
  const a = Math.abs(m);
  return `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${pad(a % 60)}` : ""}`;
}

const SHORT: Record<string, string> = {
  "Asia/Kolkata": "IST", "Asia/Calcutta": "IST", "UTC": "UTC", "Etc/UTC": "UTC",
  "Asia/Dubai": "GST", "Asia/Singapore": "SGT", "Europe/London": "UK", "Asia/Tokyo": "JST",
  "Asia/Kathmandu": "NPT", "Asia/Dhaka": "BST", "Asia/Colombo": "IST (LK)",
};
/** A short name people recognise: IST for India. */
export function zoneShort(tz: string): string {
  return SHORT[tz] ?? tz.split("/").pop()!.replace(/_/g, " ");
}

/** The zones shown first in the picker; India leads. */
export const COMMON_ZONES: [string, string][] = [
  ["Asia/Kolkata", "India (IST)"], ["Asia/Dubai", "Dubai, Gulf"], ["Asia/Singapore", "Singapore"], ["Asia/Kathmandu", "Nepal"],
  ["Asia/Dhaka", "Bangladesh"], ["Asia/Colombo", "Sri Lanka"], ["Europe/London", "London"], ["Europe/Berlin", "Central Europe"],
  ["America/New_York", "US Eastern"], ["America/Chicago", "US Central"], ["America/Los_Angeles", "US Pacific"],
  ["Australia/Sydney", "Sydney"], ["UTC", "UTC"],
];
/** "India (IST), UTC+5:30" for the picker and the header chip. */
export function zoneLabel(tz: string, now: Date = new Date()): string {
  const common = COMMON_ZONES.find(([z]) => z === tz || (tz === "Asia/Calcutta" && z === "Asia/Kolkata"));
  return `${common ? common[1] : tz.replace(/_/g, " ")}, ${offsetLabel(tz, now)}`;
}
/** The zone this device is set to. */
export function deviceZone(): string | null {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}
