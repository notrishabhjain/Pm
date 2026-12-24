"use client";

import dynamic from "next/dynamic";

interface ChartSeries {
  key: string;
  name: string;
  as: "bar" | "area" | "line";
  colour: string;
  /** area: a lighter fill than the line */
  fill?: string;
  /** line: thin, without dots */
  quiet?: boolean;
  dashed?: boolean;
  step?: boolean;
}

export interface ChartProps {
  data: object[];
  /** the field along the bottom */
  x: string;
  series: ChartSeries[];
  legend?: boolean;
  /** show 2026-12-24 as 12-24 along the bottom */
  shortDates?: boolean;
  unit?: "count" | "days";
  /** head the tooltip with this field instead of the x value */
  titleKey?: string;
  /** called with the x value that was clicked */
  onPick?: (label: string) => void;
}

const Impl = dynamic(() => import("./ChartImpl"), { ssr: false, loading: () => <p className="p-4 text-sm muted">Loading chart…</p> });

/** Every chart in the app. The chart library is large, so it is fetched only when a chart is on screen. */
export function Chart({ className = "h-56", ...props }: ChartProps & { className?: string }) {
  return <div className={className}><Impl {...props} /></div>;
}
