// Link previews (FR-INT-1): recognise Jira, Linear, GitHub and Google Docs
// links and turn each provider's answer into one shape. Pure functions, used
// by the link-preview Edge Function and unit-tested in the app.

export type Provider = "github" | "linear" | "jira" | "gdocs" | "web";

export interface ParsedLink {
  provider: Provider;
  url: string;
  /** github: owner/repo#123 (issue or pull); linear: ABC-123; jira: ABC-123; gdocs: doc kind */
  key?: string;
  owner?: string;
  repo?: string;
  number?: number;
  kind?: "issue" | "pull" | "doc" | "sheet" | "slides" | "repo";
  host?: string;
}

export interface Preview {
  url: string;
  provider: Provider;
  ok: boolean;
  title?: string;
  state?: string;
  detail?: string;
  error?: string;
}

const URL_RE = /\bhttps:\/\/[^\s<>"')\]]+/gi;

/** https links in free text, de-duplicated, trailing punctuation trimmed. */
export function findUrls(text: string, limit = 10): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(URL_RE)) {
    const u = m[0].replace(/[.,;:!?]+$/, "");
    if (!out.includes(u)) out.push(u);
    if (out.length >= limit) break;
  }
  return out;
}

/** Only public https hosts: never plain http or an address on a private network. */
export function isSafeUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost")) return false;
    if (/^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return false;
    return true;
  } catch {
    return false;
  }
}

export function parseLink(raw: string): ParsedLink {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { provider: "web", url: raw };
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "github.com" && parts.length >= 2) {
    const [owner, repo, kind, num] = parts;
    if ((kind === "issues" || kind === "pull") && /^\d+$/.test(num ?? "")) {
      return { provider: "github", url: raw, owner, repo, number: Number(num), kind: kind === "pull" ? "pull" : "issue", key: `${owner}/${repo}#${num}` };
    }
    if (parts.length === 2) return { provider: "github", url: raw, owner, repo, kind: "repo", key: `${owner}/${repo}` };
  }
  if (host === "linear.app") {
    const i = parts.indexOf("issue");
    if (i >= 0 && parts[i + 1] && /^[A-Z][A-Z0-9]*-\d+$/i.test(parts[i + 1])) {
      return { provider: "linear", url: raw, key: parts[i + 1].toUpperCase(), kind: "issue" };
    }
  }
  if (host.endsWith(".atlassian.net") || host.includes("jira")) {
    const browse = parts.indexOf("browse");
    const key = browse >= 0 ? parts[browse + 1] : u.searchParams.get("selectedIssue") ?? undefined;
    if (key && /^[A-Z][A-Z0-9_]*-\d+$/i.test(key)) return { provider: "jira", url: raw, key: key.toUpperCase(), host, kind: "issue" };
  }
  if (host === "docs.google.com") {
    const kind = parts[0] === "spreadsheets" ? "sheet" : parts[0] === "presentation" ? "slides" : "doc";
    return { provider: "gdocs", url: raw, kind };
  }
  return { provider: "web", url: raw };
}

/** GitHub REST issue or pull -> preview. A pull's "merged" beats "closed". */
export function fromGithub(link: ParsedLink, body: Record<string, unknown>): Preview {
  const merged = Boolean(body.merged_at) || body.merged === true;
  const draft = body.draft === true;
  const state = merged ? "merged" : draft && body.state === "open" ? "draft" : String(body.state ?? "");
  const title = link.kind === "repo" ? String(body.full_name ?? link.key) : String(body.title ?? "");
  const detail = link.kind === "repo" ? String(body.description ?? "") : link.key;
  return { url: link.url, provider: "github", ok: Boolean(title), title, state: link.kind === "repo" ? undefined : state, detail };
}

/** Linear GraphQL issue -> preview. */
export function fromLinear(link: ParsedLink, body: { data?: { issue?: { title?: string; state?: { name?: string }; assignee?: { name?: string } | null } | null } }): Preview {
  const issue = body?.data?.issue;
  if (!issue?.title) return { url: link.url, provider: "linear", ok: false, error: "Not found, or the key cannot see it" };
  return { url: link.url, provider: "linear", ok: true, title: issue.title, state: issue.state?.name, detail: [link.key, issue.assignee?.name].filter(Boolean).join(" · ") };
}

/** Jira REST issue -> preview. */
export function fromJira(link: ParsedLink, body: { key?: string; fields?: { summary?: string; status?: { name?: string }; assignee?: { displayName?: string } | null } }): Preview {
  const f = body?.fields;
  if (!f?.summary) return { url: link.url, provider: "jira", ok: false, error: "Not found, or the token cannot see it" };
  return { url: link.url, provider: "jira", ok: true, title: f.summary, state: f.status?.name, detail: [body.key ?? link.key, f.assignee?.displayName].filter(Boolean).join(" · ") };
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

/** og:title, then <title>, from the first part of an HTML page. */
export function titleFromHtml(html: string): string | undefined {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i)
    ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']/i);
  const t = og?.[1] ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const clean = t ? decodeEntities(t).replace(/\s+/g, " ").trim() : "";
  if (!clean) return undefined;
  return clean.replace(/\s+-\s+Google (Docs|Sheets|Slides)$/i, "");
}

/** A Google sign-in page is not the document's title. */
export function isSignInTitle(title: string | undefined): boolean {
  return !title || /^(sign in|google (docs|sheets|slides)|google accounts?)$/i.test(title.trim());
}
