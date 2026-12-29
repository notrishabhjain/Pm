"use client";

import { Suspense } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader, Spinner, Tabs } from "@/components/ui";
import { LookTab } from "@/components/settings/LookTab";
import { ProfileTab } from "@/components/settings/ProfileTab";

// Each tab is its own file and is fetched when it is opened.
const TABS = {
  profile: { label: "Profile", View: ProfileTab },
  look: { label: "Look", View: LookTab },
  ai: { label: "AI", View: dynamic(() => import("@/components/settings/AiTab").then((m) => m.AiTab), { loading: () => <Spinner /> }) },
  sync: { label: "TaskMind sync", View: dynamic(() => import("@/components/settings/SyncTab").then((m) => m.SyncTab), { loading: () => <Spinner /> }) },
  notifications: { label: "Notifications", View: dynamic(() => import("@/components/settings/NotifyTab").then((m) => m.NotifyTab), { loading: () => <Spinner /> }) },
  integrations: { label: "API and webhooks", View: dynamic(() => import("@/components/Integrations").then((m) => m.IntegrationsTab), { loading: () => <Spinner /> }) },
  account: { label: "Account", View: dynamic(() => import("@/components/settings/AccountTab").then((m) => m.AccountTab), { loading: () => <Spinner /> }) },
  data: { label: "Your data", View: dynamic(() => import("@/components/settings/DataTab").then((m) => m.DataTab), { loading: () => <Spinner /> }) },
};
type Tab = keyof typeof TABS;
const IDS = Object.keys(TABS) as Tab[];

export default function SettingsPage() {
  return <Suspense><Settings /></Suspense>;
}

function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const asked = params.get("tab") as Tab;
  const tab = IDS.includes(asked) ? asked : "profile";
  const { View } = TABS[tab];
  return (
    <div>
      <PageHeader title="Settings" />
      <Tabs label="Settings" value={tab} onChange={(t) => router.replace(`/settings?tab=${t}`)} tabs={IDS.map((id) => ({ id, label: TABS[id].label }))} />
      <View />
    </div>
  );
}
