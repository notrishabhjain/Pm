// Small helpers shared by the Edge Functions. Pure, and unit-tested in the app.

/** Only public https hosts: never plain http, a bare IP address or a private name. */
export function isSafeUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    const h = u.hostname.toLowerCase().replace(/\.+$/, "");      // "localhost." is localhost
    if (!h.includes(".")) return false;                          // localhost, and single-word intranet names
    if (/\.(local|internal|localhost|lan|home|corp|intranet)$/.test(h)) return false;
    if (/^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return false;
    return !/(^|\.)(nip\.io|sslip\.io|localtest\.me)$/.test(h);    // public names that point at private addresses
  } catch {
    return false;
  }
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

export async function sha256Hex(message: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message)));
}

/**
 * Whether a request comes from the scheduler. It carries the service-role key;
 * a browser only ever has the public key or a person's own session. Supabase
 * has already checked the token's signature before the function runs, so its
 * role can be read from it: that keeps an older service-role key working after
 * the project's own copy changes.
 */
export function fromScheduler(authorization: string | null, serviceKey: string): boolean {
  const token = (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;
  if (token === serviceKey) return true;
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part)).role === "service_role";
  } catch {
    return false;
  }
}
