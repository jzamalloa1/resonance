"use client";

import { BrainCircuit, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { rate, ratingOf, useRatings } from "@/lib/feedback/client";
import { EXCLUDING_REASONS, type Rating, REASONS, type TargetKind } from "@/lib/feedback/types";
import { saveMemory } from "@/lib/memories/client";
import { cn } from "@/lib/utils";

/**
 * Thumbs up or down on anything the agent produced: a reply, an area, a
 * prescriber, a dashboard tile. A thumb saves at once; the popover that opens
 * takes an optional reason and comment. Every rating is stored with the
 * conversation and sent to LangSmith on the run's trace. A "not a fit" on an
 * area offers to remember it, which leaves the area out of every score.
 */
export function RateButtons({
  threadId,
  kind,
  id,
  label,
  messageId,
  runId,
  size = "sm",
  className,
}: {
  threadId: string | null;
  kind: TargetKind;
  id: string;
  label?: string;
  messageId?: string;
  runId?: string;
  size?: "xs" | "sm";
  className?: string;
}) {
  const ratings = useRatings(threadId);
  const current = ratingOf(ratings, kind, id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function thumb(score: 1 | -1) {
    if (current?.score === score) {
      setOpen(true);
      return;
    }
    setBusy(true);
    try {
      await rate({ threadId, targetKind: kind, targetId: id, targetLabel: label, messageId, runId, score });
      setOpen(true);
    } catch (e) {
      toast.error(`Couldn’t save the rating: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const box = size === "xs" ? "size-6 [&_svg]:size-3" : "size-7 [&_svg]:size-3.5";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span className={cn("inline-flex items-center gap-0.5", className)}>
          {([1, -1] as const).map((score) => {
            const on = current?.score === score;
            const Icon = score === 1 ? ThumbsUp : ThumbsDown;
            const what = score === 1 ? "Good" : "Not good";
            return (
              <Tooltip key={score} content={on ? `Rated ${what.toLowerCase()} · edit` : what} side="top">
                <button
                  type="button"
                  aria-label={`${what}${label ? `: ${label}` : ""}`}
                  aria-pressed={on}
                  disabled={busy}
                  onClick={() => void thumb(score)}
                  className={cn(
                    "grid place-items-center rounded-md transition-colors disabled:opacity-50",
                    box,
                    on
                      ? score === 1
                        ? "bg-good-soft text-good"
                        : "bg-danger-soft text-danger"
                      : "text-subtle hover:bg-hover hover:text-ink",
                  )}
                >
                  <Icon className={on ? "fill-current" : undefined} />
                </button>
              </Tooltip>
            );
          })}
        </span>
      </PopoverAnchor>
      <PopoverContent side="top" align="end" onOpenAutoFocus={(e) => e.preventDefault()}>
        {current ? (
          <Details
            key={`${current.id}:${current.score}`}
            rating={current}
            kind={kind}
            label={label}
            messageId={messageId}
            runId={runId}
            onDone={() => setOpen(false)}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function Details({
  rating,
  kind,
  label,
  messageId,
  runId,
  onDone,
}: {
  rating: Rating;
  kind: TargetKind;
  label?: string;
  messageId?: string;
  runId?: string;
  onDone: () => void;
}) {
  const [reason, setReason] = useState(rating.reason);
  const [comment, setComment] = useState(rating.comment ?? "");
  const [saving, setSaving] = useState(false);
  const [offer, setOffer] = useState<string | null>(null);
  const up = rating.score === 1;
  const reasons = REASONS[kind][up ? "up" : "down"];

  async function save() {
    setSaving(true);
    try {
      await rate({
        threadId: rating.threadId,
        targetKind: kind,
        targetId: rating.targetId,
        targetLabel: label,
        messageId,
        runId,
        score: rating.score,
        reason,
        comment: comment.trim() || null,
      });
      if (kind === "area" && !up && reason && EXCLUDING_REASONS.has(reason)) setOffer(reason);
      else {
        toast.success("Thanks: rating saved");
        onDone();
      }
    } catch (e) {
      toast.error(`Couldn’t save: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    try {
      await rate({ threadId: rating.threadId, targetKind: kind, targetId: rating.targetId, score: 0 });
      onDone();
    } finally {
      setSaving(false);
    }
  }

  async function remember(why: string) {
    try {
      await saveMemory({
        kind: "constraint",
        text: `Not a fit for outreach: ZIP ${rating.targetId} (${why.replace(/^Not a fit: /, "").toLowerCase()})`,
        rule: { type: "exclude_areas", zctas: [rating.targetId], reason: why.replace(/^Not a fit: /, "") },
        source: "feedback",
        threadId: rating.threadId,
      });
      toast.success(`Remembered: ZIP ${rating.targetId} is left out of scores from now on`);
      onDone();
    } catch (e) {
      toast.error(`Couldn’t remember it: ${(e as Error).message}`);
    }
  }

  if (offer) {
    return (
      <div className="space-y-2.5">
        <p className="flex items-start gap-2 text-[12.5px] text-ink">
          <BrainCircuit className="mt-0.5 size-4 shrink-0 text-accent" />
          <span>
            Leave <span className="font-medium">ZIP {rating.targetId}</span> out of future plans? It becomes a hard
            constraint: no score, hatched on the map.
          </span>
        </p>
        <div className="flex justify-end gap-1.5">
          <Button size="xs" variant="ghost" onClick={onDone}>
            Not now
          </Button>
          <Button size="xs" variant="primary" onClick={() => void remember(offer)}>
            Remember
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <p className="text-[12.5px] font-medium text-ink">{up ? "What was good?" : "What went wrong?"}</p>
      <div className="flex flex-wrap gap-1.5">
        {reasons.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={reason === r}
            onClick={() => setReason(reason === r ? null : r)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-[11.5px] transition-colors",
              reason === r
                ? "border-accent/50 bg-accent-soft text-accent-strong"
                : "border-line text-muted hover:border-line-strong hover:text-ink",
            )}
          >
            {r}
          </button>
        ))}
      </div>
      <textarea
        aria-label="Comment"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
        }}
        rows={2}
        maxLength={2000}
        placeholder="Add a comment (optional)"
        className="w-full resize-none rounded-lg border border-line bg-transparent px-2 py-1.5 text-[12.5px] text-ink outline-none placeholder:text-subtle focus:border-accent"
      />
      <div className="flex items-center gap-1.5">
        <span className="mr-auto text-[11px] text-subtle">{traceNote(rating)}</span>
        <Button size="xs" variant="ghost" disabled={saving} onClick={() => void remove()}>
          Remove
        </Button>
        <Button size="xs" variant="primary" disabled={saving} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}

function traceNote(r: Rating): string {
  switch (r.langsmith) {
    case "sent":
    case "pending":
      return "On this run’s LangSmith trace";
    case "failed":
      return "Saved; LangSmith didn’t take it";
    case "no_run":
      return "Saved; no trace to attach yet";
    default:
      return "Saved with this conversation";
  }
}
