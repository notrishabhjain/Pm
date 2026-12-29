"use client";

import { Area, Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartProps } from "./Chart";

const TICK = { fill: "var(--rj-muted)", style: { fontSize: "var(--rj-t-s)" } };
const TIP = { background: "var(--rj-surface)", border: 0, borderRadius: 14, boxShadow: "var(--rj-shadow-float)", fontSize: "var(--rj-t-s)" };

/** The only file that touches the chart library. Load it through Chart.tsx. */
export default function ChartImpl({ data, x, series, legend, shortDates, unit, titleKey, onPick }: ChartProps) {
  return (
    <ResponsiveContainer>
      <ComposedChart data={data} onClick={onPick ? (e) => {
        const label = (e as { activeLabel?: string | number } | null)?.activeLabel;
        if (label != null) onPick(String(label));
      } : undefined}>
        <CartesianGrid stroke="var(--rj-line)" vertical={false} />
        <XAxis dataKey={x} tick={TICK} stroke="var(--rj-line-strong)" tickLine={false} tickFormatter={shortDates ? (d: string) => d.slice(5) : undefined} />
        <YAxis tick={TICK} axisLine={false} tickLine={false} width={44} allowDecimals={unit !== "count"} />
        <Tooltip cursor={{ fill: "var(--rj-surface-2)" }} contentStyle={TIP} itemStyle={{ color: "var(--rj-text)" }}
          formatter={unit === "days" ? (v) => `${Number(v).toFixed(1)} days` : undefined}
          labelFormatter={titleKey ? (_l, p) => String((p?.[0]?.payload as Record<string, unknown> | undefined)?.[titleKey] ?? "") : undefined}
        />
        {legend ? <Legend wrapperStyle={{ fontSize: "var(--rj-t-s)" }} formatter={(v) => <span className="text-ink">{v}</span>} /> : null}
        {series.map((s) => {
          const { key, name } = s;
          if (s.as === "bar") return <Bar key={key} dataKey={key} name={name} fill={s.colour} radius={[6, 6, 0, 0]} maxBarSize={40} />;
          if (s.as === "area") return <Area key={key} dataKey={key} name={name} type="monotone" stackId="1" stroke={s.colour} fill={s.colour} fillOpacity={0.55} />;
          return <Line key={key} dataKey={key} name={name} type={s.step ? "stepAfter" : "monotone"} stroke={s.colour} strokeWidth={s.quiet ? 2 : 3} strokeDasharray={s.dashed ? "5 5" : undefined} dot={s.quiet ? false : undefined} />;
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
