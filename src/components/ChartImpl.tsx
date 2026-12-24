"use client";

import { Area, Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartProps } from "./Chart";

/** The only file that touches the chart library. Load it through Chart.tsx. */
export default function ChartImpl({ data, x, series, legend, shortDates, unit, titleKey, onPick }: ChartProps) {
  return (
    <ResponsiveContainer>
      <ComposedChart data={data} onClick={onPick ? (e) => {
        const label = (e as { activeLabel?: string | number } | null)?.activeLabel;
        if (label != null) onPick(String(label));
      } : undefined}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
        <XAxis dataKey={x} fontSize={11} tickFormatter={shortDates ? (d: string) => d.slice(5) : undefined} />
        <YAxis fontSize={11} allowDecimals={unit !== "count"} />
        <Tooltip
          formatter={unit === "days" ? (v) => `${Number(v).toFixed(1)} days` : undefined}
          labelFormatter={titleKey ? (_l, p) => String((p?.[0]?.payload as Record<string, unknown> | undefined)?.[titleKey] ?? "") : undefined}
        />
        {legend ? <Legend /> : null}
        {series.map((s) => {
          const { key, name } = s;
          if (s.as === "bar") return <Bar key={key} dataKey={key} name={name} fill={s.colour} />;
          if (s.as === "area") return <Area key={key} dataKey={key} name={name} type="monotone" stackId="1" stroke={s.colour} fill={s.fill ?? s.colour} />;
          return <Line key={key} dataKey={key} name={name} type={s.step ? "stepAfter" : "monotone"} stroke={s.colour} strokeWidth={s.quiet ? 1 : 2} strokeDasharray={s.dashed ? "5 5" : undefined} dot={s.quiet ? false : undefined} />;
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
