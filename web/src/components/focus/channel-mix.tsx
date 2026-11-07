"use client";

import { useMemo } from "react";
import type { Allocation } from "@/lib/plan/optimizer";
import { CHANNEL_LABELS, CHANNELS, type Channel, channelColor, type PlanCurve, usd } from "@/lib/plan/types";

/**
 * The channel mix: one stacked bar per focus area (or one for the plan),
 * segments in the channels' fixed color order with a 2px surface gap, the
 * money and new patients beside it. A legend names the channels present.
 */

export interface MixRow {
  zcta: string;
  label: string;
  spend: number;
  nbrx: number;
  segments: { channel: Channel; spend: number; nbrx: number }[];
}

/** The allocation, gathered by area (in `order`) and channel. */
export function mixRows(
  curves: PlanCurve[],
  allocation: Allocation,
  names: Map<string, string>,
  order?: string[],
): MixRow[] {
  const byArea = new Map<string, MixRow>();
  curves.forEach((c, i) => {
    const s = allocation.spend[i];
    const n = allocation.nbrx[i];
    const row = byArea.get(c.zcta) ?? {
      zcta: c.zcta,
      label: names.get(c.zcta) ?? c.zcta,
      spend: 0,
      nbrx: 0,
      segments: [],
    };
    row.spend += s;
    row.nbrx += n;
    if (s >= 1) row.segments.push({ channel: c.channel, spend: s, nbrx: n });
    byArea.set(c.zcta, row);
  });
  for (const row of byArea.values()) {
    row.segments.sort((a, b) => CHANNELS.indexOf(a.channel) - CHANNELS.indexOf(b.channel));
  }
  const rows = [...byArea.values()];
  if (order) rows.sort((a, b) => order.indexOf(a.zcta) - order.indexOf(b.zcta));
  return rows;
}

/** The plan by channel: spend and new patients. */
export function byChannel(curves: PlanCurve[], allocation: Allocation) {
  const out = new Map<Channel, { spend: number; nbrx: number }>();
  curves.forEach((c, i) => {
    const v = out.get(c.channel) ?? { spend: 0, nbrx: 0 };
    v.spend += allocation.spend[i];
    v.nbrx += allocation.nbrx[i];
    out.set(c.channel, v);
  });
  return CHANNELS.filter((c) => out.has(c)).map((channel) => ({
    channel,
    ...(out.get(channel) ?? { spend: 0, nbrx: 0 }),
  }));
}

export function ChannelLegend({ channels }: { channels: Channel[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted" aria-label="Channels">
      {channels.map((c) => (
        <li key={c} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: channelColor(c) }} aria-hidden />
          {CHANNEL_LABELS[c]}
        </li>
      ))}
    </ul>
  );
}

function Segments({ segments, width }: { segments: MixRow["segments"]; width: number }) {
  return (
    <div className="flex h-3 gap-[2px] overflow-hidden rounded-[4px]" style={{ width: `${width}%` }}>
      {segments.map((s) => (
        <span
          key={s.channel}
          className="h-full first:rounded-l-[4px] last:rounded-r-[4px]"
          style={{ flexGrow: s.spend, flexBasis: 0, background: channelColor(s.channel), minWidth: 2 }}
          title={`${CHANNEL_LABELS[s.channel]}: ${usd(s.spend)} → ${s.nbrx.toFixed(1)} new patients a year`}
        />
      ))}
    </div>
  );
}

export function MixBars({ rows, onPick }: { rows: MixRow[]; onPick?: (zcta: string) => void }) {
  const max = Math.max(...rows.map((r) => r.spend), 1);
  const present = useMemo(
    () => CHANNELS.filter((c) => rows.some((r) => r.segments.some((s) => s.channel === c))),
    [rows],
  );
  return (
    <div className="space-y-2">
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.zcta}>
            <button
              type="button"
              disabled={!onPick}
              onClick={() => onPick?.(r.zcta)}
              className="block w-full rounded-md px-1 py-0.5 text-left enabled:hover:bg-hover"
            >
              <span className="flex items-baseline gap-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate text-ink">{r.label}</span>
                <span className="shrink-0 text-[11px] text-muted tabular-nums">{usd(r.spend)}</span>
                <span className="w-16 shrink-0 text-right text-[11px] text-ink tabular-nums">
                  {r.nbrx.toFixed(0)} NBRx
                </span>
              </span>
              <span className="mt-0.5 block">
                {r.segments.length ? (
                  <Segments segments={r.segments} width={(r.spend / max) * 100} />
                ) : (
                  <span className="block text-[11px] text-subtle">Nothing funded at this budget</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ChannelLegend channels={present} />
    </div>
  );
}
