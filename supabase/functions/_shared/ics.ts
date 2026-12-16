// iCalendar (RFC 5545) reader for read-only calendar sync (FR-PLN-2).
//
// Reads the private iCal address Google Calendar and Outlook both offer, and
// expands recurring events into the window asked for. Covers what those two
// produce: VEVENT with DTSTART/DTEND/DURATION, TZID (IANA names, or a
// VTIMEZONE's standard offset for Windows names), all-day dates, RRULE with
// FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY,
// EXDATE, RECURRENCE-ID overrides, and STATUS:CANCELLED.
// Shared by the calendar Edge Function and the unit tests; no imports.

export interface IcsEvent {
  uid: string;
  title: string;
  start: string; // ISO UTC
  end: string;   // ISO UTC
  allDay: boolean;
  location: string | null;
  attendees: string[];
}

interface Prop { name: string; params: Record<string, string>; value: string }

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function parseLine(line: string): Prop | null {
  const colon = (() => {
    let q = false;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') q = !q;
      else if (line[i] === ":" && !q) return i;
    }
    return -1;
  })();
  if (colon < 0) return null;
  const [name, ...ps] = line.slice(0, colon).split(";");
  const params: Record<string, string> = {};
  for (const p of ps) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

const unescape = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

/** Minutes east of UTC for an IANA zone at an instant. */
function ianaOffset(tz: string, at: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at);
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"), g("second"));
    return Math.round((asUtc - at.getTime()) / 60000);
  } catch {
    return null;
  }
}

type Zones = Map<string, number>; // TZID -> fixed offset minutes, from VTIMEZONE

/** Wall-clock fields in a zone to a UTC epoch. */
function wallToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string | null, zones: Zones): number {
  const naive = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!tz) return naive;
  const fixed = zones.get(tz);
  const guess = ianaOffset(tz, new Date(naive));
  if (guess == null) return naive - (fixed ?? 0) * 60000;
  // two passes settle the offset across DST changes
  let t = naive - guess * 60000;
  const again = ianaOffset(tz, new Date(t));
  if (again != null && again !== guess) t = naive - again * 60000;
  return t;
}

interface Stamp { utc: number; allDay: boolean; wall: [number, number, number, number, number, number]; tz: string | null }

function parseStamp(p: Prop, zones: Zones): Stamp | null {
  const v = p.value.trim();
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (date || p.params.VALUE === "DATE") {
    const m = date ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    if (!m) return null;
    const wall: Stamp["wall"] = [+m[1], +m[2], +m[3], 0, 0, 0];
    return { utc: Date.UTC(wall[0], wall[1] - 1, wall[2]), allDay: true, wall, tz: null };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) return null;
  const wall: Stamp["wall"] = [+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]];
  const tz = m[7] ? null : p.params.TZID ?? null;
  const utc = m[7] ? Date.UTC(wall[0], wall[1] - 1, wall[2], wall[3], wall[4], wall[5]) : wallToUtc(...wall, tz, zones);
  return { utc, allDay: false, wall, tz };
}

function parseDuration(v: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return 0;
  const ms = ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 86400 + +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

interface Raw {
  props: Prop[];
  get(name: string): Prop | undefined;
  all(name: string): Prop[];
}

function blocks(lines: string[], kind: string): Raw[] {
  const out: Raw[] = [];
  let cur: Prop[] | null = null;
  let depth = 0;
  for (const line of lines) {
    if (line === `BEGIN:${kind}`) { cur = []; depth = 0; continue; }
    if (!cur) continue;
    if (line.startsWith("BEGIN:")) depth++;
    else if (line === `END:${kind}` && depth === 0) {
      const props = cur;
      out.push({ props, get: (n) => props.find((p) => p.name === n), all: (n) => props.filter((p) => p.name === n) });
      cur = null;
      continue;
    } else if (line.startsWith("END:")) depth--;
    else if (depth === 0) {
      const p = parseLine(line);
      if (p) cur.push(p);
    }
  }
  return out;
}

function vtimezones(lines: string[]): Zones {
  const zones: Zones = new Map();
  let tzid: string | null = null;
  let inStd = false;
  for (const line of lines) {
    if (line === "BEGIN:VTIMEZONE") tzid = null;
    else if (line.startsWith("TZID:") && !inStd) tzid = line.slice(5);
    else if (line === "BEGIN:STANDARD") inStd = true;
    else if (line === "END:STANDARD") inStd = false;
    else if (inStd && tzid && line.startsWith("TZOFFSETTO:")) {
      const m = /^([+-])(\d{2})(\d{2})/.exec(line.slice(11));
      if (m) zones.set(tzid, (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]));
    }
  }
  return zones;
}

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Occurrence starts (as wall-clock fields) of a recurring event, up to `until` (UTC ms). */
function expand(start: Stamp, rule: string, untilMs: number, zones: Zones, cap = 1000): Stamp[] {
  const r: Record<string, string> = {};
  for (const part of rule.split(";")) {
    const [k, v] = part.split("=");
    if (k && v) r[k.toUpperCase()] = v;
  }
  const freq = r.FREQ;
  const interval = Math.max(1, Number(r.INTERVAL ?? 1));
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? parseStamp({ name: "UNTIL", params: {}, value: r.UNTIL }, zones)?.utc ?? Infinity : Infinity;
  const byDay = r.BYDAY ? r.BYDAY.split(",").map((d) => ({ n: d.length > 2 ? Number(d.slice(0, -2)) : 0, wd: DAYS.indexOf(d.slice(-2)) })) : null;
  const byMonthDay = r.BYMONTHDAY ? r.BYMONTHDAY.split(",").map(Number) : null;
  const [y0, mo0, d0, h, mi, s] = start.wall;
  const make = (y: number, mo: number, d: number): Stamp => {
    const dt = new Date(Date.UTC(y, mo - 1, d));
    const wall: Stamp["wall"] = [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), h, mi, s];
    const utc = start.allDay ? Date.UTC(wall[0], wall[1] - 1, wall[2]) : start.tz ? wallToUtc(...wall, start.tz, zones) : Date.UTC(wall[0], wall[1] - 1, wall[2], h, mi, s);
    return { utc, allDay: start.allDay, wall, tz: start.tz };
  };
  const out: Stamp[] = [];
  const stopAt = Math.min(until, untilMs);
  let n = 0;
  const push = (st: Stamp) => {
    if (st.utc < start.utc) return true;
    if (st.utc > stopAt || n >= count) return false;
    n++;
    out.push(st);
    return out.length < cap;
  };
  const daysInMonth = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
  for (let i = 0; i < cap * 4; i++) {
    let cands: Stamp[] = [];
    if (freq === "DAILY") cands = [make(y0, mo0, d0 + i * interval)];
    else if (freq === "WEEKLY") {
      const anchor = new Date(Date.UTC(y0, mo0 - 1, d0 + i * 7 * interval));
      const wk0 = anchor.getUTCDay();
      const wds = byDay ? byDay.map((b) => b.wd).sort((a, b) => ((a - 1 + 7) % 7) - ((b - 1 + 7) % 7)) : [new Date(Date.UTC(y0, mo0 - 1, d0)).getUTCDay()];
      // week starts Monday (WKST default)
      const monday = anchor.getUTCDate() - ((wk0 + 6) % 7);
      cands = wds.map((wd) => make(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, monday + ((wd + 6) % 7)));
    } else if (freq === "MONTHLY") {
      const ym = new Date(Date.UTC(y0, mo0 - 1 + i * interval, 1));
      const y = ym.getUTCFullYear(), mo = ym.getUTCMonth() + 1, dim = daysInMonth(y, mo);
      if (byMonthDay) cands = byMonthDay.map((d) => (d < 0 ? dim + d + 1 : d)).filter((d) => d >= 1 && d <= dim).sort((a, b) => a - b).map((d) => make(y, mo, d));
      else if (byDay) {
        for (const b of byDay) {
          const days: number[] = [];
          for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() === b.wd) days.push(d);
          const pick = b.n === 0 ? days : b.n > 0 ? [days[b.n - 1]] : [days[days.length + b.n]];
          cands.push(...pick.filter((d) => d !== undefined).map((d) => make(y, mo, d)));
        }
        cands.sort((a, b) => a.utc - b.utc);
      } else if (d0 <= dim) cands = [make(y, mo, d0)];
    } else if (freq === "YEARLY") {
      const y = y0 + i * interval;
      if (d0 <= daysInMonth(y, mo0)) cands = [make(y, mo0, d0)];
    } else break;
    let go = true;
    for (const c of cands) if (!(go = push(c))) break;
    if (!go) break;
    const last = cands.at(-1);
    if (last && last.utc > stopAt) break;
  }
  return out;
}

/** Events overlapping [fromMs, toMs]. Recurring events are expanded; cancelled ones dropped. */
export function parseIcs(text: string, fromMs: number, toMs: number): IcsEvent[] {
  const lines = unfold(text);
  const zones = vtimezones(lines);
  const evs = blocks(lines, "VEVENT");
  const overrides = new Map<string, Raw>(); // uid|recurrence-id utc
  for (const e of evs) {
    const rid = e.get("RECURRENCE-ID");
    const uid = e.get("UID")?.value;
    if (rid && uid) {
      const st = parseStamp(rid, zones);
      if (st) overrides.set(`${uid}|${st.utc}`, e);
    }
  }
  const out: IcsEvent[] = [];
  const emit = (e: Raw, start: Stamp, durationMs: number, uid: string) => {
    if ((e.get("STATUS")?.value ?? "").toUpperCase() === "CANCELLED") return;
    const end = start.utc + durationMs;
    if (end <= fromMs || start.utc >= toMs) return;
    out.push({
      uid,
      title: unescape(e.get("SUMMARY")?.value ?? "(no title)").slice(0, 300),
      start: new Date(start.utc).toISOString(),
      end: new Date(end).toISOString(),
      allDay: start.allDay,
      location: e.get("LOCATION") ? unescape(e.get("LOCATION")!.value).slice(0, 300) : null,
      attendees: e.all("ATTENDEE").map((a) => a.params.CN ?? a.value.replace(/^mailto:/i, "")).slice(0, 50),
    });
  };
  for (const e of evs) {
    const uid = e.get("UID")?.value ?? "";
    const dts = e.get("DTSTART");
    if (!dts) continue;
    const start = parseStamp(dts, zones);
    if (!start) continue;
    const dte = e.get("DTEND");
    const end = dte ? parseStamp(dte, zones) : null;
    const dur = end ? end.utc - start.utc : e.get("DURATION") ? parseDuration(e.get("DURATION")!.value) : start.allDay ? 86400000 : 0;
    if (e.get("RECURRENCE-ID")) { emit(e, start, dur, uid); continue; }
    const rule = e.get("RRULE")?.value;
    if (!rule) { emit(e, start, dur, uid); continue; }
    const ex = new Set(e.all("EXDATE").flatMap((p) => p.value.split(",").map((v) => parseStamp({ ...p, value: v }, zones)?.utc)).filter((x): x is number => x != null));
    for (const occ of expand(start, rule, toMs, zones)) {
      if (ex.has(occ.utc) || overrides.has(`${uid}|${occ.utc}`)) continue;
      emit(e, occ, dur, uid);
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
