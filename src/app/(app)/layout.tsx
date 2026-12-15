"use client";

import type { ReactNode } from "react";
import { AuthGate } from "@/components/AuthGate";
import { DataProvider } from "@/lib/data/store";
import { UiProvider } from "@/components/shell/ui-state";
import { AppShell } from "@/components/shell/AppShell";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <DataProvider>
        <UiProvider>
          <AppShell>{children}</AppShell>
        </UiProvider>
      </DataProvider>
    </AuthGate>
  );
}
