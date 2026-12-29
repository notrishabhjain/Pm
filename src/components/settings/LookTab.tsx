"use client";

import { useEffect, useState } from "react";
import { LOOK, readLook, setLook, type Look, type LookKey } from "@/lib/look";
import { Card, cx, Icon } from "@/components/ui";
import { useProfileSave } from "./useProfileSave";
import type { Profile } from "@/lib/types";

/** Colour, text size, spacing, light or dark. Every choice shows at once, on the page behind it. */
export function LookTab() {
  const [look, set] = useState<Look | null>(null);
  const save = useProfileSave();
  useEffect(() => set(readLook()), []);
  if (!look) return null;
  const pick = (k: LookKey, v: string) => {
    set(setLook({ [k]: v }));
    // light or dark has always been kept with the profile as well, so a new device starts with it
    if (k === "theme") void save({ theme: v as Profile["theme"] });
  };
  return (
    <Card title="Look">
      <p className="mb-5 text-base muted">Changes show straight away and are kept on this device, so your phone and your computer can differ.</p>
      <div className="space-y-6">
        <Choice name="colour" label="Colour" look={look} pick={pick} dots />
        <Choice name="text" label="Text size" look={look} pick={pick} />
        <Choice name="space" label="Spacing" hint="Compact fits more on the screen." look={look} pick={pick} />
        <Choice name="theme" label="Light or dark" look={look} pick={pick} />
      </div>
    </Card>
  );
}

function Choice({ name, label, hint, look, pick, dots }: { name: LookKey; label: string; hint?: string; look: Look; pick: (k: LookKey, v: string) => void; dots?: boolean }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{label}{hint ? <span className="ml-2 font-normal muted">{hint}</span> : null}</legend>
      <div className="flex flex-wrap gap-2">
        {LOOK[name].map(([id, word]) => {
          const on = look[name] === id;
          return (
            <label key={id} className={cx("relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-base font-semibold has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand",
              on ? "bg-brand-soft text-brand" : "bg-surface-2 text-ink hover:bg-edge")}>
              <input type="radio" name={`look-${name}`} value={id} checked={on} onChange={() => pick(name, id)} className="absolute! inset-0 size-full! cursor-pointer appearance-none opacity-0" />
              {dots ? <span aria-hidden className={`size-5 rounded-full rj-dot-${id}`} /> : null}
              {word}
              {on ? <Icon name="check" className="size-[18px]" /> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
