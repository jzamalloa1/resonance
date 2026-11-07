"use client";

import {
  ChartColumn,
  GripVertical,
  Hash,
  Map as MapIcon,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  StickyNote,
  Trash2,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useMemo, useState } from "react";
import { type Layout as GridItems, GridLayout, useContainerWidth } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { ChartArtifact } from "@/components/charts/chart-artifact";
import { RateButtons } from "@/components/feedback/rate";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DraftTile, Edit } from "@/lib/dashboards/stage";
import { COLS, type Dashboard, MARGIN, ROW_HEIGHT, type Tile } from "@/lib/dashboards/types";
import { cn } from "@/lib/utils";
import { MiniMap } from "./mini-map";
import { StatBody, TextBody } from "./tile-bodies";

const KIND_ICON = { chart: ChartColumn, stat: Hash, text: StickyNote, map: MapIcon } as const;
/** Below this width the grid is one stacked column. */
const STACK_BELOW = 640;

function TileFrame({
  tile,
  editable,
  threadId,
  onRemove,
  onRename,
  onAsk,
  children,
}: {
  tile: Pick<Tile, "kind" | "title"> & { id?: string; by?: Tile["by"] };
  editable: boolean;
  /** The dashboard's conversation: the agent's tiles can be rated there. */
  threadId?: string | null;
  onRemove?: () => void;
  onRename?: (title: string) => void;
  onAsk?: () => void;
  children: ReactNode;
}) {
  const Icon = KIND_ICON[tile.kind];
  const [renaming, setRenaming] = useState(false);
  return (
    <section
      aria-label={tile.title}
      className="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-panel-solid/85 shadow-sm backdrop-blur-[var(--rs-blur-soft)]"
    >
      <header className="flex h-9 shrink-0 items-center gap-1.5 pr-1 pl-2">
        <div
          className={cn(
            "rs-tile-drag flex min-w-0 flex-1 items-center gap-1.5 self-stretch",
            editable && "cursor-grab active:cursor-grabbing",
          )}
        >
          {editable ? <GripVertical className="size-3.5 shrink-0 text-subtle/60" /> : null}
          <Icon className="size-3.5 shrink-0 text-subtle" />
          {renaming ? (
            <input
              // biome-ignore lint/a11y/noAutofocus: opened by the user's own Rename click
              autoFocus
              defaultValue={tile.title}
              aria-label="Tile title"
              onBlur={(e) => {
                setRenaming(false);
                const v = e.currentTarget.value.trim();
                if (v && v !== tile.title) onRename?.(v);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setRenaming(false);
              }}
              className="min-w-0 flex-1 rounded border border-line-strong bg-transparent px-1 text-[12.5px] font-semibold text-ink outline-none"
            />
          ) : (
            <h3 className="truncate text-[12.5px] font-semibold tracking-tight text-ink">{tile.title}</h3>
          )}
        </div>
        {threadId && tile.id && tile.by === "agent" ? (
          <RateButtons threadId={threadId} kind="tile" id={tile.id} label={tile.title} size="xs" />
        ) : null}
        {editable ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`${tile.title}: more`}
                className="grid size-7 shrink-0 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink"
              >
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {onAsk ? (
                <DropdownMenuItem onSelect={onAsk}>
                  <MessageSquareText /> Ask about this tile
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={() => setRenaming(true)}>
                <Pencil /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onRemove} className="text-danger">
                <Trash2 /> Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </header>
      <div className="min-h-0 flex-1 px-3 pt-0.5 pb-2.5">{children}</div>
    </section>
  );
}

function TileBody({ tile }: { tile: Tile }) {
  if (tile.kind === "chart" && tile.chart) return <ChartArtifact id={tile.chart} fill dense={tile.layout.h <= 4} />;
  if (tile.kind === "stat" && tile.stat) return <StatBody stat={tile.stat} />;
  if (tile.kind === "text" && tile.text) return <TextBody text={tile.text} />;
  if (tile.kind === "map" && tile.map) return <MiniMap {...tile.map} />;
  return null;
}

/** A tile the agent is still writing: its title, and its value or text once they stream in. */
function GhostBody({ draft }: { draft: DraftTile }) {
  if (draft.kind === "stat" && draft.stat?.value !== undefined) return <StatBody stat={draft.stat} />;
  if (draft.kind === "text" && draft.text) return <TextBody text={draft.text} />;
  return (
    <div className="flex h-full items-center justify-center rounded-lg bg-hover">
      <span className="shimmer text-[12px] font-medium">
        {draft.kind === "chart" ? "Drawing the chart…" : draft.kind === "map" ? "Coloring the map…" : "Writing…"}
      </span>
    </div>
  );
}

/**
 * A dashboard's tiles on a 12-column grid. Editable: drag by the title, resize
 * from the corner, rename, remove; every change is saved as the user's
 * version. Tiles the agent is still writing show as ghosts in their place.
 * One stacked column on phones.
 */
export function DashboardCanvas({
  dashboard,
  draft = [],
  editable,
  onEdit,
  onAsk,
  className,
}: {
  dashboard: Dashboard;
  draft?: DraftTile[];
  editable: boolean;
  onEdit?: (fn: Edit, note: string) => void;
  onAsk?: (tile: Tile) => void;
  className?: string;
}) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const stacked = width < STACK_BELOW;
  const canEdit = editable && !stacked && !!onEdit;

  const layout = useMemo<GridItems>(() => {
    const items = [
      ...dashboard.tiles.map((t) => ({ i: t.id, ...t.layout, minW: 2, minH: 2 })),
      ...draft.map((d) => ({ i: d.key, ...d.layout, static: true })),
    ];
    if (!stacked) return items;
    // Phones: one column, small tiles (stats) two to a row.
    let y = 0;
    let half: number | null = null;
    return [...items]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((item) => {
        const small = item.w <= 4;
        const h = Math.max(item.h, 3);
        if (small && half !== null) {
          const out = { ...item, x: COLS / 2, y: half, w: COLS / 2, h, static: true };
          half = null;
          return out;
        }
        const out = { ...item, x: 0, y, w: small ? COLS / 2 : COLS, h, static: true };
        half = small ? y : null;
        y += h;
        return out;
      });
  }, [dashboard.tiles, draft, stacked]);

  const saveLayout = (items: GridItems, note: string) =>
    onEdit?.(
      (tiles) =>
        tiles.map((t) => {
          const l = items.find((item) => item.i === t.id);
          return l ? { ...t, layout: { x: l.x, y: l.y, w: l.w, h: l.h } } : t;
        }),
      note,
    );

  return (
    <div ref={containerRef} className={cn("rs-dashboard w-full", className)}>
      {mounted ? (
        <GridLayout
          width={width}
          layout={layout}
          gridConfig={{ cols: COLS, rowHeight: ROW_HEIGHT, margin: [MARGIN, MARGIN], containerPadding: [0, 0] }}
          dragConfig={{ enabled: canEdit, handle: ".rs-tile-drag", threshold: 4 }}
          resizeConfig={{ enabled: canEdit, handles: ["se"] }}
          onDragStop={(items) => saveLayout(items, "Moved a tile")}
          onResizeStop={(items) => saveLayout(items, "Resized a tile")}
        >
          {dashboard.tiles.map((tile) => (
            <div key={tile.id}>
              <motion.div
                className="h-full"
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 320, damping: 30 }}
              >
                <TileFrame
                  tile={tile}
                  threadId={dashboard.threadId}
                  editable={!!onEdit && editable}
                  onAsk={onAsk ? () => onAsk(tile) : undefined}
                  onRemove={() => onEdit?.((tiles) => tiles.filter((t) => t.id !== tile.id), `Removed “${tile.title}”`)}
                  onRename={(title) =>
                    onEdit?.(
                      (tiles) => tiles.map((t) => (t.id === tile.id ? { ...t, title } : t)),
                      `Renamed a tile to “${title}”`,
                    )
                  }
                >
                  <TileBody tile={tile} />
                </TileFrame>
              </motion.div>
            </div>
          ))}
          {draft.map((d) => (
            <div key={d.key}>
              <motion.div className="h-full" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
                <TileFrame tile={d} editable={false}>
                  <GhostBody draft={d} />
                </TileFrame>
              </motion.div>
            </div>
          ))}
        </GridLayout>
      ) : null}
    </div>
  );
}
