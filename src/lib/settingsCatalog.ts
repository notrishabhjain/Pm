/**
 * Every setting, under plain headings, with the words someone might search for.
 * Nothing lives outside this list: the Settings screen is built from it.
 */
export type SettingsId = "profile" | "look" | "sync" | "notifications" | "ai" | "account" | "data" | "integrations";

interface Page {
  id: SettingsId;
  title: string;
  line: string;
  /** what is on the page: [shown when found, extra words that find it] */
  has: [string, string?][];
}

export const SETTINGS_GROUPS: { title: string; pages: Page[] }[] = [
  {
    title: "Everyday",
    pages: [
      { id: "profile", title: "You and your day", line: "Name, time zone, working hours", has: [["Display name"], ["Time zone", "india ist"], ["Week starts on"], ["Working hours"], ["Day size (most tasks Plan my day picks)", "limit today"], ["Close out the day at", "evening"], ["Clock", "12 24 hour"], ["Priority names", "words"], ["What Today suggests"]] },
      { id: "look", title: "Look", line: "Colour, text size, light or dark", has: [["Colour", "theme"], ["Text size", "font bigger smaller"], ["Spacing", "compact"], ["Light or dark", "dark mode"]] },
      { id: "notifications", title: "Notifications", line: "Reminders, briefs, quiet hours", has: [["In the app (the bell)"], ["Push to this and other devices"], ["Email"], ["Remind me before a due time", "reminder"], ["Briefs", "morning evening summary"], ["Weekly review reminder"], ["Quiet hours", "night do not disturb"]] },
    ],
  },
  {
    title: "Your phone and AI",
    pages: [
      { id: "sync", title: "TaskMind phone", line: "Connection, sync now, where tasks go", has: [["Sync now", "refresh"], ["Connection status", "connect"], ["Where TaskMind tasks go", "space project mapping"], ["Field mapping"], ["Sync log", "errors"]] },
      { id: "ai", title: "AI", line: "Your key, model, limits and privacy", has: [["Provider, model and API key", "gemini groq key"], ["Daily token cap", "limit"], ["Mask phone numbers and email addresses", "privacy"], ["Fill in details on new tasks", "background"], ["Sort new notes", "background"], ["Flag promises likely to slip"], ["AI actions", "switch off"], ["Recent AI calls", "log"]] },
    ],
  },
  {
    title: "Account and data",
    pages: [
      { id: "account", title: "Sign-in and security", line: "Password, two-factor, sessions", has: [["Password"], ["Two-factor sign-in", "2fa otp security"], ["Sessions", "devices sign out"]] },
      { id: "data", title: "Your data", line: "Export everything", has: [["Export everything", "download backup json delete"]] },
      { id: "integrations", title: "API and webhooks", line: "Tokens and web addresses, for other software", has: [["API and personal access tokens", "integration"], ["Webhooks", "signing secret"]] },
    ],
  },
];

/** The settings whose name, page or extra words contain every word typed. */
export function searchSettings(query: string): { page: SettingsId; title: string }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_GROUPS.flatMap((g) => g.pages).flatMap((p) => p.has
    .filter(([title, more]) => {
      const hay = `${p.title} ${title} ${more ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .map(([title]) => ({ page: p.id, title })));
}
