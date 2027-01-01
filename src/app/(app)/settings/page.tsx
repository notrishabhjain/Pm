"use client";

import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Empty, Icon, Input, PageHeader, Spinner } from "@/components/ui";
import { LookTab } from "@/components/settings/LookTab";
import { ProfileTab } from "@/components/settings/ProfileTab";
import { searchSettings, SETTINGS_GROUPS, type SettingsId } from "@/lib/settingsCatalog";

// Each page is its own file and is fetched when it is opened.
const VIEWS: Record<SettingsId, React.ComponentType> = {
  profile: ProfileTab,
  look: LookTab,
  ai: dynamic(() => import("@/components/settings/AiTab").then((m) => m.AiTab), { loading: () => <Spinner /> }),
  sync: dynamic(() => import("@/components/settings/SyncTab").then((m) => m.SyncTab), { loading: () => <Spinner /> }),
  notifications: dynamic(() => import("@/components/settings/NotifyTab").then((m) => m.NotifyTab), { loading: () => <Spinner /> }),
  integrations: dynamic(() => import("@/components/Integrations").then((m) => m.IntegrationsTab), { loading: () => <Spinner /> }),
  account: dynamic(() => import("@/components/settings/AccountTab").then((m) => m.AccountTab), { loading: () => <Spinner /> }),
  data: dynamic(() => import("@/components/settings/DataTab").then((m) => m.DataTab), { loading: () => <Spinner /> }),
};

export default function SettingsPage() {
  return <Suspense><Settings /></Suspense>;
}

/** A list of pages under plain headings, with a search box, as on the phone. */
function Settings() {
  const asked = useSearchParams().get("tab");
  const [query, setQuery] = useState("");
  const all = SETTINGS_GROUPS.flatMap((g) => g.pages);
  const page = all.find((p) => p.id === asked);

  if (page) {
    const View = VIEWS[page.id];
    return (
      <div className="mx-auto max-w-3xl">
        <Link href="/settings" className="mb-2 inline-flex min-h-11 items-center gap-2 font-semibold text-brand"><Icon name="chevron-left" />Settings</Link>
        <PageHeader title={page.title} />
        <View />
      </div>
    );
  }

  const found = searchSettings(query);
  const row = (id: SettingsId, title: string, line: string) => (
    <Link key={id + title} href={`/settings?tab=${id}`} className="flex min-h-14 items-center gap-4 rounded-md px-3 py-2 text-base hover:bg-surface-2">
      <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-sm muted">{line}</span></span>
      <Icon name="chevron-right" className="size-5 text-faint" />
    </Link>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" />
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search settings" aria-label="Search settings" />
      {query.trim() ? (
        found.length ? <div className="panel p-2">{found.map((f) => row(f.page, f.title, `In ${all.find((p) => p.id === f.page)!.title}`))}</div>
          : <Empty>No setting matches that. Try another word.</Empty>
      ) : SETTINGS_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2 className="mb-2 text-lg font-semibold">{g.title}</h2>
          <div className="panel p-2">{g.pages.map((p) => row(p.id, p.title, p.line))}</div>
        </section>
      ))}
    </div>
  );
}
